export type Direction = 'left' | 'right'

export type Ran = { exitCode: number; stdout: string; stderr: string; isStdoutTruncated?: boolean }

// Runs the Rex CLI with these arguments.
export type Rex = (args: readonly string[]) => Promise<Ran>

// The Rex CLI inside the Rex server bundle, else `rex` on PATH; exits 127 when neither exists. It never starts a
// stopped Rex server, and reaches the server REX_SERVER names (Rex sets it in its panes), or the local one.
export const REX_SH =
  'r="$HOME/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex"; ' +
  '[ -x "$r" ] || r=$(command -v rex) || { echo "rex-split: rex CLI not found" >&2; exit 127; }; ' +
  'exec "$r" --autostart=false "$@"'

// REX_SH against the Rex server of the machine this Claude runs on, whatever REX_SERVER says.
export const REX_LOCAL_SH = `unset REX_SERVER; ${REX_SH}`

// The ancestor pids of a shell this Claude starts, parent first, one per line; exits 1 when a lookup fails.
export const ANCESTORS_SH =
  'p=$PPID; n=0; while [ "$p" -gt 1 ] 2>/dev/null && [ $n -lt 64 ]; do echo "$p"; ' +
  'q=$(ps -o ppid= -p "$p") || exit 1; p=$(echo $q); n=$((n+1)); done'

// The command line of process $1.
export const ARGS_SH = 'ps -o args= -p "$1"'

export type Route = 'own' | 'viewer' | 'none'

// `program`, `block`, `job`: TERM_PROGRAM, REX_BLOCK, CLAUDE_JOB_DIR. A session in a Rex pane splits its own pane; a
// background job (CLAUDE_JOB_DIR set, no TERM_PROGRAM) splits beside a Rex pane whose claude names it. A job whose
// REX_BLOCK pane turns out not to be its own falls back to the viewer route (fork.ts).
export const route = (env: { program?: string; block?: string; job?: string }): Route => {
  if (env.program === 'rex' && env.block) return 'own'
  return env.job && (!env.program || env.program === 'rex') ? 'viewer' : 'none'
}

export const ancestors = (ran: Ran) => {
  const pids = ran.stdout.split('\n').map(Number).filter(n => Number.isInteger(n) && n > 1)
  if (ran.exitCode !== 0 || !pids.length) throw new Error("rex-split: could not read this Claude's process ancestry")
  return pids
}

const failure = (ran: Ran, what: string) =>
  ran.exitCode !== 0 ? ran.stderr.trim() || `rex ${what} exited ${ran.exitCode}` : undefined

const parse = (ran: Ran, what: string) => {
  const failed = failure(ran, what)
  if (failed) throw new Error(failed)
  if (ran.isStdoutTruncated) throw new Error(`rex ${what} output was truncated`)
  try {
    const value = JSON.parse(ran.stdout)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {}
  throw new Error(`rex ${what} returned unexpected output`)
}

const id = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined)

const CLAUDE_VERSIONED = /\/claude\/versions\/\d[^/]*$/

// A block's foreground process, as `rex block call -b BLOCK process` prints it, is a claude client: the first of
// script, argv0 and name present (Rex's own label order) is `claude` or a native versioned binary
// (`…/claude/versions/<version>`).
export const isClaude = (proc: unknown) => {
  const fg = (proc as { foreground?: { script?: unknown; argv0?: unknown; name?: unknown } } | null)?.foreground
  const label = [fg?.script, fg?.argv0, fg?.name].find(v => typeof v === 'string' && v !== '')
  if (typeof label !== 'string') return false
  const word = label.replace(/^-/, '')
  return word.split('/').pop() === 'claude' || CLAUDE_VERSIONED.test(word)
}

// `REX_BLOCK`'s pane is this Claude's own: its foreground process is a claude client among `ancestry`, the processes
// this Claude's own shell runs under (Claude itself, or a claude it runs inside).
export const ownPane = async (rex: Rex, block: string, ancestry: readonly number[]) => {
  const proc = parse(await rex(['block', 'call', '-b', block, 'process']), 'block call') as { foreground?: { pid?: unknown } }
  const fg = proc.foreground?.pid
  return typeof fg === 'number' && ancestry.includes(fg) && isClaude(proc)
}

// A block, with the session to name it in when the caller holds no REX_BLOCK in that session.
export type Target = { block: string; session?: string }

// The command line names one of `names` as the session it attaches to or resumes: the operand of `attach`,
// `--resume`/`-r`, or `--resume=<id>`.
export const namesSession = (line: string, names: readonly string[]) => {
  const words = line.trim().split(/\s+/)
  return words.some(
    (w, i) =>
      (['attach', '--resume', '-r'].includes(w) && names.includes(words[i + 1] ?? '')) ||
      (w.startsWith('--resume=') && names.includes(w.slice('--resume='.length))),
  )
}

// The block's foreground process is a claude client whose command line names this session.
const views = async (rex: Rex, argsOf: (pid: number) => Promise<string>, names: readonly string[], at: Required<Target>) => {
  const proc = parse(await rex(['block', 'call', '-s', at.session, '-b', at.block, 'process']), 'block call')
  const pid = (proc as { foreground?: { pid?: unknown } }).foreground?.pid
  return isClaude(proc) && typeof pid === 'number' && namesSession(await argsOf(pid), names)
}

// The pane viewing this background session: on this Rex server's own host, a terminal block whose foreground claude
// names this session by one of `names` (namesSession). Only a single such block is an answer, checked once more right
// before it is returned; none, or several, is undefined. A block that fails a lookup is passed over; a failed
// `whoami` or `block ls` throws.
export const viewerBlock = async (rex: Rex, argsOf: (pid: number) => Promise<string>, names: readonly string[]) => {
  const host = id(parse(await rex(['whoami', '--json']), 'whoami').host_id)
  if (!host) return undefined
  const ls = await rex(['block', 'ls', '-A', '-q', '--short=false'])
  const failed = failure(ls, 'block ls')
  if (failed) throw new Error(failed)
  if (ls.isStdoutTruncated) throw new Error('rex block ls output was truncated')
  const found: Required<Target>[] = []
  for (const block of ls.stdout.split('\n').map(line => line.trim()).filter(Boolean)) {
    try {
      const about = parse(await rex(['block', 'inspect', block, '--json']), 'block inspect')
      const session = id(about.session_id)
      if (!session || id(about.block?.host_id) !== host || !about.api?.methods?.process) continue
      if (await views(rex, argsOf, names, { block, session })) found.push({ block, session })
    } catch {}
  }
  const [only] = found
  return found.length === 1 && only && (await views(rex, argsOf, names, only)) ? only : undefined
}

// Splits the target toward `direction` with a shell started in `cwd`, unfocused, with each variable in `keep` copied
// from the caller's environment, types `command` and Return into the pane that split returned, so the pane keeps its
// shell after the command ends, and then focuses it unless `keepFocus`. Throws on any failure; once the pane exists,
// the error names it.
export const rexSplit = async (
  rex: Rex,
  at: Target,
  cwd: string,
  direction: Direction,
  command: string,
  keepFocus: boolean,
  keep: readonly string[] = [],
) => {
  const s = at.session ? ['-s', at.session] : []
  const env = keep.flatMap(name => ['--env', name])
  const ran = await rex(['split', ...s, '-b', at.block, `--split=${direction}`, '-c', cwd, ...env, '--json', '--focus=false'])
  const opened = (why: string) => new Error(`${why} (a new pane may be open with nothing typed in it)`)
  let made: { block_ids?: unknown }
  try {
    made = parse(ran, 'split')
  } catch (err) {
    throw ran.exitCode === 0 ? opened(err instanceof Error ? err.message : String(err)) : err
  }
  const block = Array.isArray(made.block_ids) ? id(made.block_ids[0]) : undefined
  if (!block) throw opened('rex split returned no block')
  const steps: [string, string[]][] = [
    ['send', ['send', ...s, '-b', block, command]],
    ['send-key', ['send-key', ...s, '-b', block, 'enter']],
  ]
  if (!keepFocus) steps.push(['focus', ['focus', ...s, block]])
  for (const [label, args] of steps) {
    let why: string | undefined
    try {
      why = failure(await rex(args), label)
    } catch (err) {
      why = err instanceof Error ? err.message : String(err)
    }
    if (why !== undefined) throw new Error(`${why} (rex ${label}; new pane ${block})`)
  }
}

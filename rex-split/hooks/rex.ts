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

// The command line runs claude on one of `names` as the session it attaches to or resumes: `claude attach <id>`, or
// `claude [options] --resume|-r <id>` / `--resume=<id>` with only options before it, and no `--fork-session` (which
// starts a new session). `ps` joins argv with spaces, so text that is not an option or this operand disqualifies.
export const namesSession = (line: string, names: readonly string[]) => {
  const words = line.trim().split(/\s+/)
  const head = (words[0] ?? '').replace(/^-/, '')
  if (!(head.split('/').pop() === 'claude' || CLAUDE_VERSIONED.test(head)) || words.includes('--fork-session')) return false
  if (words[1] === 'attach') return names.includes(words[2] ?? '')
  for (let i = 1; i < words.length; i++) {
    const w = words[i] ?? ''
    if (w === '--resume' || w === '-r') return names.includes(words[i + 1] ?? '')
    if (w.startsWith('--resume=')) return names.includes(w.slice('--resume='.length))
    if (!w.startsWith('-')) return false
  }
  return false
}

// The block's foreground process is a claude client whose command line names this session.
const views = async (rex: Rex, argsOf: (pid: number) => Promise<string>, names: readonly string[], at: Required<Target>) => {
  const proc = parse(await rex(['block', 'call', '-s', at.session, '-b', at.block, 'process']), 'block call')
  const pid = (proc as { foreground?: { pid?: unknown } }).foreground?.pid
  return isClaude(proc) && typeof pid === 'number' && namesSession(await argsOf(pid), names)
}

// The pane viewing this background session: on this Rex server's own host, a terminal block whose foreground claude
// names this session by one of `names` (namesSession). Only a single such block is an answer, checked once more right
// before it is returned; anything less certain is undefined, never an error: no server, no listing, several matches,
// or a live terminal block whose process could not be read. A block that cannot be inspected is gone and passed over.
export const viewerBlock = async (rex: Rex, argsOf: (pid: number) => Promise<string>, names: readonly string[]) => {
  try {
    const host = id(parse(await rex(['whoami', '--json']), 'whoami').host_id)
    const ls = await rex(['block', 'ls', '-A', '-q', '--short=false'])
    if (!host || failure(ls, 'block ls') || ls.isStdoutTruncated) return undefined
    const found: Required<Target>[] = []
    for (const block of ls.stdout.split('\n').map(line => line.trim()).filter(Boolean)) {
      let about: any
      try {
        about = parse(await rex(['block', 'inspect', block, '--json']), 'block inspect')
      } catch {
        continue
      }
      const session = id(about.session_id)
      if (!session || id(about.block?.host_id) !== host || !about.api?.methods?.process) continue
      if (await views(rex, argsOf, names, { block, session })) found.push({ block, session })
    }
    const [only] = found
    return found.length === 1 && only && (await views(rex, argsOf, names, only)) ? only : undefined
  } catch {
    return undefined
  }
}

// `command` run on the account CLAUDE_CONFIG_DIR names (`config`), or on the default one when it is unset, whatever
// the new shell's own startup sets.
export const onAccount = (config: string | undefined, command: string) =>
  config ? `CLAUDE_CONFIG_DIR=${quote(config)} ${command}` : `env -u CLAUDE_CONFIG_DIR ${command}`

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

// Splits the target toward `direction` with a shell started in `cwd`, unfocused, types `command` and Return into the
// pane that split returned, so the pane keeps its shell after the command ends, and then focuses it unless
// `keepFocus`. Throws on any failure; once the pane exists, the error names it.
export const rexSplit = async (rex: Rex, at: Target, cwd: string, direction: Direction, command: string, keepFocus: boolean) => {
  const s = at.session ? ['-s', at.session] : []
  const ran = await rex(['split', ...s, '-b', at.block, `--split=${direction}`, '-c', cwd, '--json', '--focus=false'])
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

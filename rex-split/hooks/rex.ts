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

// The first two ancestors of a shell this Claude starts, parent first, one `<pid> <command>` per line; exits 1 when a
// lookup fails.
export const ANCESTORS_SH =
  'p=$PPID; n=0; while [ "$p" -gt 1 ] 2>/dev/null && [ $n -lt 2 ]; do ' +
  'c=$(ps -o comm= -p "$p") || exit 1; echo "$p $c"; q=$(ps -o ppid= -p "$p") || exit 1; p=$(echo $q); n=$((n+1)); done'

// The pane to split from: REX_BLOCK for a session in a Rex pane (TERM_PROGRAM=rex). A background job
// (CLAUDE_JOB_DIR set) has no pane of its own, and gets none.
export const paneOf = (env: { program?: string; block?: string; job?: string }) =>
  env.program === 'rex' && !env.job ? env.block || undefined : undefined

export type Ancestor = { pid: number; claude: boolean }

// ANCESTORS_SH's output, each ancestor marked when its command is a claude binary.
export const ancestors = (ran: Ran): Ancestor[] => {
  const list = ran.stdout
    .split('\n')
    .map(line => line.trim().match(/^(\d+)\s+(.+)$/))
    .filter((m): m is RegExpMatchArray => !!m && Number(m[1]) > 1)
    .map(m => ({ pid: Number(m[1]), claude: isClaudeWord(m[2] ?? '') }))
  if (ran.exitCode !== 0 || !list.length) throw new Error("rex-split: could not read this Claude's process ancestry")
  return list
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

const CLAUDE_VERSIONED = /\/claude\/versions\/\d[^/\s]*(\s|$)/

// A block's foreground process, as `rex block call -b BLOCK process` prints it, is a claude client: the first of
// script, argv0 and name present (Rex's own label order) is `claude` or a native versioned binary
// (`…/claude/versions/<version>`).
export const isClaude = (proc: unknown) => {
  const fg = (proc as { foreground?: { script?: unknown; argv0?: unknown; name?: unknown } } | null)?.foreground
  const label = [fg?.script, fg?.argv0, fg?.name].find(v => typeof v === 'string' && v !== '')
  return typeof label === 'string' && isClaudeWord(label)
}

// `claude`, or a native versioned binary, as a path's last segment, optionally followed by a process title
// (`claude bg-spare`).
function isClaudeWord(label: string) {
  return /(^|\/)-?claude(\s|$)/.test(label) || CLAUDE_VERSIONED.test(label)
}

// `REX_BLOCK`'s pane is this Claude's own: its foreground process is a claude client and this Claude, the parent of
// the shell it started, or that parent's parent when the parent is a helper and not a claude itself.
export const ownPane = async (rex: Rex, block: string, ancestry: readonly Ancestor[]) => {
  const proc = parse(await rex(['block', 'call', '-b', block, 'process']), 'block call') as { foreground?: { pid?: unknown } }
  const fg = proc.foreground?.pid
  const [parent, grand] = ancestry
  const self = fg === parent?.pid || (fg === grand?.pid && parent !== undefined && !parent.claude)
  return typeof fg === 'number' && self && isClaude(proc)
}

// The variable the split sets in the new pane to carry this session's CLAUDE_CONFIG_DIR; its value is never typed.
export const ACCOUNT_VAR = 'REX_SPLIT_CONFIG'

// `command` (a `claude …` line) run through `env` on this session's account: CLAUDE_CONFIG_DIR read from ACCOUNT_VAR
// when the session has one (`config`), else unset, whatever the new shell's own startup sets.
export const onAccount = (config: string | undefined, command: string) =>
  config ? `env CLAUDE_CONFIG_DIR="$${ACCOUNT_VAR}" ${command}` : `env -u CLAUDE_CONFIG_DIR ${command}`

// Splits `anchor` toward `direction` with a shell started in `cwd`, unfocused, with ACCOUNT_VAR set to `config` when
// given, types `command` and Return into the pane that split returned, so the pane keeps its shell after the command
// ends, and then focuses it unless `keepFocus`. Throws on any failure; once the pane exists, the error names it.
export const rexSplit = async (
  rex: Rex,
  anchor: string,
  cwd: string,
  direction: Direction,
  command: string,
  keepFocus: boolean,
  config?: string,
) => {
  const env = config ? ['--env', `${ACCOUNT_VAR}=${config}`] : []
  const ran = await rex(['split', '-b', anchor, `--split=${direction}`, '-c', cwd, ...env, '--json', '--focus=false'])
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
    ['send', ['send', '-b', block, command]],
    ['send-key', ['send-key', '-b', block, 'enter']],
  ]
  if (!keepFocus) steps.push(['focus', ['focus', block]])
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

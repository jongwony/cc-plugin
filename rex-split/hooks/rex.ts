export type Direction = 'left' | 'right'

export type Ran = { exitCode: number; stdout: string; stderr: string; isStdoutTruncated?: boolean }

// Runs the Rex CLI with these arguments.
export type Rex = (args: readonly string[]) => Promise<Ran>

export const REX_BUNDLE = 'com.superlogical.rex'

// The Rex CLI inside the Rex server bundle, else `rex` on PATH; exits 127 when neither exists. It never starts a
// stopped Rex server, and reaches the server REX_SERVER names (Rex sets it in its panes), or the local one.
export const REX_SH =
  'r="$HOME/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex"; ' +
  '[ -x "$r" ] || r=$(command -v rex) || { echo "rex-split: rex CLI not found" >&2; exit 127; }; ' +
  'exec "$r" --autostart=false "$@"'

// REX_SH against the Rex server of the machine this Claude runs on, whatever REX_SERVER says.
export const REX_LOCAL_SH = `unset REX_SERVER; ${REX_SH}`

// The bundle id in `lsappinfo info -only bundleid <front ASN>` output, or undefined. Without lsappinfo (not macOS)
// it exits 1.
export const FRONT_SH = 'command -v lsappinfo >/dev/null || exit 1; lsappinfo info -only bundleid "$(lsappinfo front)"'
export const frontBundle = (text: string) => text.match(/(?:bundleID|"CFBundleIdentifier")="([^"]*)"/i)?.[1]

// The ancestor pids of a shell this Claude starts, parent first, one per line; exits 1 when a lookup fails.
export const ANCESTORS_SH =
  'p=$PPID; n=0; while [ "$p" -gt 1 ] 2>/dev/null && [ $n -lt 64 ]; do echo "$p"; ' +
  'q=$(ps -o ppid= -p "$p") || exit 1; p=$(echo $q); n=$((n+1)); done'

export type Route = 'own' | 'viewer' | 'none'

// `program`, `block`, `job`: TERM_PROGRAM, REX_BLOCK, CLAUDE_JOB_DIR. A session in a Rex pane splits its own pane;
// a background job (CLAUDE_JOB_DIR set, no TERM_PROGRAM) splits beside the pane Rex shows, only while Rex is the
// frontmost app; `rexFront` is read for that case alone.
export const route = async (
  env: { program?: string; block?: string; job?: string },
  rexFront: () => Promise<boolean>,
): Promise<Route> => {
  if (env.program === 'rex') return env.block ? 'own' : 'none'
  if (env.program || !env.job) return 'none'
  return (await rexFront()) ? 'viewer' : 'none'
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

const list = (value: unknown, what: string): any[] => {
  if (value === undefined || value === null) return []
  if (Array.isArray(value)) return value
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

type Step = [label: string, args: string[]]

// Runs each step once the pane `block` exists; a failure names the step and the pane.
const run = async (rex: Rex, block: string, all: readonly Step[]) => {
  for (const [label, args] of all) {
    let why: string | undefined
    try {
      why = failure(await rex(args), label)
    } catch (err) {
      why = err instanceof Error ? err.message : String(err)
    }
    if (why !== undefined) throw new Error(`${why} (rex ${label}; new pane ${block})`)
  }
}

const opened = (why: string) => new Error(`${why} (a new pane may be open with nothing typed in it)`)

// Splits `anchor` toward `direction` with a shell started in `cwd`, unfocused, types `command` and Return into it, so
// the pane keeps its shell after the command ends, and then focuses it unless `keepFocus`. Throws on any failure.
export const ownSplit = async (rex: Rex, anchor: string, cwd: string, direction: Direction, command: string, keepFocus: boolean) => {
  const ran = await rex(['split', '-b', anchor, `--split=${direction}`, '-c', cwd, '--json', '--focus=false'])
  let made: { block_ids?: unknown }
  try {
    made = parse(ran, 'split')
  } catch (err) {
    throw ran.exitCode === 0 ? opened(err instanceof Error ? err.message : String(err)) : err
  }
  const block = Array.isArray(made.block_ids) ? id(made.block_ids[0]) : undefined
  if (!block) throw opened('rex split returned no block')
  const all: Step[] = [['send', ['send', '-b', block, command]], ['send-key', ['send-key', '-b', block, 'enter']]]
  if (!keepFocus) all.push(['focus', ['focus', block]])
  await run(rex, block, all)
}

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

// Splits the focused pane of the session this Mac's Rex app shows toward `direction` (a client action: it needs Rex's
// Remote Control) and returns focus to that pane. The new pane counts as this split's only while it is the one new
// block and the focused block of its window right after the split; the pane split from must then be that window's
// focused block and run claude, or the new pane is closed and nothing more happens. Then `cd <cwd> && command` and
// Return are typed into the new pane, which is focused unless `keepFocus`. Nothing happens unless exactly one Rex app
// on this Mac (a local `app` client, not `lost`) is connected. Throws on any failure; once the pane exists, the error
// names it.
export const viewerSplit = async (rex: Rex, cwd: string, direction: Direction, command: string, keepFocus: boolean) => {
  const apps = list(parse(await rex(['client', 'ls', '--json']), 'client ls').clients, 'client ls').filter(
    c =>
      c?.info?.kind === 'app' &&
      c?.info?.platform === 'macos' &&
      c?.principal?.transport === 'unix' &&
      c?.connection_state !== 'lost',
  )
  const client = apps.length === 1 ? id(apps[0].client_id) : undefined
  if (!client) return
  const blocks = async () => {
    const ran = await rex(['block', 'ls', '-A', '-q'])
    const failed = failure(ran, 'block ls')
    if (failed) throw new Error(failed)
    if (ran.isStdoutTruncated) throw new Error('rex block ls output was truncated')
    return new Set(ran.stdout.split('\n').map(line => line.trim()).filter(Boolean))
  }
  const before = await blocks()
  const failed = failure(await rex(['-C', client, 'do', 'pane.split', `direction=${direction}`]), 'pane.split')
  if (failed) throw new Error(failed)
  let fresh: string[]
  try {
    fresh = [...(await blocks())].filter(b => !before.has(b))
  } catch (err) {
    throw opened(err instanceof Error ? err.message : String(err))
  }
  const block = fresh.length === 1 ? fresh[0] : undefined
  if (!block) throw opened('rex pane.split: the new pane could not be told apart')
  const named = (err: unknown) => new Error(`${err instanceof Error ? err.message : String(err)} (new pane ${block})`)
  // The focused block of the window the new pane sits in.
  const focusedOf = async (session: string, window: string) =>
    id(list(parse(await rex(['session', 'inspect', session, '--json']), 'session inspect').windows, 'session inspect').find(
      w => w?.window_id === window,
    )?.focused_block_id)
  let session: string | undefined, window: string | undefined
  try {
    const about = parse(await rex(['block', 'inspect', block, '--json']), 'block inspect')
    session = id(about.session_id)
    window = id(about.block?.window_id)
    if (!session || !window) throw new Error('rex block inspect returned no session or window')
    if ((await focusedOf(session, window)) !== block) throw new Error('rex pane.split: the new pane is not the one focused')
  } catch (err) {
    throw named(err)
  }
  await run(rex, block, [['pane.focus', ['-C', client, 'do', 'pane.focus', `direction=${direction === 'left' ? 'right' : 'left'}`]]])
  let anchor: string | undefined, viewer = false
  try {
    anchor = await focusedOf(session, window)
    if (anchor && anchor !== block) viewer = isClaude(parse(await rex(['block', 'call', '-s', session, '-b', anchor, 'process']), 'block call'))
  } catch (err) {
    throw named(err)
  }
  if (anchor === block) throw named(new Error('rex pane.focus: focus did not return to the pane split from'))
  if (!viewer) return run(rex, block, [['block close', ['block', 'close', '-s', session, block]]])
  const all: Step[] = [
    ['send', ['send', '-s', session, '-b', block, `cd ${quote(cwd)} && ${command}`]],
    ['send-key', ['send-key', '-s', session, '-b', block, 'enter']],
  ]
  if (!keepFocus) all.push(['focus', ['focus', '-s', session, block]])
  await run(rex, block, all)
}

import type { EngineInterface, Register } from 'claude-code'
import { forkId } from './fork-id.ts'
import {
  appSessionIds,
  focusedBlock,
  frontApp,
  isRexFront,
  mode,
  NO_LSAPPINFO,
  ownership,
  ownIds,
  place,
  pushPending,
  soleViewer,
  takePending,
  type Mode,
  type PendingQueue,
} from './pane.ts'

const textOf = (content: readonly { type: string; text?: unknown }[]) =>
  content.map(block => (block.type === 'text' && typeof block.text === 'string' ? block.text : '')).join('')

// Every rex call passes --autostart=false: it never starts a Rex server. rex is the one in $REX_BIN_DIR, else the Rex
// app's standard location, else the one on PATH; exits 127 when none is executable.
const REX = `r=
[ -n "$REX_BIN_DIR" ] && [ -x "$REX_BIN_DIR/rex" ] && r=$REX_BIN_DIR/rex
[ -n "$r" ] || { a="$HOME/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex"; [ -x "$a" ] && r=$a; }
[ -n "$r" ] || r=$(command -v rex) || r=
[ -n "$r" ] || exit 127
exec "$r" --autostart=false "$@"`

const rex = ($: EngineInterface, args: readonly string[]) =>
  $.process.run(['/bin/sh', '-c', REX, 'sh', ...args], { cwd: '/' })

// Parsed stdout of a rex call that exited 0; undefined otherwise.
const rexJson = async ($: EngineInterface, args: readonly string[]) => {
  const ran = await rex($, args)
  if (ran.exitCode !== 0) return undefined
  try {
    return JSON.parse(ran.stdout) as unknown
  } catch {
    return undefined
  }
}

const sh = async ($: EngineInterface, script: string) => (await $.process.run(['/bin/sh', '-c', script], { cwd: '/' })).stdout

const processOf = ($: EngineInterface, block: string) => rexJson($, ['block', 'call', '-b', block, 'process'])

// This Claude's pid ($1, else the parent of this shell) and, where Claude's own parent leads Claude's process group
// and is not itself `claude` (a wrapper, not a parent Claude), that parent's pid. The parent's name is the basename of
// the first word of its comm: Claude's daemon children read `claude bg-pty-host`, `claude bg-spare`.
const IDS =
  'p=${1:-$PPID}; pp=$(ps -o ppid= -p $p | tr -d " "); pg=$(ps -o pgid= -p $p | tr -d " "); c=$(ps -o comm= -p $pp); c=${c%% *}; c=${c##*/}; if [ "$pp" = "$pg" ] && [ "$c" != claude ]; then echo "$p $pp"; else echo "$p"; fi'

// This Claude's pid as the engine names it (CLAUDE_PID), or "" to leave it to the shell's parent, also when the
// engine cannot give it.
const claudePid = async ($: EngineInterface) => {
  try {
    return (await $.process.hookEnv()).CLAUDE_PID ?? ''
  } catch {
    return ''
  }
}

// This session's own pane: $REX_BLOCK, held only while that pane's foreground process group is led by this Claude or by
// the wrapper that launched it. 'none' with no REX_BLOCK or a readable pane led by another process; 'unknown' when
// REX_BLOCK is set but ownership cannot be read (a failed process read, no id for this Claude).
const ownPane = async ($: EngineInterface): Promise<string | 'none' | 'unknown'> => {
  const own = await $.env.get('REX_BLOCK')
  if (!own) return 'none'
  let ids: number[]
  try {
    ids = ownIds((await $.process.run(['/bin/sh', '-c', IDS, 'sh', await claudePid($)], { cwd: '/' })).stdout)
  } catch {
    return 'unknown'
  }
  const owned = ownership(await processOf($, own), ids)
  return owned === undefined ? 'unknown' : owned ? own : 'none'
}

// `lsappinfo info` of the front app, or NO_LSAPPINFO where there is no lsappinfo.
const front = ($: EngineInterface) =>
  sh($, `command -v lsappinfo >/dev/null || { echo ${NO_LSAPPINFO}; exit 0; }; lsappinfo info "$(lsappinfo front)"`)

// Whether a split beside the own pane may take focus: the user is at that pane now — Rex is the front app where
// lsappinfo can tell, and the pane is the focused block of its Rex session's active window (a full block id names its
// session). False when either cannot be read, a probe that throws included.
const ownFocus = async ($: EngineInterface, block: string) => {
  try {
    return (
      frontApp(await front($)) !== 'other' &&
      focusedBlock(await rexJson($, ['session', 'inspect', block, '--json'])) === block
    )
  } catch {
    return false
  }
}

// While Rex is the front app, the one focused pane running a `claude` client among the sessions Rex apps are attached
// to: the pane a background session's command was typed in.
const viewerPane = async ($: EngineInterface) => {
  if (!isRexFront(await front($))) return undefined
  const clients = await rexJson($, ['client', 'ls', '--json'])
  const sessions = clients === undefined ? undefined : appSessionIds(clients)
  if (sessions === undefined) return undefined
  const reads: { block: string | undefined; proc: unknown }[] = []
  for (const session of sessions) {
    const block = focusedBlock(await rexJson($, ['session', 'inspect', session, '--json']))
    if (block === undefined) return undefined
    reads.push({ block, proc: await processOf($, block) })
  }
  return soleViewer(sessions, reads)
}

// The rex arguments that open `argv` for `m`, as `place` decides from the facts this mode needs, gathered in order and
// only as far as needed. Ownership that cannot be read opens nothing in either mode: the viewer search runs only for a
// session known to have no own pane. Every pane starts in `cwd` with this session's CLAUDE_CONFIG_DIR (absent there
// when unset here).
const placement = async ($: EngineInterface, m: Mode, cwd: string, argv: readonly string[]) => {
  const tail = ['-c', cwd, '--env', 'CLAUDE_CONFIG_DIR', '--json', '--', ...argv]
  const own = await ownPane($)
  if (own === 'unknown') return undefined
  if (own !== 'none') return place(m, { own: { block: own, focus: m === 'foreground' && (await ownFocus($, own)) } }, tail)
  return m === 'foreground' ? place(m, { viewer: await viewerPane($) }, tail) : undefined
}

// Opens `argv` as `placement` says. Nowhere to open it, or a failure while looking: nothing happens. A failed rex call
// after that toasts. Never rejects.
const open = async ($: EngineInterface, m: Mode, cwd: string, argv: readonly string[]) => {
  let args: string[] | undefined
  try {
    args = await placement($, m, cwd, argv)
  } catch {
    return
  }
  if (!args) return
  try {
    const ran = await rex($, args)
    if (ran.exitCode !== 0) $.ui.toast(ran.stderr.trim() || `rex ${args[0]} exited ${ran.exitCode}`)
  } catch (err) {
    try {
      $.ui.toast(String(err))
    } catch {}
  }
}

// Starts `open` without holding up the caller, and has a headless run wait for it at its exit.
const launch = ($: EngineInterface, m: Mode, cwd: string, argv: readonly string[]) => {
  const work = open($, m, cwd, argv)
  try {
    $.session.waitUntil(work, { label: 'rex-pane' })
  } catch {}
}

export const register: Register = on => {
  // The marks of /fork commands that succeeded (returned context), in completion order: each holds the mode its origin
  // gave, and whether it was alone. A confirmation row arrives after command.run returns and spends the oldest mark.
  // `pending` is read and written in one synchronous step, so concurrent hooks never overwrite each other's change.
  let pending: PendingQueue = []

  on('command.run', { command: 'fork' }, async ($, e, next) => {
    const ran = await next(e)
    if (Array.isArray(ran.context) && ran.context.length > 0) pending = pushPending(pending, mode(e.origin))
    return ran
  }).catch(($, e, next) => next(e))

  // Stores every row unchanged. Once a main-loop local_command row in /fork's confirmation grammar is stored while a
  // /fork mark is pending, opens a pane attached to the session it names; a row with no mark opens nothing.
  on('session.append', async ($, e, next) => {
    if (e.message.type !== 'system' || e.message.name !== 'local_command' || e.agentId) return next(e)
    const stored = await next(e)
    const id = forkId(textOf(e.message.content))
    if (id) {
      const taken = takePending(pending)
      pending = taken.queue
      if (taken.mode) launch($, taken.mode, await $.session.root(), ['claude', 'attach', id])
    }
    return stored
  }).catch(($, e, next) => next(e))

  // Once /branch has moved this process onto the branch, opens a pane resuming the original session from the
  // session root.
  on('command.run', { command: 'branch' }, async ($, e, next) => {
    const m = mode(e.origin)
    const root = await $.session.root()
    const before = await $.session.id()
    const ran = await next(e)
    if ((await $.session.id()) !== before) launch($, m, root, ['claude', '--resume', before])
    return ran
  }).catch(($, e, next) => next(e))
}

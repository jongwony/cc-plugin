import type { EngineInterface, Register } from 'claude-code'
import { forkId } from './fork-id.ts'
import {
  appSessionIds,
  focusedBlock,
  frontApp,
  inActiveWindow,
  isRexFront,
  mode,
  NO_LSAPPINFO,
  ownsPane,
  place,
  runsClaude,
  type Mode,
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

// This session's own pane: $REX_BLOCK, held only while that pane's foreground process group is led by this Claude
// (the parent of the shell process.run starts) or is this Claude's process group (a wrapper launched it).
const ownPane = async ($: EngineInterface) => {
  const own = await $.env.get('REX_BLOCK')
  if (!own) return undefined
  const ids = (await sh($, 'echo "$PPID $(ps -o pgid= -p $PPID)"')).trim().split(/\s+/).map(Number)
  return ownsPane(await processOf($, own), ids) ? own : undefined
}

// Whether `block` is in the active window of its Rex session (a full block id names its session); false when that
// cannot be read.
const inActive = async ($: EngineInterface, block: string) =>
  inActiveWindow(await rexJson($, ['session', 'inspect', block, '--json']), block)

// `lsappinfo info` of the front app, or NO_LSAPPINFO where there is no lsappinfo.
const front = ($: EngineInterface) =>
  sh($, `command -v lsappinfo >/dev/null || { echo ${NO_LSAPPINFO}; exit 0; }; lsappinfo info "$(lsappinfo front)"`)

// Whether a split beside the own pane may take focus: its window is its Rex session's active window, and Rex is the
// front app where lsappinfo can tell.
const ownFocus = async ($: EngineInterface, block: string) =>
  (await inActive($, block)) && frontApp(await front($)) !== 'other'

// While Rex is the front app, the one focused pane running a `claude` client among the sessions Rex apps are attached
// to: the pane a background session's command was typed in.
const viewerPane = async ($: EngineInterface) => {
  if (!isRexFront(await front($))) return undefined
  const found: string[] = []
  for (const session of appSessionIds(await rexJson($, ['client', 'ls', '--json']))) {
    const block = focusedBlock(await rexJson($, ['session', 'inspect', session, '--json']))
    if (block && !found.includes(block) && runsClaude(await processOf($, block))) found.push(block)
  }
  return found.length === 1 ? found[0] : undefined
}

// The one session Rex apps are attached to, or undefined when there are none or several.
const onlyAppSession = async ($: EngineInterface) => {
  const sessions = appSessionIds(await rexJson($, ['client', 'ls', '--json']))
  return sessions.length === 1 ? sessions[0] : undefined
}

// The rex arguments that open `argv` for `m`, as `place` decides from the facts this mode needs, gathered in order and
// only as far as needed. Every pane starts in `cwd` with this session's CLAUDE_CONFIG_DIR (absent there when unset
// here).
const placement = async ($: EngineInterface, m: Mode, cwd: string, argv: readonly string[]) => {
  const tail = ['-c', cwd, '--env', 'CLAUDE_CONFIG_DIR', '--json', '--', ...argv]
  const own = await ownPane($)
  if (own) return place(m, { own: { block: own, focus: m === 'foreground' && (await ownFocus($, own)) } }, tail)
  if (m === 'foreground') return place(m, { viewer: await viewerPane($) }, tail)
  return place(m, { session: await onlyAppSession($) }, tail)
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

export const register: Register = on => {
  // The mode of the latest /fork, from its origin; the confirmation row arrives after command.run returns, and the
  // next fork row consumes it. No recorded /fork: background.
  let forkMode: Mode | undefined

  on('command.run', { command: 'fork' }, async ($, e, next) => {
    forkMode = mode(e.origin)
    return next(e)
  }).catch(($, e, next) => next(e))

  // Stores every row unchanged. Once a main-loop local_command row in /fork's confirmation grammar is stored, opens a
  // pane attached to the session it names.
  on('session.append', async ($, e, next) => {
    if (e.message.type !== 'system' || e.message.name !== 'local_command' || e.agentId) return next(e)
    const stored = await next(e)
    const id = forkId(textOf(e.message.content))
    if (id) {
      const m = forkMode ?? 'background'
      forkMode = undefined
      void open($, m, await $.session.root(), ['claude', 'attach', id])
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
    if ((await $.session.id()) !== before) void open($, m, root, ['claude', '--resume', before])
    return ran
  }).catch(($, e, next) => next(e))
}

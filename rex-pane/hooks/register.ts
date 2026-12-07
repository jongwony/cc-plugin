import { atom, update, type EngineInterface, type Register } from 'claude-code'
import { forkId } from './fork-id.ts'
import {
  appSessionIds,
  firstSeen,
  focusedBlock,
  frontApp,
  isRexFront,
  jobOwns,
  mode,
  NO_LSAPPINFO,
  ownership,
  place,
  socketBlocked,
  soleViewer,
  viewerAllowed,
  type Command,
} from './pane.ts'
import type { HandledForks } from '../types'

const handledForks = atom({ plugin: 'rex-pane', key: 'handledForks' } as const, [] as HandledForks)
const sandboxToasted = atom({ plugin: 'rex-pane', key: 'sandboxToasted' } as const, false)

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

// Shows, once per session, that a sandbox around process.run blocks the Rex socket; every other failure while looking
// for a pane stays silent.
const noteBlocked = async ($: EngineInterface, stderr: string) => {
  if (!socketBlocked(stderr)) return
  let first = false
  await update($, sandboxToasted, shown => {
    first = !shown
    return true
  })
  if (first) $.ui.toast('rex-pane: a sandbox on process.run blocks the rex socket, so no pane opens')
}

// Which Rex server a call reaches: `inherited` keeps this session's environment (its own pane's server); `local` drops
// REX_SERVER so rex reaches this machine's default server, the one this Mac's Rex app and lsappinfo describe.
type Server = 'inherited' | 'local'

const rex = async ($: EngineInterface, args: readonly string[], server: Server = 'inherited') => {
  const script = server === 'local' ? `unset REX_SERVER\n${REX}` : REX
  const ran = await $.process.run(['/bin/sh', '-c', script, 'sh', ...args], { cwd: '/' })
  if (ran.exitCode !== 0) await noteBlocked($, ran.stderr)
  return ran
}

// Parsed stdout of a rex call that exited 0; undefined otherwise.
const rexJson = async ($: EngineInterface, args: readonly string[], server: Server = 'inherited') => {
  const ran = await rex($, args, server)
  if (ran.exitCode !== 0) return undefined
  try {
    return JSON.parse(ran.stdout) as unknown
  } catch {
    return undefined
  }
}

const sh = async ($: EngineInterface, script: string) => (await $.process.run(['/bin/sh', '-c', script], { cwd: '/' })).stdout

const processOf = ($: EngineInterface, block: string, server: Server = 'inherited') =>
  rexJson($, ['block', 'call', '-b', block, 'process'], server)

// This Claude's pid as the engine names it (CLAUDE_PID); undefined when the engine cannot give it.
const claudePid = async ($: EngineInterface) => {
  try {
    const pid = Number((await $.process.hookEnv()).CLAUDE_PID)
    return Number.isInteger(pid) && pid > 0 ? pid : undefined
  } catch {
    return undefined
  }
}

// This session's own pane: $REX_BLOCK, held only while that pane's foreground process is this Claude (CLAUDE_PID).
// 'none' with no REX_BLOCK or a readable pane whose foreground is another process; 'unknown' when REX_BLOCK is set but
// ownership cannot be read (a failed or unparsable process read, no CLAUDE_PID).
const ownPane = async ($: EngineInterface): Promise<string | 'none' | 'unknown'> => {
  const own = await $.env.get('REX_BLOCK')
  if (!own) return 'none'
  const pid = await claudePid($)
  if (pid === undefined) return 'unknown'
  const owned = ownership(await processOf($, own), pid)
  return owned === undefined ? 'unknown' : owned ? own : 'none'
}

// Whether this session is one the Claude daemon runs: its CLAUDE_JOB_DIR names it (`jobOwns`). Such a session has no
// pane of its own; a `claude -p` or tool shell started inside it inherits CLAUDE_JOB_DIR but is not the job's session.
const daemonRun = async ($: EngineInterface, sessionId: string) => {
  const dir = await $.env.get('CLAUDE_JOB_DIR')
  if (!dir) return false
  try {
    return jobOwns(dir, await $.fs.read(`${dir.replace(/\/+$/, '')}/state.json`), sessionId)
  } catch {
    return false
  }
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

// While Rex is the front app, the one focused pane running a `claude` client among the sessions this Mac's Rex app is
// attached to, read from this machine's default Rex server: the pane a daemon-run session's command was typed in.
const viewerPane = async ($: EngineInterface) => {
  if (!isRexFront(await front($))) return undefined
  const clients = await rexJson($, ['client', 'ls', '--json'], 'local')
  const sessions = clients === undefined ? undefined : appSessionIds(clients)
  if (sessions === undefined) return undefined
  const reads: { block: string | undefined; proc: unknown }[] = []
  for (const session of sessions) {
    const block = focusedBlock(await rexJson($, ['session', 'inspect', session, '--json'], 'local'))
    if (block === undefined) return undefined
    reads.push({ block, proc: await processOf($, block, 'local') })
  }
  return soleViewer(sessions, reads)
}

// The rex arguments that open `argv` for `c`, and the server the split goes to, as `place` decides from the facts
// gathered in order and only as far as needed. A daemon-run session (`daemon`) has no own pane: it looks only for the
// pane viewing it, as `viewerAllowed` admits, on the local server. Any other session splits beside its own pane, and
// ownership that cannot be read opens nothing. Every pane starts in `cwd` with this session's CLAUDE_CONFIG_DIR (absent
// there when unset here).
const placement = async (
  $: EngineInterface,
  c: Command,
  daemon: boolean,
  cwd: string,
  argv: readonly string[],
): Promise<{ args: string[]; server: Server } | undefined> => {
  const tail = ['-c', cwd, '--env', 'CLAUDE_CONFIG_DIR', '--json', '--', ...argv]
  if (daemon) {
    if (!viewerAllowed(c, true)) return undefined
    const args = place(c, { viewer: await viewerPane($) }, tail)
    return args && { args, server: 'local' }
  }
  const own = await ownPane($)
  if (own === 'unknown' || own === 'none') return undefined
  const args = place(c, { own: { block: own, focus: c.cmd === 'fork' && (await ownFocus($, own)) } }, tail)
  return args && { args, server: 'inherited' }
}

// Opens `argv` as `placement` says. Nowhere to open it, or a failure while looking: nothing happens. A failed rex call
// after that toasts. Never rejects.
const open = async ($: EngineInterface, c: Command, daemon: boolean, cwd: string, argv: readonly string[]) => {
  let found: { args: string[]; server: Server } | undefined
  try {
    found = await placement($, c, daemon, cwd, argv)
  } catch {
    return
  }
  if (!found) return
  const { args, server } = found
  try {
    const ran = await rex($, args, server)
    if (ran.exitCode !== 0 && !socketBlocked(ran.stderr)) $.ui.toast(ran.stderr.trim() || `rex ${args[0]} exited ${ran.exitCode}`)
  } catch (err) {
    try {
      $.ui.toast(String(err))
    } catch {}
  }
}

// Starts `open` without holding up the caller, and has a headless run wait for it at its exit.
const launch = ($: EngineInterface, c: Command, daemon: boolean, cwd: string, argv: readonly string[]) => {
  const work = open($, c, daemon, cwd, argv)
  try {
    $.session.waitUntil(work, { label: 'rex-pane' })
  } catch {}
}

// Whether fork `id` is new to this conversation; records it either way, kept with the conversation so a resume or a
// fork of it brings the record back.
const freshFork = async ($: EngineInterface, id: string) => {
  let fresh = false
  await update(
    $,
    handledForks,
    handled => {
      const seen = firstSeen(handled, id)
      fresh = seen.fresh
      return seen.handled
    },
    { lasts: 'transcript' },
  )
  return fresh
}

export const register: Register = on => {
  // Stores every row unchanged. Once a main-loop local_command row in /fork's confirmation grammar is stored, opens a
  // pane attached to the session it names, unless this session already handled that fork id.
  on('session.append', async ($, e, next) => {
    if (e.message.type !== 'system' || e.message.name !== 'local_command' || e.agentId) return next(e)
    const stored = await next(e)
    const id = forkId(textOf(e.message.content))
    if (id && (await freshFork($, id)))
      launch($, { cmd: 'fork' }, await daemonRun($, await $.session.id()), await $.session.root(), ['claude', 'attach', id])
    return stored
  }).catch(($, e, next) => next(e))

  // Once /branch has moved this process onto the branch, opens a pane resuming the original session from the
  // session root, without taking focus. Whether the session is daemon-run is read before /branch changes its id.
  on('command.run', { command: 'branch' }, async ($, e, next) => {
    const c: Command = { cmd: 'branch', mode: mode(e.origin) }
    const root = await $.session.root()
    const before = await $.session.id()
    const daemon = await daemonRun($, before)
    const ran = await next(e)
    if ((await $.session.id()) !== before) launch($, c, daemon, root, ['claude', '--resume', before])
    return ran
  }).catch(($, e, next) => next(e))
}

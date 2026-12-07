import { atom, update, type EngineInterface, type Register } from 'claude-code'
import { forkId } from './fork-id.ts'
import {
  appSessionIds,
  focusedBlock,
  focusFor,
  forkRowCandidate,
  frontApp,
  isRexFront,
  mode,
  NO_LSAPPINFO,
  ownership,
  paneCommand,
  place,
  registryDaemon,
  socketBlocked,
  soleViewer,
  viewerAllowed,
  type Command,
} from './pane.ts'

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
// REX_SERVER and the session, block and client a daemon inherited from the pane it started in, so rex reaches this
// machine's default server — the one this Mac's Rex app and lsappinfo describe — with no stale default target.
type Server = 'inherited' | 'local'

const rex = async ($: EngineInterface, args: readonly string[], server: Server = 'inherited') => {
  const script = server === 'local' ? `unset REX_SERVER REX_SESSION REX_BLOCK REX_CLIENT\n${REX}` : REX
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

// Discovery reads (process, layout, clients) give up after 2 s each, so a slow server cannot stretch a search over
// several sessions; the split itself keeps rex's default.
const PROBE = '--timeout=2s'

const processOf = ($: EngineInterface, block: string, server: Server = 'inherited') =>
  rexJson($, [PROBE, 'block', 'call', '-b', block, 'process'], server)

// This Claude's pid as the engine names it (CLAUDE_PID); undefined when the engine cannot give it.
const claudePid = async ($: EngineInterface) => {
  try {
    const pid = Number((await $.process.hookEnv()).CLAUDE_PID)
    return Number.isInteger(pid) && pid > 0 ? pid : undefined
  } catch {
    return undefined
  }
}

// This session's own pane: $REX_BLOCK, only while that pane's foreground process is this Claude (CLAUDE_PID); undefined
// otherwise — no REX_BLOCK, another foreground process, or a check that cannot be read (a failed process read, no
// CLAUDE_PID).
const ownPane = async ($: EngineInterface): Promise<string | undefined> => {
  const own = await $.env.get('REX_BLOCK')
  if (!own) return undefined
  const pid = await claudePid($)
  if (pid === undefined) return undefined
  return ownership(await processOf($, own), pid) ? own : undefined
}

// Whether this process is a session the Claude daemon runs, from its session registry entry
// (`<CLAUDE_CONFIG_DIR or ~/.claude>/sessions/<CLAUDE_PID>.json`, as `registryDaemon` reads it). Such a session has no
// pane of its own. False when any of it cannot be read.
const daemonRun = async ($: EngineInterface) => {
  const dir = await $.env.get('CLAUDE_JOB_DIR')
  if (!dir) return false
  const pid = await claudePid($)
  if (pid === undefined) return false
  const config = (await $.env.get('CLAUDE_CONFIG_DIR')) || `${await $.env.get('HOME')}/.claude`
  try {
    return registryDaemon(await $.fs.read(`${config.replace(/\/+$/, '')}/sessions/${pid}.json`), pid, dir)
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
      focusedBlock(await rexJson($, [PROBE, 'session', 'inspect', block, '--json'])) === block
    )
  } catch {
    return false
  }
}

// While Rex is the front app, the one focused pane running a `claude` client among the sessions this Mac's Rex app is
// attached to, read from this machine's default Rex server: the pane a daemon-run session's command was typed in.
const viewerPane = async ($: EngineInterface) => {
  if (!isRexFront(await front($))) return undefined
  const clients = await rexJson($, [PROBE, 'client', 'ls', '--json'], 'local')
  if (clients === undefined) return undefined
  const sessions = appSessionIds(clients)
  const reads: { block: string | undefined; proc: unknown }[] = []
  for (const session of sessions) {
    const block = focusedBlock(await rexJson($, [PROBE, 'session', 'inspect', session, '--json'], 'local'))
    if (block === undefined) return undefined
    reads.push({ block, proc: await processOf($, block, 'local') })
  }
  return soleViewer(sessions, reads)
}

// The rex arguments that open `claude <argv…>` for `c`, and the server the split goes to, as `place` decides from the
// anchor found here. Whether to search for a viewer is decided here alone: a daemon-run session (`daemon`) has no own
// pane, and searches for the pane viewing it where `viewerAllowed` admits the command, on the local server. Any other
// session splits beside its own pane only. Every pane starts in `cwd` and runs claude through `paneCommand`, on this
// session's account: its CLAUDE_CONFIG_DIR passed as an env argument when set (empty included), unset in the pane when
// the session has none.
const placement = async (
  $: EngineInterface,
  c: Command,
  daemon: boolean,
  cwd: string,
  argv: readonly string[],
): Promise<{ args: string[]; server: Server } | undefined> => {
  const configDir = await $.env.get('CLAUDE_CONFIG_DIR')
  const tail = ['-c', cwd, '--json', '--', ...paneCommand(argv, configDir)]
  if (daemon) {
    if (!viewerAllowed(c)) return undefined
    const viewer = await viewerPane($)
    if (viewer === undefined) return undefined
    // The viewing pane is where the user is, by how it was found.
    return { args: place({ block: viewer, focus: focusFor(c.cmd, true) }, tail), server: 'local' }
  }
  const own = await ownPane($)
  if (own === undefined) return undefined
  // Beside its own pane, the user is there only while the focus check says so; /branch never asks.
  const at = c.cmd === 'fork' && (await ownFocus($, own))
  return { args: place({ block: own, focus: focusFor(c.cmd, at) }, tail), server: 'inherited' }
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

// Runs `work` without holding up the caller, and has a headless run wait for it at its exit.
const launch = ($: EngineInterface, work: Promise<unknown>) => {
  try {
    $.session.waitUntil(work, { label: 'rex-pane' })
  } catch {}
}

// Whether this session can reach a Rex pane at all: it runs in one (REX_BLOCK) or the Claude daemon runs it
// (CLAUDE_JOB_DIR). Neither: nothing is probed — no hookEnv, no registry read, no rex call.
const inRexReach = async ($: EngineInterface) =>
  Boolean((await $.env.get('REX_BLOCK')) || (await $.env.get('CLAUDE_JOB_DIR')))

export const register: Register = on => {
  // Hooks the command door only (a hook that can run at the tool-result door marks every tool result
  // screened_by_plugin). Stores every row unchanged. Once a main-loop local_command row in /fork's confirmation grammar
  // is stored, opens a pane attached to the session it names, starting in the session root as it stands when the row
  // is stored. The engine appends each row once and never on a load (a resume, a teleport, a subagent's saved
  // transcript), so a row seen here is a fork that just happened.
  on('session.append', { door: 'command' }, async ($, e, next) => {
    if (!forkRowCandidate(e)) return next(e)
    const stored = await next(e)
    const id = forkId(textOf(e.message.content))
    if (id && (await inRexReach($))) {
      const root = await $.session.root()
      launch(
        $,
        (async () => {
          try {
            await open($, { cmd: 'fork' }, await daemonRun($), root, ['attach', id])
          } catch {}
        })(),
      )
    }
    return stored
  }).catch(($, e, next) => next(e))

  // Once /branch has moved this process onto the branch, opens a pane resuming the original session from the
  // session root, without taking focus.
  on('command.run', { command: 'branch' }, async ($, e, next) => {
    if (!(await inRexReach($))) return next(e)
    const c: Command = { cmd: 'branch', mode: mode(e.origin) }
    const root = await $.session.root()
    const before = await $.session.id()
    const ran = await next(e)
    if ((await $.session.id()) !== before)
      launch(
        $,
        (async () => {
          try {
            await open($, c, await daemonRun($), root, ['--resume', before])
          } catch {}
        })(),
      )
    return ran
  }).catch(($, e, next) => next(e))
}

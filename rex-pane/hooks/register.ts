import { atom, read, update, type EngineInterface, type Register } from 'claude-code'
import { forkId } from './fork-id.ts'
import {
  appSessionIds,
  focusedBlock,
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
  withHandled,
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

// The rex arguments that open `claude <argv…>` for `c`, and the server the split goes to, as `place` decides from the
// anchor found here. Whether to search for a viewer is decided here alone: a daemon-run session (`daemon`) has no own
// pane, and searches for the pane viewing it where `viewerAllowed` admits the command, on the local server. Any other
// session splits beside its own pane only. Every pane starts in `cwd` with this session's CLAUDE_CONFIG_DIR (absent
// there when unset here) and runs claude through `paneCommand`.
const placement = async (
  $: EngineInterface,
  c: Command,
  daemon: boolean,
  cwd: string,
  argv: readonly string[],
): Promise<{ args: string[]; server: Server } | undefined> => {
  const tail = ['-c', cwd, '--env', 'CLAUDE_CONFIG_DIR', '--json', '--', ...paneCommand(argv)]
  if (daemon) {
    if (!viewerAllowed(c)) return undefined
    const viewer = await viewerPane($)
    if (viewer === undefined) return undefined
    // /fork beside the viewer takes focus; /branch never does.
    const args = place({ block: viewer, focus: c.cmd === 'fork' }, tail)
    return args && { args, server: 'local' }
  }
  const own = await ownPane($)
  if (own === undefined) return undefined
  // /fork beside its own pane takes focus only while the user is at that pane; /branch never does.
  const args = place({ block: own, focus: c.cmd === 'fork' && (await ownFocus($, own)) }, tail)
  return args && { args, server: 'inherited' }
}

// Opens `argv` as `placement` says; resolves true only when the split exited 0 (the pane opened). Nowhere to open it,
// or a failure while looking: nothing happens. A failed rex call after that toasts. Never rejects.
const open = async ($: EngineInterface, c: Command, daemon: boolean, cwd: string, argv: readonly string[]) => {
  let found: { args: string[]; server: Server } | undefined
  try {
    found = await placement($, c, daemon, cwd, argv)
  } catch {
    return false
  }
  if (!found) return false
  const { args, server } = found
  try {
    const ran = await rex($, args, server)
    if (ran.exitCode === 0) return true
    if (!socketBlocked(ran.stderr)) $.ui.toast(ran.stderr.trim() || `rex ${args[0]} exited ${ran.exitCode}`)
  } catch (err) {
    try {
      $.ui.toast(String(err))
    } catch {}
  }
  return false
}

// Runs `work` without holding up the caller, and has a headless run wait for it at its exit.
const launch = ($: EngineInterface, work: Promise<unknown>) => {
  try {
    $.session.waitUntil(work, { label: 'rex-pane' })
  } catch {}
}

// Fork ids whose pane opened in this process. Consulted before the kept record, and written even when keeping it fails.
const opened = new Set<string>()

// Fork ids whose pane is being opened now, reserved before any await: a second row of the same id meanwhile is skipped.
// Module-wide, beside `opened`, so a copy registered again on a reload sees a split an earlier copy is still making.
const inFlight = new Set<string>()

// Whether this session can reach a Rex pane at all: it runs in one (REX_BLOCK) or the Claude daemon runs it
// (CLAUDE_JOB_DIR). Neither: nothing is probed — no hookEnv, no registry read, no rex call.
const inRexReach = async ($: EngineInterface) =>
  Boolean((await $.env.get('REX_BLOCK')) || (await $.env.get('CLAUDE_JOB_DIR')))

// Whether fork `id` was already handled (its pane opened) in this process or in the record kept with the transcript:
// true, false, or undefined when the kept record cannot be read — the caller then opens nothing this time.
const handled = async ($: EngineInterface, id: string): Promise<boolean | undefined> => {
  if (opened.has(id)) return true
  try {
    return (await read($, handledForks)).includes(id)
  } catch {
    return undefined
  }
}

// Records fork `id` as handled: in this process at once, and kept with the conversation so a resume or a fork of it
// brings the record back; a failed write of the kept record leaves the process record standing.
const markHandled = async ($: EngineInterface, id: string) => {
  opened.add(id)
  try {
    await update($, handledForks, list => withHandled(list, id), { lasts: 'transcript' })
  } catch {}
}

export const register: Register = on => {
  // Stores every row unchanged. Once a main-loop local_command row in /fork's confirmation grammar is stored, opens a
  // pane attached to the session it names, unless that fork id is already handled or in flight. The id is recorded as
  // handled only once its pane opened, so a row that found nowhere to open, or whose split failed, may be retried. The
  // pane starts in the session root as it stands when the row is stored.
  on('session.append', async ($, e, next) => {
    if (e.message.type !== 'system' || e.message.name !== 'local_command' || e.agentId) return next(e)
    const stored = await next(e)
    const id = forkId(textOf(e.message.content))
    if (id && !inFlight.has(id)) {
      inFlight.add(id)
      let root: string
      try {
        if (!(await inRexReach($))) {
          inFlight.delete(id)
          return stored
        }
        root = await $.session.root()
      } catch {
        inFlight.delete(id)
        return stored
      }
      const work = (async () => {
        try {
          if ((await handled($, id)) !== false) return
          const daemon = await daemonRun($)
          if (await open($, { cmd: 'fork' }, daemon, root, ['attach', id])) await markHandled($, id)
        } catch {
        } finally {
          inFlight.delete(id)
        }
      })()
      launch($, work)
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

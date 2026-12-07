type Json = unknown

export type Mode = 'foreground' | 'background'

// A /branch the user typed at a terminal (`composer`) is foreground: its pane may open beside the pane viewing a
// background session. Every other origin (Remote Control, SDK, a peer, a schedule, a plugin, an unknown one) is
// background: its pane opens only beside the session's own pane.
export const mode = (origin: { kind: string } | undefined): Mode =>
  origin?.kind === 'composer' ? 'foreground' : 'background'

const field = (value: Json, key: string): Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, Json>)[key] : undefined

const foreground = (proc: Json) => field(proc, 'foreground')

// `proc` is `rex block call -b BLOCK process` output, whose foreground pid is the pane's foreground process-group
// leader: true only when it is `pid` (this Claude's, as the engine names it). A read with no foreground pid, or no usable
// pid for this Claude, is false: a pane this session cannot show is its own is not its own.
export const ownership = (proc: Json, pid: number | undefined): boolean => {
  const fg = field(foreground(proc), 'pid')
  return typeof fg === 'number' && pid !== undefined && Number.isInteger(pid) && pid > 0 && fg === pid
}

// Whether the job directory `path` with its state file text `stateText` is this session's: `path` is absolute and ends
// in `jobs/<8 lowercase hex>`, and the state names `sessionId`. Only a session the Claude daemon runs has one; a
// `claude -p` or tool shell started inside it inherits CLAUDE_JOB_DIR but is another session.
export const jobOwns = (path: string, stateText: string, sessionId: string): boolean => {
  const trimmed = path.replace(/\/+$/, '')
  const parts = trimmed.split('/')
  if (!trimmed.startsWith('/') || parts.length < 3) return false
  if (parts[parts.length - 2] !== 'jobs' || !/^[0-9a-f]{8}$/.test(parts[parts.length - 1] ?? '')) return false
  let state: Json
  try {
    state = JSON.parse(stateText)
  } catch {
    return false
  }
  const owner = field(state, 'sessionId')
  return typeof owner === 'string' && owner !== '' && owner === sessionId
}

// `proc` as in ownership: true when the pane's foreground program is a `claude` client, false when it is another
// program, undefined when the read names no foreground program (no `foreground`, no string `argv0`, or an `argv0`
// whose basename is empty).
export const runsClaude = (proc: Json): boolean | undefined => {
  const argv0 = field(foreground(proc), 'argv0')
  if (typeof argv0 !== 'string') return undefined
  const name = argv0.split('/').pop() ?? ''
  if (name === '') return undefined
  return name === 'claude'
}

// `clients` is `rex client ls --json` output: the sessions this Mac's connected Rex app is attached to, each once — not
// a CLI, not a client Rex keeps after losing its connection, not a Rex app on another device (iPhone, iPad, another Mac
// reaching the server over the network), whose focus the front-app check on this Mac cannot see. This Mac's app is a
// local peer: its principal's transport is `unix`.
export const appSessionIds = (clients: Json) => {
  const list = field(clients, 'clients')
  if (!Array.isArray(list)) return []
  const ids: string[] = []
  for (const client of list) {
    const info = field(client, 'info')
    if (field(info, 'kind') !== 'app' || field(info, 'platform') !== 'macos') continue
    if (field(field(client, 'principal'), 'transport') !== 'unix') continue
    if (field(client, 'connection_state') !== 'connected') continue
    const sessions = field(client, 'session_ids')
    if (!Array.isArray(sessions)) continue
    for (const id of sessions) if (typeof id === 'string' && !ids.includes(id)) ids.push(id)
  }
  return ids
}

// `inspect` is `rex session inspect SESSION --json` output: the focused block of its active window, or undefined.
export const focusedBlock = (inspect: Json) => {
  const active = field(inspect, 'active_window_id')
  const windows = field(inspect, 'windows')
  if (typeof active !== 'string' || !Array.isArray(windows)) return undefined
  const block = field(
    windows.find(w => field(w, 'window_id') === active),
    'focused_block_id',
  )
  return typeof block === 'string' ? block : undefined
}

// The one pane viewing a background session, from the reads the caller gathered: `sessions` the Rex app's sessions
// (undefined when that read failed), and for each session its focused block and that block's process read, in order.
// Any failed read, a focused block whose foreground program cannot be named, or anything but exactly one focused
// `claude` pane, leaves it undefined: a gap never narrows the count to one.
export const soleViewer = (
  sessions: readonly string[] | undefined,
  reads: readonly { block: string | undefined; proc: Json }[],
): string | undefined => {
  if (sessions === undefined || reads.length !== sessions.length) return undefined
  const found: string[] = []
  for (const r of reads) {
    if (r.block === undefined || r.proc === undefined) return undefined
    const claude = runsClaude(r.proc)
    if (claude === undefined) return undefined
    if (claude && !found.includes(r.block)) found.push(r.block)
  }
  return found.length === 1 ? found[0] : undefined
}

// `handled` with fork `id` recorded, once: a fork id is recorded only after its pane opened, and a recorded id opens
// nothing again. The list it was given is left unchanged.
export const withHandled = (handled: readonly string[] | undefined, id: string): readonly string[] => {
  const list = handled ?? []
  return list.includes(id) ? list : [...list, id]
}

// Whether a rex call's stderr says its connection to the Rex socket was refused by a sandbox around process.run: the
// socket dial's own form (`dial unix …: connect: operation not permitted`), not any EPERM.
export const socketBlocked = (stderr: string) => /connect: operation not permitted/i.test(stderr)

// `text` is `lsappinfo info` of the front application: true when it is the Rex app.
export const isRexFront = (text: string) => text.includes('bundleID="com.superlogical.rex"')

// What the shell that reads the front app prints where `lsappinfo` does not exist (a machine other than macOS).
export const NO_LSAPPINFO = 'no-lsappinfo'

// The front-app read for the own pane's focus: `rex` when Rex is in front, `other` when another app is, `unknown`
// where there is no `lsappinfo` to ask.
export const frontApp = (text: string): 'rex' | 'other' | 'unknown' =>
  text.trim() === NO_LSAPPINFO ? 'unknown' : isRexFront(text) ? 'rex' : 'other'

// Which command a pane is for: /fork, or /branch with the mode its origin gave.
export type Command = { cmd: 'fork' } | { cmd: 'branch'; mode: Mode }

// Whether a session may look for the pane viewing it: only a daemon-run session (its job directory names it, as
// `jobOwns` reads) is viewed through a Rex pane at all, and among commands only /fork and a /branch typed at a terminal
// look. A session in another terminal or a `claude -p` run opens nothing this way.
export const viewerAllowed = (c: Command, daemonRun: boolean) => daemonRun && (c.cmd === 'fork' || c.mode === 'foreground')

// Where a pane opens, from the anchor the caller found: `own` is this session's own pane, with `focus` whether the user
// is at it now; `viewer` the pane viewing a background session, which the caller supplies only where `viewerAllowed`
// admits a search. Returns the rex argv ending in `tail`, or undefined when there is no anchor.
// - /fork: beside the own pane, focused only when `focus`; else beside the viewer, focused.
// - /branch never takes focus: beside the own pane, else beside the viewer.
export const place = (
  c: Command,
  a: { own?: { block: string; focus: boolean }; viewer?: string },
  tail: readonly string[],
): string[] | undefined => {
  if (c.cmd === 'fork') {
    if (a.own) return a.own.focus ? ['split', '-b', a.own.block, ...tail] : ['split', '-b', a.own.block, '--focus=false', ...tail]
    return a.viewer ? ['split', '-b', a.viewer, ...tail] : undefined
  }
  const anchor = a.own?.block ?? a.viewer
  return anchor ? ['split', '-b', anchor, '--focus=false', ...tail] : undefined
}

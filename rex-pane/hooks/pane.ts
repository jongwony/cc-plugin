type Json = unknown

export type Mode = 'foreground' | 'background'

// A command the user typed at a terminal (`composer`) opens its pane in the foreground: it may take focus. Every other
// origin (Remote Control, SDK, a peer, a schedule, a plugin, an unknown one) is background: it never moves focus.
export const mode = (origin: { kind: string } | undefined): Mode =>
  origin?.kind === 'composer' ? 'foreground' : 'background'

const field = (value: Json, key: string): Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, Json>)[key] : undefined

const foreground = (proc: Json) => field(proc, 'foreground')

// `proc` is `rex block call -b BLOCK process` output, whose foreground pid is the pane's foreground process-group
// leader: true when it is one of `ids` (this Claude's pid, and its parent's pid where that parent leads Claude's
// process group). NaN ids match nothing.
export const ownsPane = (proc: Json, ids: readonly number[]) => {
  const fg = field(foreground(proc), 'pid')
  return typeof fg === 'number' && ids.includes(fg)
}

// `proc` as in ownsPane: true when the pane's foreground program is a `claude` client.
export const runsClaude = (proc: Json) => {
  const argv0 = field(foreground(proc), 'argv0')
  return typeof argv0 === 'string' && argv0.split('/').pop() === 'claude'
}

// `clients` is `rex client ls --json` output: the sessions Rex apps (not CLIs) are attached to, each once.
export const appSessionIds = (clients: Json) => {
  const list = field(clients, 'clients')
  if (!Array.isArray(list)) return []
  const ids: string[] = []
  for (const client of list) {
    if (field(field(client, 'info'), 'kind') !== 'app') continue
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

// The ids `ownsPane` accepts, from the shell line `<pid> [<parent pid>]` that names this Claude and, where its parent
// leads its process group (a wrapper that launched it), that parent.
export const ownIds = (line: string) =>
  line
    .trim()
    .split(/\s+/)
    .filter(word => word !== '')
    .map(Number)
    .filter(id => Number.isInteger(id) && id > 0)

// The one pane viewing a background session, from the reads the caller gathered: `sessions` the Rex app's sessions
// (undefined when that read failed), and for each session its focused block and that block's process read, in order.
// Any failed read, or anything but exactly one focused `claude` pane, leaves it undefined: a gap never narrows the
// count to one.
export const soleViewer = (
  sessions: readonly string[] | undefined,
  reads: readonly { block: string | undefined; proc: Json }[],
): string | undefined => {
  if (sessions === undefined || reads.length !== sessions.length) return undefined
  const found: string[] = []
  for (const r of reads) {
    if (r.block === undefined || r.proc === undefined) return undefined
    if (runsClaude(r.proc) && !found.includes(r.block)) found.push(r.block)
  }
  return found.length === 1 ? found[0] : undefined
}

// A /fork's pending mark: the mode its origin gave and the time (ms since the epoch) after which its confirmation row
// no longer counts as its own.
export type Pending = { mode: Mode; until: number }

// How long a /fork's confirmation row may take to arrive after the command ran.
export const PENDING_MS = 10_000

// The mode a confirmation row arriving at `now` takes from `pending`, or undefined when no live /fork mark is there.
// Either way the mark is spent: the caller clears it.
export const takePending = (pending: Pending | undefined, now: number): Mode | undefined =>
  pending !== undefined && now <= pending.until ? pending.mode : undefined

// `text` is `lsappinfo info` of the front application: true when it is the Rex app.
export const isRexFront = (text: string) => text.includes('bundleID="com.superlogical.rex"')

// What the shell that reads the front app prints where `lsappinfo` does not exist (a machine other than macOS).
export const NO_LSAPPINFO = 'no-lsappinfo'

// The front-app read for the own pane's focus: `rex` when Rex is in front, `other` when another app is, `unknown`
// where there is no `lsappinfo` to ask.
export const frontApp = (text: string): 'rex' | 'other' | 'unknown' =>
  text.trim() === NO_LSAPPINFO ? 'unknown' : isRexFront(text) ? 'rex' : 'other'

// Where a pane opens, as facts the caller gathered for its mode: `own` is this session's own pane, with `focus`
// whether a split beside it may take focus; `viewer` the pane viewing a background session; `session` the only Rex
// session the app is attached to. Returns the rex argv ending in `tail`, or undefined when there is nowhere to open
// it. Foreground: beside the own pane (focused only when `focus`), else beside the viewer, focused. Background: beside
// the own pane, else a new tab in `session`, never focused; the viewer is never used.
export const place = (
  m: Mode,
  a: { own?: { block: string; focus: boolean }; viewer?: string; session?: string },
  tail: readonly string[],
): string[] | undefined => {
  if (m === 'foreground') {
    if (a.own) return a.own.focus ? ['split', '-b', a.own.block, ...tail] : ['split', '-b', a.own.block, '--focus=false', ...tail]
    return a.viewer ? ['split', '-b', a.viewer, ...tail] : undefined
  }
  if (a.own) return ['split', '-b', a.own.block, '--focus=false', ...tail]
  return a.session ? ['run', '-s', a.session, '--focus=false', ...tail] : undefined
}

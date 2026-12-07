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
// leader: true when it is one of `ids` (this process's pid and process group). NaN ids match nothing.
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

// `inspect` as in focusedBlock: true when `block` is in its active window; false when not or unknown.
export const inActiveWindow = (inspect: Json, block: string) => {
  const active = field(inspect, 'active_window_id')
  return typeof active === 'string' && windowOf(inspect, block) === active
}

// `inspect` as in focusedBlock: the id of the window whose layers hold `block`, or undefined.
export const windowOf = (inspect: Json, block: string) => {
  const windows = field(inspect, 'windows')
  if (!Array.isArray(windows)) return undefined
  for (const w of windows) {
    const layers = field(w, 'layers')
    if (!Array.isArray(layers)) continue
    for (const layer of layers) {
      const blocks = field(layer, 'blocks')
      if (Array.isArray(blocks) && blocks.some(b => field(b, 'block_id') === block)) {
        const id = field(w, 'window_id')
        return typeof id === 'string' ? id : undefined
      }
    }
  }
  return undefined
}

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

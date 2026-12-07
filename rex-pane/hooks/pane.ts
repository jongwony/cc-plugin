type Json = unknown

export type Mode = 'foreground' | 'background'

// A command the user typed at a terminal (`composer`) opens its pane in the foreground: it may take focus. Every other
// origin (Remote Control, SDK, a peer, a schedule, a plugin, an unknown one) is background: it never moves focus.
export const mode = (origin: { kind: string } | undefined): Mode =>
  origin?.kind === 'composer' ? 'foreground' : 'background'

const field = (value: Json, key: string): Json =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, Json>)[key] : undefined

const foreground = (proc: Json) => field(proc, 'foreground')

// `proc` is `rex block call -b BLOCK process` output: true when that pane's foreground process is `pid`.
export const ownsPane = (proc: Json, pid: number) => {
  const fg = field(foreground(proc), 'pid')
  return typeof fg === 'number' && fg === pid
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

// `text` is `lsappinfo info` of the front application: true when it is the Rex app.
export const isRexFront = (text: string) => text.includes('bundleID="com.superlogical.rex"')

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
// `pid`, is false.
export const ownership = (proc: Json, pid: number | undefined): boolean => {
  const fg = field(foreground(proc), 'pid')
  return typeof fg === 'number' && pid !== undefined && Number.isInteger(pid) && pid > 0 && fg === pid
}

// The job id `jobDir` names: its last segment when it is an absolute `…/jobs/<8 lowercase hex>` path; else undefined.
export const jobIdOf = (jobDir: string): string | undefined => {
  const trimmed = jobDir.replace(/\/+$/, '')
  const parts = trimmed.split('/')
  if (!trimmed.startsWith('/') || parts.length < 3) return undefined
  const id = parts[parts.length - 1] ?? ''
  return parts[parts.length - 2] === 'jobs' && /^[0-9a-f]{8}$/.test(id) ? id : undefined
}

// Whether this process is a session the Claude daemon runs, read from its own session registry entry
// (`<config>/sessions/<pid>.json`, text `entryText`): the entry names `pid`, its kind is `bg`, and its job id is the one
// `jobDir` (CLAUDE_JOB_DIR) names.
export const registryDaemon = (entryText: string, pid: number, jobDir: string): boolean => {
  const jobId = jobIdOf(jobDir)
  if (jobId === undefined) return false
  let entry: Json
  try {
    entry = JSON.parse(entryText)
  } catch {
    return false
  }
  return field(entry, 'pid') === pid && field(entry, 'kind') === 'bg' && field(entry, 'jobId') === jobId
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

// `clients` is `rex client ls --json` output: the sessions this Mac's connected Rex app is attached to, each once — a
// client whose kind is `app`, platform `macos` and principal transport `unix`, in any state but `lost` (a missing or
// other state counts as connected); no CLI, no app on another device.
export const appSessionIds = (clients: Json) => {
  const list = field(clients, 'clients')
  if (!Array.isArray(list)) return []
  const ids: string[] = []
  for (const client of list) {
    const info = field(client, 'info')
    if (field(info, 'kind') !== 'app' || field(info, 'platform') !== 'macos') continue
    if (field(field(client, 'principal'), 'transport') !== 'unix') continue
    if (field(client, 'connection_state') === 'lost') continue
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

// The one pane viewing a background session, from the completed reads of every session the Rex app is attached to:
// each session's focused block and that block's process read. Any failed read, a focused block whose foreground
// program cannot be named, or anything but exactly one focused `claude` pane, leaves it undefined.
export const soleViewer = (reads: readonly { block: string | undefined; proc: Json }[]): string | undefined => {
  const found: string[] = []
  for (const r of reads) {
    if (r.block === undefined || r.proc === undefined) return undefined
    const claude = runsClaude(r.proc)
    if (claude === undefined) return undefined
    if (claude && !found.includes(r.block)) found.push(r.block)
  }
  return found.length === 1 ? found[0] : undefined
}

// Whether a rex call's stderr says its connection to the Rex socket was refused by a sandbox around process.run: the
// socket dial's own form (`dial unix …: connect: operation not permitted`), not any EPERM.
export const socketBlocked = (stderr: string) => /dial unix [^\n]*: connect: operation not permitted/i.test(stderr)

// What the shell that reads the front app prints where `lsappinfo` does not exist (a machine other than macOS).
export const NO_LSAPPINFO = 'no-lsappinfo'

// The one reader of the front-app read (`lsappinfo info` of the front application, or NO_LSAPPINFO): `rex` when Rex
// is in front, `other` when another app is, `unknown` where there is no `lsappinfo` to ask.
export const frontApp = (text: string): 'rex' | 'other' | 'unknown' =>
  text.trim() === NO_LSAPPINFO
    ? 'unknown'
    : text.includes('bundleID="com.superlogical.rex"')
      ? 'rex'
      : 'other'

// Whether a stored row may be /fork's confirmation: a main-loop (no agentId) system `local_command` row. The door
// (`command`) is the hook registration's matcher alone. The row's text is forkId's to read.
export const forkRowCandidate = (row: { agentId?: string; message: { type: string; name?: string } }) =>
  !row.agentId && row.message.type === 'system' && row.message.name === 'local_command'

// Which command a pane is for: /fork, or /branch with the mode its origin gave.
export type Command = { cmd: 'fork' } | { cmd: 'branch'; mode: Mode }

// Whether a command may open beside the pane viewing a background session, judged by the command alone: /fork, and a
// /branch typed at a terminal. Which sessions search for a viewer at all (daemon-run ones) is the caller's.
export const viewerAllowed = (c: Command) => c.cmd === 'fork' || c.mode === 'foreground'

// The script a new pane runs `claude` through. Its claude arguments arrive as positional parameters, never as text in
// the script. Contract:
// - claude runs in its own process group, the pane's foreground one (`set -m`).
// - A claude stopped by Ctrl-Z is resumed (`fg`), every time; a stop reads as status 145–150.
// - The pane is held open, showing `claude <args> exited <status>` and waiting for Enter, when the whole run took 3
//   whole seconds or less, or when claude failed (0 < status < 128). Otherwise it closes.
// - Before that prompt the terminal is restored to sane settings, so Enter ends the wait whatever mode claude left.
// - It exits with claude's last status.
export const HOLD =
  'set -m; r() { fg >/dev/null 2>&1; c=$?; if [ "$c" -ge 145 ] && [ "$c" -le 150 ]; then r; fi; }; s=$(date +%s); claude "$@"; c=$?; if [ "$c" -ge 145 ] && [ "$c" -le 150 ]; then r; fi; e=$(( $(date +%s) - s )); if [ "$e" -le 3 ] || { [ "$c" -gt 0 ] && [ "$c" -lt 128 ]; }; then stty sane 2>/dev/null; printf \'\\n[rex-pane] claude %s exited %s. Press Enter to close.\\n\' "$*" "$c"; read -r _; fi; exit "$c"'

// The argv a new pane runs for `claude <args…>`: `claude` through HOLD in an interactive sh (`-i`) that reads no
// startup file (ENV unset). `env` sets the session's account after the login shell's environment: `configDir` set (an
// empty value included) → `CLAUDE_CONFIG_DIR=<value>` as one env argument; undefined → `-u CLAUDE_CONFIG_DIR`.
export const paneCommand = (args: readonly string[], configDir: string | undefined): string[] => [
  'env',
  '-u',
  'ENV',
  ...(configDir === undefined ? ['-u', 'CLAUDE_CONFIG_DIR'] : [`CLAUDE_CONFIG_DIR=${configDir}`]),
  'sh',
  '-i',
  '-c',
  HOLD,
  'sh',
  ...args,
]

// Whether a new pane for `cmd` takes focus, given `at`: whether the user is at the pane it opens beside (beside the
// viewing pane, true; beside the session's own pane, what the focus check read). /fork's pane takes focus there; a
// /branch pane never does — focus stays where /branch was typed.
export const focusFor = (cmd: Command['cmd'], at: boolean) => cmd === 'fork' && at

// The rex argv that opens a pane beside `anchor`, taking focus when `anchor.focus` says so, ending in `tail`.
export const place = (anchor: { block: string; focus: boolean }, tail: readonly string[]): string[] =>
  anchor.focus ? ['split', '-b', anchor.block, ...tail] : ['split', '-b', anchor.block, '--focus=false', ...tail]

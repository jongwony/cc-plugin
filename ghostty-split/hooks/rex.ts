export type Direction = 'left' | 'right'

export type Ran = { exitCode: number; stdout: string; stderr: string }

// Runs the Rex CLI with these arguments.
export type Rex = (args: readonly string[]) => Promise<Ran>

export const REX_BUNDLE = 'com.superlogical.rex'

// The Rex CLI on PATH, else the one inside the Rex server bundle; exits 127 when neither exists.
export const REX_SH =
  'r=$(command -v rex) || r="$HOME/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex"; ' +
  '[ -x "$r" ] || { echo "ghostty-split: rex CLI not found" >&2; exit 127; }; exec "$r" "$@"'

// The bundle id in `lsappinfo info -only bundleid <front ASN>` output, or undefined.
export const FRONT_SH = 'lsappinfo info -only bundleid "$(lsappinfo front)"'
export const frontBundle = (text: string) => text.match(/bundleID="([^"]*)"/i)?.[1]

const parse = (ran: Ran, what: string) => {
  if (ran.exitCode !== 0) throw new Error(ran.stderr.trim() || `rex ${what} exited ${ran.exitCode}`)
  return JSON.parse(ran.stdout)
}

// A block's foreground process, as `rex block call -b BLOCK process` prints it, is a claude client. A native install
// runs a versioned binary (`name` 2.1.336), so argv0 is read first.
export const isClaude = (proc: unknown) => {
  const fg = (proc as { foreground?: { argv0?: unknown; name?: unknown } } | null)?.foreground
  const word = typeof fg?.argv0 === 'string' ? fg.argv0 : typeof fg?.name === 'string' ? fg.name : ''
  return word.replace(/^-/, '').split('/').pop() === 'claude'
}

// The block a background session is viewed in: across the sessions this Mac's Rex app (a local `app` client) is
// attached to, the focused block of each session's active window whose foreground process is claude. Only a single
// such block is an answer; none, or several, is undefined.
export const viewerBlock = async (rex: Rex) => {
  const { clients = [] } = parse(await rex(['client', 'ls', '--json']), 'client ls')
  const sessions = new Set<string>()
  for (const c of clients) {
    if (c?.info?.kind !== 'app' || c?.info?.platform !== 'macos' || c?.principal?.transport !== 'unix') continue
    for (const s of c.session_ids ?? []) sessions.add(s)
  }
  const found: string[] = []
  for (const s of sessions) {
    const inspected = parse(await rex(['session', 'inspect', s, '--json']), 'session inspect')
    const block = (inspected.windows ?? []).find((w: { window_id?: string }) => w.window_id === inspected.active_window_id)
      ?.focused_block_id
    if (typeof block !== 'string') continue
    const proc = await rex(['block', 'call', '-b', block, 'process'])
    if (proc.exitCode === 0 && isClaude(JSON.parse(proc.stdout))) found.push(block)
  }
  return found.length === 1 ? found[0] : undefined
}

// Splits `anchor` toward `direction` with a shell started in `cwd` and types `command` into it, so the pane keeps its
// shell after the command ends. With `keepFocus` the anchor keeps focus. Throws on any failed rex call.
export const rexSplit = async (rex: Rex, anchor: string, cwd: string, direction: Direction, command: string, keepFocus: boolean) => {
  const args = ['split', '-b', anchor, `--split=${direction}`, '-c', cwd, '--json']
  if (keepFocus) args.push('--focus=false')
  const block = parse(await rex(args), 'split').block_ids?.[0]
  if (typeof block !== 'string') throw new Error('rex split returned no block')
  for (const step of [['send', '-b', block, command], ['send-key', '-b', block, 'enter']]) {
    const ran = await rex(step)
    if (ran.exitCode !== 0) throw new Error(ran.stderr.trim() || `rex ${step[0]} exited ${ran.exitCode}`)
  }
}

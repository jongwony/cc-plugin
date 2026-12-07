export type Direction = 'left' | 'right'

export type Ran = { exitCode: number; stdout: string; stderr: string }

// Runs the Rex CLI with these arguments.
export type Rex = (args: readonly string[]) => Promise<Ran>

export const REX_BUNDLE = 'com.superlogical.rex'

// The Rex CLI inside the Rex server bundle, else `rex` on PATH; exits 127 when neither exists.
export const REX_SH =
  'r="$HOME/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex"; ' +
  '[ -x "$r" ] || r=$(command -v rex) || { echo "ghostty-split: rex CLI not found" >&2; exit 127; }; exec "$r" "$@"'

// The bundle id in `lsappinfo info -only bundleid <front ASN>` output, or undefined. Without lsappinfo (not macOS)
// it exits 1.
export const FRONT_SH = 'command -v lsappinfo >/dev/null || exit 1; lsappinfo info -only bundleid "$(lsappinfo front)"'
export const frontBundle = (text: string) => text.match(/bundleID="([^"]*)"/i)?.[1]

export type Route = 'rex-own' | 'ghostty' | 'rex-viewer' | 'none'

// Which terminal a split goes to. `program`, `block`, `term`: TERM_PROGRAM, REX_BLOCK, TERM. A session with no
// TERM_PROGRAM has no terminal of its own (a background session: its daemon keeps TERM only); `rexFront` is read for
// it alone. Ghostty's candidates (TERM_PROGRAM=ghostty or TERM=xterm-ghostty) are as before this module existed.
export const route = async (
  env: { program?: string; block?: string; term?: string },
  rexFront: () => Promise<boolean>,
): Promise<Route> => {
  if (env.program === 'rex') return env.block ? 'rex-own' : 'none'
  const ghostty: Route = env.program === 'ghostty' || env.term === 'xterm-ghostty' ? 'ghostty' : 'none'
  if (env.program) return ghostty
  return (await rexFront()) ? 'rex-viewer' : ghostty
}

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

// The block a background session is viewed in. Rex reports which sessions this Mac's Rex app (a local `app` client)
// is attached to, not which one it shows, so only an app attached to exactly one session gives an answer: the focused
// block of that session's active window, when its foreground process is claude. Anything else is undefined; a failed
// rex call throws.
export const viewerBlock = async (rex: Rex) => {
  const { clients = [] } = parse(await rex(['client', 'ls', '--json']), 'client ls')
  const sessions = new Set<string>()
  for (const c of clients) {
    if (c?.info?.kind !== 'app' || c?.info?.platform !== 'macos' || c?.principal?.transport !== 'unix') continue
    for (const s of c.session_ids ?? []) sessions.add(s)
  }
  const [s, ...more] = sessions
  if (s === undefined || more.length) return undefined
  const inspected = parse(await rex(['session', 'inspect', s, '--json']), 'session inspect')
  const block = (inspected.windows ?? []).find((w: { window_id?: string }) => w.window_id === inspected.active_window_id)
    ?.focused_block_id
  if (typeof block !== 'string') return undefined
  return isClaude(parse(await rex(['block', 'call', '-b', block, 'process']), 'block call')) ? block : undefined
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

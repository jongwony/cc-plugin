export type Direction = 'left' | 'right'

export type Ran = { exitCode: number; stdout: string; stderr: string }

// Runs the Rex CLI with these arguments.
export type Rex = (args: readonly string[]) => Promise<Ran>

export const REX_BUNDLE = 'com.superlogical.rex'

// The Rex CLI inside the Rex server bundle, else `rex` on PATH; exits 127 when neither exists. It never starts a
// stopped Rex server.
export const REX_SH =
  'r="$HOME/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex"; ' +
  '[ -x "$r" ] || r=$(command -v rex) || { echo "ghostty-split: rex CLI not found" >&2; exit 127; }; ' +
  'exec "$r" --autostart=false "$@"'

// The bundle id in `lsappinfo info -only bundleid <front ASN>` output, or undefined. Without lsappinfo (not macOS)
// it exits 1.
export const FRONT_SH = 'command -v lsappinfo >/dev/null || exit 1; lsappinfo info -only bundleid "$(lsappinfo front)"'
export const frontBundle = (text: string) => text.match(/bundleID="([^"]*)"/i)?.[1]

export type Route = 'rex-own' | 'ghostty' | 'rex-viewer' | 'none'

// Which terminal a split goes to. `program`, `block`, `term`, `job`: TERM_PROGRAM, REX_BLOCK, TERM, CLAUDE_JOB_DIR.
// The Rex viewer rule takes only a background job (CLAUDE_JOB_DIR set, no TERM_PROGRAM), and `rexFront` is read for
// it alone. Ghostty's candidates: TERM_PROGRAM=ghostty, or TERM=xterm-ghostty.
export const route = async (
  env: { program?: string; block?: string; term?: string; job?: string },
  rexFront: () => Promise<boolean>,
): Promise<Route> => {
  if (env.program === 'rex') return env.block ? 'rex-own' : 'none'
  const ghostty: Route = env.program === 'ghostty' || env.term === 'xterm-ghostty' ? 'ghostty' : 'none'
  if (env.program || !env.job) return ghostty
  return (await rexFront()) ? 'rex-viewer' : ghostty
}

const parse = (ran: Ran, what: string) => {
  if (ran.exitCode !== 0) throw new Error(ran.stderr.trim() || `rex ${what} exited ${ran.exitCode}`)
  try {
    const value = JSON.parse(ran.stdout)
    if (value && typeof value === 'object') return value
  } catch {}
  throw new Error(`rex ${what} returned unexpected output`)
}

const CLAUDE_VERSIONED = /\/claude\/versions\/\d[^/]*$/

// A block's foreground process, as `rex block call -b BLOCK process` prints it, is a claude client: the first of
// script, argv0 and name present (Rex's own label order) is `claude` or a native versioned binary
// (`…/claude/versions/<version>`).
export const isClaude = (proc: unknown) => {
  const fg = (proc as { foreground?: { script?: unknown; argv0?: unknown; name?: unknown } } | null)?.foreground
  const label = [fg?.script, fg?.argv0, fg?.name].find(v => typeof v === 'string' && v !== '')
  if (typeof label !== 'string') return false
  const word = label.replace(/^-/, '')
  return word.split('/').pop() === 'claude' || CLAUDE_VERSIONED.test(word)
}

const list = (value: unknown, what: string): unknown[] => {
  if (value === undefined || value === null) return []
  if (Array.isArray(value)) return value
  throw new Error(`rex ${what} returned unexpected output`)
}

// The block a background session is viewed in, answered only for a Mac whose Rex app (a local `app` client) is
// attached to exactly one session: that session's active window's focused block, when it is a terminal block whose
// foreground process is claude. Anything else is undefined; a failed rex call throws.
export const viewerBlock = async (rex: Rex) => {
  const sessions = new Set<string>()
  for (const c of list(parse(await rex(['client', 'ls', '--json']), 'client ls').clients, 'client ls') as any[]) {
    if (c?.info?.kind !== 'app' || c?.info?.platform !== 'macos' || c?.principal?.transport !== 'unix') continue
    for (const s of list(c.session_ids, 'client ls')) if (typeof s === 'string') sessions.add(s)
  }
  const [s, ...more] = sessions
  if (s === undefined || more.length) return undefined
  const inspected = parse(await rex(['session', 'inspect', s, '--json']), 'session inspect')
  const block = (list(inspected.windows, 'session inspect') as any[]).find(w => w?.window_id === inspected.active_window_id)
    ?.focused_block_id
  if (typeof block !== 'string') return undefined
  if (!parse(await rex(['block', 'inspect', block, '--json']), 'block inspect').api?.methods?.process) return undefined
  return isClaude(parse(await rex(['block', 'call', '-b', block, 'process']), 'block call')) ? block : undefined
}

// Splits `anchor` toward `direction` with a shell started in `cwd`, unfocused, types `command` into it, so the pane
// keeps its shell after the command ends, and then focuses it unless `keepFocus`. Throws on any failed rex call.
export const rexSplit = async (rex: Rex, anchor: string, cwd: string, direction: Direction, command: string, keepFocus: boolean) => {
  const made = parse(await rex(['split', '-b', anchor, `--split=${direction}`, '-c', cwd, '--json', '--focus=false']), 'split')
  const block = Array.isArray(made.block_ids) ? made.block_ids[0] : undefined
  if (typeof block !== 'string' || block === '') throw new Error('rex split returned no block')
  const steps = [['send', '-b', block, command], ['send-key', '-b', block, 'enter']]
  if (!keepFocus) steps.push(['focus', block])
  for (const step of steps) {
    const ran = await rex(step)
    if (ran.exitCode !== 0) throw new Error(ran.stderr.trim() || `rex ${step[0]} exited ${ran.exitCode}`)
  }
}

export type Direction = 'left' | 'right'

export type Ran = { exitCode: number; stdout: string; stderr: string }

// Runs the Rex CLI with these arguments.
export type Rex = (args: readonly string[]) => Promise<Ran>

export const REX_BUNDLE = 'com.superlogical.rex'

// The Rex CLI inside the Rex server bundle, else `rex` on PATH; exits 127 when neither exists. It talks only to the
// Rex server of the machine this Claude runs on (REX_SERVER cleared) and never starts a stopped one.
export const REX_SH =
  'unset REX_SERVER; ' +
  'r="$HOME/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex"; ' +
  '[ -x "$r" ] || r=$(command -v rex) || { echo "ghostty-split: rex CLI not found" >&2; exit 127; }; ' +
  'exec "$r" --autostart=false "$@"'

// The bundle id in `lsappinfo info -only bundleid <front ASN>` output, or undefined. Without lsappinfo (not macOS)
// it exits 1.
export const FRONT_SH = 'command -v lsappinfo >/dev/null || exit 1; lsappinfo info -only bundleid "$(lsappinfo front)"'
export const frontBundle = (text: string) => text.match(/(?:bundleID|"CFBundleIdentifier")="([^"]*)"/i)?.[1]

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
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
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

// A block, with the session to name it in when the caller holds no REX_BLOCK in that session.
export type Target = { block: string; session?: string }

// The pids that can be this Claude, from `echo "$PPID $(ps -o ppid= -p "$PPID")"` run by a shell it starts: the
// shell's parent, and that parent's parent in case the run goes through a helper. Throws when none can be read.
export const PIDS_SH = 'echo "$PPID $(ps -o ppid= -p "$PPID")"'
export const claudePids = (stdout: string) => {
  const pids = stdout.trim().split(/\s+/).map(Number).filter(n => Number.isInteger(n) && n > 1)
  if (!pids.length) throw new Error("ghostty-split: could not read this Claude's pid")
  return pids
}

// `REX_BLOCK`'s pane is this Claude's own: its foreground process is one of `pids`.
export const ownPane = async (rex: Rex, block: string, pids: readonly number[]) => {
  const fg = (parse(await rex(['block', 'call', '-b', block, 'process']), 'block call') as { foreground?: { pid?: unknown } })
    .foreground?.pid
  return typeof fg === 'number' && pids.includes(fg)
}

const id = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined)

// The block a background session is viewed in, answered only where exactly one Rex app on this Mac (a local `app`
// client, not `lost`) is attached to exactly one session: that session's active window's focused block, when it is a
// terminal block on this Rex server's own host whose foreground process is claude. Anything else, a missing id
// included, is undefined; a failed rex call throws.
export const viewerBlock = async (rex: Rex): Promise<Target | undefined> => {
  const apps = (list(parse(await rex(['client', 'ls', '--json']), 'client ls').clients, 'client ls') as any[]).filter(
    c =>
      c?.info?.kind === 'app' &&
      c?.info?.platform === 'macos' &&
      c?.principal?.transport === 'unix' &&
      c?.connection_state !== 'lost',
  )
  if (apps.length !== 1) return undefined
  const sessions = list(apps[0].session_ids, 'client ls').filter(id) as string[]
  const [session, ...more] = new Set(sessions)
  if (session === undefined || more.length) return undefined
  const inspected = parse(await rex(['session', 'inspect', session, '--json']), 'session inspect')
  const active = id(inspected.active_window_id)
  if (!active) return undefined
  const block = id((list(inspected.windows, 'session inspect') as any[]).find(w => w?.window_id === active)?.focused_block_id)
  if (!block) return undefined
  const about = parse(await rex(['block', 'inspect', block, '-s', session, '--json']), 'block inspect')
  if (!about.api?.methods?.process) return undefined
  const host = id(parse(await rex(['whoami', '--json']), 'whoami').host_id)
  if (!host || id(about.block?.host_id) !== host) return undefined
  const proc = parse(await rex(['block', 'call', '-s', session, '-b', block, 'process']), 'block call')
  return isClaude(proc) ? { block, session } : undefined
}

// Splits the target toward `direction` with a shell started in `cwd`, unfocused, types `command` into it, so the pane
// keeps its shell after the command ends, and then focuses it unless `keepFocus`. Throws on any failed rex call; once
// the pane exists, the error names it.
export const rexSplit = async (rex: Rex, at: Target, cwd: string, direction: Direction, command: string, keepFocus: boolean) => {
  const s = at.session ? ['-s', at.session] : []
  const made = parse(await rex(['split', ...s, '-b', at.block, `--split=${direction}`, '-c', cwd, '--json', '--focus=false']), 'split')
  const block = Array.isArray(made.block_ids) ? made.block_ids[0] : undefined
  if (typeof block !== 'string' || block === '') throw new Error('rex split returned no block')
  const steps = [['send', ...s, '-b', block, command], ['send-key', ...s, '-b', block, 'enter']]
  if (!keepFocus) steps.push(['focus', ...s, block])
  for (const step of steps) {
    let why: string | undefined
    try {
      const ran = await rex(step)
      if (ran.exitCode !== 0) why = ran.stderr.trim() || `rex ${step[0]} exited ${ran.exitCode}`
    } catch (err) {
      why = err instanceof Error ? err.message : String(err)
    }
    if (why !== undefined)
      throw new Error(
        step[0] === 'focus'
          ? `${why} (rex focus; the command is running in new pane ${block})`
          : `${why} (rex ${step[0]}; new pane ${block} left open)`,
      )
  }
}

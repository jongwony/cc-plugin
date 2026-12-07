import type { EngineInterface, Register } from 'claude-code'
import { forkId } from './fork-id.ts'
import {
  type Direction,
  FRONT_SH,
  frontBundle,
  ownPane,
  REX_BUNDLE,
  REX_SH,
  type Route,
  rexSplit,
  route,
  viewerBlock,
} from './rex.ts'

export const SPLIT = `on run argv
  if application "Ghostty" is not running then return
  set claudePid to (item 1 of argv) as integer
  tell application "Ghostty"
    try
      set t to first terminal whose pid is claudePid
    on error errorMessage number errorNumber
      if errorNumber is not -1719 and errorNumber is not -1728 then error errorMessage number errorNumber
      if not frontmost then return
      set t to focused terminal of selected tab of front window
      set viewerPid to (pid of t) as text
      tell current application to set viewer to do shell script "ps -o comm= -p " & viewerPid & " | sed 's#.*/##'"
      if viewer is not "claude" then return
    end try
    set cfg to new surface configuration
    set initial working directory of cfg to item 2 of argv
    set initial input of cfg to (item 3 of argv) & linefeed
    if item 4 of argv is "left" then
      split t direction left with configuration cfg
    else
      split t direction right with configuration cfg
    end if
    if item 5 of argv is "focus" and frontmost then focus t
  end tell
end run`

const textOf = (content: readonly { type: string; text?: unknown }[]) =>
  content.map(block => (block.type === 'text' && typeof block.text === 'string' ? block.text : '')).join('')

// Runs SPLIT with the pid of this sh's parent (this Claude), or exits 0 silently without osascript.
const SPAWN = 'command -v osascript >/dev/null || exit 0; exec osascript - "$PPID" "$@"'

// Splits the Ghostty terminal whose pid is this Claude's and types `command` into the new pane; with `keepFocus` and
// Ghostty frontmost, focus returns to that terminal. A background session has no terminal of its own: there the
// terminal split is the focused one of Ghostty's front window, and only while Ghostty is frontmost and that terminal's
// foreground process is a `claude` client. Nothing happens unless osascript exists, Ghostty is running and one of
// those terminals is found; a failed run toasts.
const ghosttySplit = async ($: EngineInterface, cwd: string, direction: Direction, command: string, keepFocus: boolean) => {
  const ran = await $.process.run(['/bin/sh', '-c', SPAWN, 'sh', cwd, command, direction, keepFocus ? 'focus' : ''], {
    cwd: '/',
    stdin: SPLIT,
  })
  if (ran.exitCode !== 0) $.ui.toast(ran.stderr.trim() || `osascript exited ${ran.exitCode}`)
}

const rexOf = ($: EngineInterface) => (args: readonly string[]) =>
  $.process.run(['/bin/sh', '-c', REX_SH, 'sh', ...args], { cwd: '/' })

// False wherever the front app cannot be read, a failed spawn included.
const rexFront = async ($: EngineInterface) => {
  try {
    const ran = await $.process.run(['/bin/sh', '-c', FRONT_SH], { cwd: '/' })
    return ran.exitCode === 0 && frontBundle(ran.stdout) === REX_BUNDLE
  } catch {
    return false
  }
}

// This Claude's pid: the parent of the shell it starts.
const claudePid = async ($: EngineInterface) =>
  Number((await $.process.run(['/bin/sh', '-c', 'echo "$PPID"'], { cwd: '/' })).stdout.trim())

// Opens `command` beside the terminal `route` picks (README §Domain). A session no route reaches sees nothing; every
// later failure toasts. Never rejects.
const split = async ($: EngineInterface, cwd: string, direction: Direction, command: string, keepFocus: boolean) => {
  let block: string | undefined, to: Route
  try {
    block = await $.env.get('REX_BLOCK')
    const env = {
      program: await $.env.get('TERM_PROGRAM'),
      block,
      term: await $.env.get('TERM'),
      job: await $.env.get('CLAUDE_JOB_DIR'),
    }
    to = await route(env, () => rexFront($))
  } catch {
    return
  }
  try {
    if (to === 'rex-own' && block && (await ownPane(rexOf($), block, await claudePid($))))
      await rexSplit(rexOf($), { block }, cwd, direction, command, keepFocus)
    if (to === 'rex-viewer') {
      const viewer = await viewerBlock(rexOf($))
      if (viewer) await rexSplit(rexOf($), viewer, cwd, direction, command, keepFocus)
    }
    if (to === 'ghostty') await ghosttySplit($, cwd, direction, command, keepFocus)
  } catch (err) {
    try {
      $.ui.toast(err instanceof Error ? err.message : String(err))
    } catch {}
  }
}

// Each hook calls `next(e)` exactly once and throws only where `next` does: its own reads fail into the row or the
// command running as built.
export const register: Register = on => {
  // Stores every row unchanged. Once a main-loop local_command row in /fork's confirmation grammar is stored, starts a
  // right split attached to the session it names.
  on('session.append', async ($, e, next) => {
    let id: string | undefined
    try {
      if (e.message.type === 'system' && e.message.name === 'local_command' && !e.agentId)
        id = forkId(textOf(e.message.content))
    } catch {}
    if (!id) return next(e)
    const stored = await next(e)
    void Promise.resolve()
      .then(() => $.session.root())
      .then(root => split($, root, 'right', `claude attach ${id}`, false))
      .catch(() => {})
    return stored
  })

  // Starts the left split with the original session, from the session root, once /branch has moved this process onto
  // the branch.
  on('command.run', { command: 'branch' }, async ($, e, next) => {
    let root: string, before: string
    try {
      root = await $.session.root()
      before = await $.session.id()
    } catch {
      return next(e)
    }
    const ran = await next(e)
    void Promise.resolve()
      .then(() => $.session.id())
      .then(after => {
        if (after !== before) return split($, root, 'left', `claude --resume ${before}`, true)
      })
      .catch(() => {})
    return ran
  })
}

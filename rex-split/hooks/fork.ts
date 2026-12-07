import type { EngineInterface, Register } from 'claude-code'
import { forkId } from './fork-id.ts'
import {
  ANCESTORS_SH,
  ancestors,
  type Direction,
  FRONT_SH,
  frontBundle,
  ownPane,
  ownSplit,
  REX_BUNDLE,
  REX_LOCAL_SH,
  REX_SH,
  type Route,
  route,
  viewerSplit,
} from './rex.ts'

const textOf = (content: readonly { type: string; text?: unknown }[]) =>
  content.map(block => (block.type === 'text' && typeof block.text === 'string' ? block.text : '')).join('')

const sh = ($: EngineInterface, script: string, args: readonly string[] = []) =>
  $.process.run(['/bin/sh', '-c', script, 'sh', ...args], { cwd: '/' })

// False wherever the front app cannot be read, a failed spawn included.
const rexFront = async ($: EngineInterface) => {
  try {
    const ran = await sh($, FRONT_SH)
    return ran.exitCode === 0 && frontBundle(ran.stdout) === REX_BUNDLE
  } catch {
    return false
  }
}

// Opens `command` beside the pane `route` picks (README §Domain). A session no route reaches sees nothing; every
// later failure toasts. Never rejects.
const split = async ($: EngineInterface, cwd: string, direction: Direction, command: string, keepFocus: boolean) => {
  let block: string | undefined, to: Route
  try {
    block = await $.env.get('REX_BLOCK')
    const env = { program: await $.env.get('TERM_PROGRAM'), block, job: await $.env.get('CLAUDE_JOB_DIR') }
    to = await route(env, () => rexFront($))
  } catch {
    return
  }
  try {
    if (to === 'own' && block) {
      const rex = (args: readonly string[]) => sh($, REX_SH, args)
      if (await ownPane(rex, block, ancestors(await sh($, ANCESTORS_SH))))
        await ownSplit(rex, block, cwd, direction, command, keepFocus)
    }
    if (to === 'viewer') await viewerSplit(args => sh($, REX_LOCAL_SH, args), cwd, direction, command, keepFocus)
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

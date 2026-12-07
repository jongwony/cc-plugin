import type { EngineInterface, Register } from 'claude-code'
import { forkId } from './fork-id.ts'
import {
  ANCESTORS_SH,
  ancestors,
  ARGS_SH,
  type Direction,
  onAccount,
  ownPane,
  REX_LOCAL_SH,
  REX_SH,
  type Route,
  rexSplit,
  route,
  viewerBlock,
} from './rex.ts'

const textOf = (content: readonly { type: string; text?: unknown }[]) =>
  content.map(block => (block.type === 'text' && typeof block.text === 'string' ? block.text : '')).join('')

const sh = ($: EngineInterface, script: string, args: readonly string[] = []) =>
  $.process.run(['/bin/sh', '-c', script, 'sh', ...args], { cwd: '/' })

// Opens `command`, on this session's account, beside the pane `route` picks (README §Domain); a viewer must name the id
// `sessionOf` gives, the one the session had when the command ran, and its new pane never takes focus. A session no
// route reaches, or whose pane cannot be established, sees nothing; a failure once a pane is chosen toasts. Never
// rejects.
const split = async (
  $: EngineInterface,
  sessionOf: () => Promise<string>,
  cwd: string,
  direction: Direction,
  command: string,
  keepFocus: boolean,
) => {
  let block: string | undefined, job: string | undefined, to: Route, line: string
  try {
    block = await $.env.get('REX_BLOCK')
    job = await $.env.get('CLAUDE_JOB_DIR')
    to = route({ program: await $.env.get('TERM_PROGRAM'), block, job })
    line = onAccount(await $.env.get('CLAUDE_CONFIG_DIR'), command)
  } catch {
    return
  }
  try {
    if (to === 'own' && block) {
      const rex = (args: readonly string[]) => sh($, REX_SH, args)
      let own = false
      try {
        own = await ownPane(rex, block, ancestors(await sh($, ANCESTORS_SH)))
      } catch {}
      if (own) return await rexSplit(rex, { block }, cwd, direction, line, keepFocus)
      if (!job) return
      to = 'viewer'
    }
    if (to === 'viewer' && job) {
      const rex = (args: readonly string[]) => sh($, REX_LOCAL_SH, args)
      const session = await sessionOf()
      const names = [job.replace(/\/+$/, '').split('/').pop() ?? '', session, session.slice(0, 8)].filter(Boolean)
      const argsOf = async (pid: number) => {
        const ran = await sh($, ARGS_SH, [String(pid)])
        if (ran.exitCode !== 0) throw new Error(ran.stderr.trim() || `ps exited ${ran.exitCode}`)
        return ran.stdout
      }
      const viewer = await viewerBlock(rex, argsOf, names)
      if (viewer) await rexSplit(rex, viewer, cwd, direction, line, true)
    }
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
      .then(async () => split($, () => $.session.id(), await $.session.root(), 'right', `claude attach ${id}`, false))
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
        if (after !== before) return split($, async () => before, root, 'left', `claude --resume ${before}`, true)
      })
      .catch(() => {})
    return ran
  })
}

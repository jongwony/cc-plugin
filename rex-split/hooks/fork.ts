import type { EngineInterface, Register } from 'claude-code'
import { forkId } from './fork-id.ts'
import { type Direction, ownPane, PID_SH, paneOf, pidOf, type Rex, REX_SH, rexSplit } from './rex.ts'

const textOf = (content: readonly { type: string; text?: unknown }[]) =>
  content.map(block => (block.type === 'text' && typeof block.text === 'string' ? block.text : '')).join('')

const sh = ($: EngineInterface, script: string, args: readonly string[] = []) =>
  $.process.run(['/bin/sh', '-c', script, 'sh', ...args], { cwd: '/' })

// Opens `command`, on this session's account, beside this session's own Rex pane (README §Domain). A session with
// no such pane, whose pane cannot be established, or whose CLAUDE_CONFIG_DIR is relative, sees nothing; a failure
// once the pane is established toasts. Never rejects.
const split = async ($: EngineInterface, cwd: string, direction: Direction, command: string, keepFocus: boolean) => {
  const rex: Rex = args => sh($, REX_SH, args)
  let block: string | undefined, config: string | undefined
  try {
    block = paneOf({
      program: await $.env.get('TERM_PROGRAM'),
      block: await $.env.get('REX_BLOCK'),
      job: await $.env.get('CLAUDE_JOB_DIR'),
    })
    config = (await $.env.get('CLAUDE_CONFIG_DIR')) || undefined
    if (config && !config.startsWith('/')) return
    if (!block || !(await ownPane(rex, block, pidOf(await sh($, PID_SH))))) return
  } catch {
    return
  }
  try {
    await rexSplit(rex, block, cwd, direction, command, keepFocus, config)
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
      .then(async () => split($, await $.session.root(), 'right', `claude attach ${id}`, false))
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

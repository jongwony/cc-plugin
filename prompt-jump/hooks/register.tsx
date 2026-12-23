import type { EngineInterface, Register, UiKeyInput, UiKeyResult } from 'claude-code'

import { drawBand } from './band.tsx'
import { append, start, stopped, swap } from './feed.ts'
import { bandSeat, drawn, reported } from './painter.ts'
import { drawPane } from './pane.tsx'
import { isJumpKey, transcript } from './transcript.ts'
import type { Direction } from './transcript.ts'
import { closed, jump, loaded, move, open, PANE, swapped, toBottom, toggle } from './window.ts'

async function press(
  $: EngineInterface,
  direction: Direction,
  e: UiKeyInput,
  next: (e: UiKeyInput) => Promise<UiKeyResult>,
): Promise<UiKeyResult> {
  if (!isJumpKey(e)) return next(e)
  // In the window a jump key with nowhere to go is not a character of the filter.
  const pass = async () => (e.component === 'Pane' ? {} : next(e))
  const step = bandSeat().isFullscreen ? transcript.step(direction) : null
  if (step === null) return pass()
  if (step.kind === 'prompt') {
    await jump($, step.prompt.id)
    return {}
  }
  // `scroll:bottom` is an action of the prompt's alone.
  if (e.component !== 'Prompt') return pass()
  await toBottom($)
  return next({ ...e, action: 'scroll:bottom' })
}

// Hands each event to the one that owns what it changes.
export const register: Register = on => {
  // Another plugin can hold `/prompts`: its runs are heard here too.
  let hasCommand = false

  on('session.start', async ($, e, next) => {
    try {
      await $.command.register({ name: 'prompts', description: 'Find one of your prompts and jump to it', immediate: true, isTerminalOnly: true })
      hasCommand = true
    } catch (error) {
      $.ui.log(`/prompts is not there: ${String(error)}`, { to: 'debug' })
    }
    const r = await start($, () => next(e))
    await loaded($)
    return r
  })

  on('session.load', async ($, e, next) => {
    const r = await swap($, () => next(e))
    await swapped($)
    return r
  })

  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    if (e.agentId === undefined && e.reason === 'aborted') await stopped($)
    return r
  })

  // The rows of the main conversation that a prompt or a drawn row is found by, in order, with
  // who sent them. A hook at the `tool-result` door would mark every result as screened.
  on('session.append', { door: ['prompt', 'command', 'delivery', 'response', 'compaction'] }, ($, e, next) => {
    if (e.agentId === undefined) append($, e)
    return next(e)
  })

  // The terminal's own rows only: another surface shows its own part of the transcript.
  on('ui.render', { component: ['UserMessage', 'AssistantMessage', 'ToolUse', 'ToolResult', 'ToolGroup', 'CommandOutput'], surface: 'terminal' }, ($, e, next) => {
    if (e.component === 'UserMessage') transcript.drawn(e.requestId, e.props.origin.kind, e.props.text)
    transcript.report(e.component, e.requestId, e.props.onScreen)
    reported($)
    return next(e)
  })

  // Only a key held with Meta raises these, so a bracket or a j typed alone waits on nothing. The
  // band holds the keys once the person clicks it: they are heard there too.
  on('ui.key', { component: ['Prompt', 'AbovePrompt', 'Pane'], key: ['[', '{'], meta: true }, ($, e, next) => press($, 'up', e, next))
  on('ui.key', { component: ['Prompt', 'AbovePrompt', 'Pane'], key: [']', '}'], meta: true }, ($, e, next) => press($, 'down', e, next))

  // Taken where the band shows it, and in the window, whose field it would else reach. On the
  // Korean layout the key is ㅓ.
  on('ui.key', { component: ['Prompt', 'AbovePrompt', 'Pane'], key: ['j', 'ㅓ'], meta: true }, async ($, e, next) => {
    if (e.ctrl || e.shift || e.action !== undefined || !(bandSeat().isStanding || e.component === 'Pane')) return next(e)
    await toggle($)
    return {}
  })

  on('ui.key', { component: 'Pane', requestId: PANE, key: ['up', 'down'] }, async ($, e, next) => {
    if (e.ctrl || e.meta || e.shift) return next(e)
    await move($, e.key === 'up' ? -1 : 1)
    return {}
  })

  on('command.run', { command: 'prompts' }, async ($, e, next) => {
    if (!hasCommand) return next(e)
    if (!e.presentation.isFullscreen) return { text: 'The prompts window needs the fullscreen layout ("tui": "fullscreen").' }
    await open($)
    return {}
  })

  // The person's close: this plugin's own `$.ui.close` raises nothing here.
  on('ui.close', { id: PANE }, async ($, e, next) => {
    await closed($)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt', surface: 'terminal' }, ($, e, next) => (drawn($, e) ? drawBand($, e) : next(e)))
  on('ui.render', { component: 'Pane', requestId: PANE, surface: 'terminal' }, ($, e) => drawPane($, e))
}

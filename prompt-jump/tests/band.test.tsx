import type { On } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

type T$ = Engine
type TOn = On

const PLUGIN = 'prompt-jump'

const BAND = {
  plugin: PLUGIN,
  surface: 'terminal',
  component: 'AbovePrompt',
  requestId: 'site:above-prompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 9 },
    view: {},
  },
  viewport: { columns: 80, rows: 24, isFullscreen: true },
} as const

// A transcript row as the engine draws it; drawing it is how the band learns of a prompt.
const draw = async ($: T$, requestId: string, text: string, kind = 'composer', surface = 'terminal') => {
  const ui = await $.ui.mount({
    plugin: 'core',
    surface,
    component: 'UserMessage',
    requestId,
    props: { text, origin: { kind }, isExpanded: false },
  } as never)
  await ui.unmount()
}

// A transcript row that stays drawn, so a redraw the band asks for reaches it again.
const keep = ($: T$, requestId: string, text: string, kind = 'composer') =>
  $.ui.mount({
    plugin: 'core',
    surface: 'terminal',
    component: 'UserMessage',
    requestId,
    props: { text, origin: { kind }, isExpanded: false },
  } as never)

const engineDraws = (on: TOn) =>
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })

// The host's `cursor` value, held here so a test can start it off live.
const cursorHeld = (on: TOn, start: number | null) => {
  const held = { value: start as number | null, version: 1 }
  on('state.get', { plugin: PLUGIN, key: 'cursor' } as never, (() => ({ value: { value: held.value, version: held.version } })) as never)
  on('state.set', { plugin: PLUGIN, key: 'cursor' } as never, ((_: unknown, e: { value: number | null }) => {
    held.value = e.value
    held.version += 1
    return { value: { isSet: true, version: held.version } }
  }) as never)
  return held
}

const head = async (ui: { find: (q: { type: string; text: RegExp }) => Promise<{ text: string } | undefined> }) =>
  (await ui.find({ type: 'Text', text: /⇡/ }))?.text

test('band: draws nothing of its own with no prompts', async ($, on) => {
  engineDraws(on)
  const ui = await $.ui.mount(BAND)
  expect(await head(ui)).toBeUndefined()
  await ui.unmount()
})

test('band: points at the newest person prompt; placeholder rows and notifications are skipped', async ($, on) => {
  engineDraws(on)
  await draw($, 'placeholder', 'first')
  await draw($, 'u-1', '\nfirst\nmore')
  await draw($, 't-1', 'task done', 'task-notification')
  await draw($, 'u-2', 'second')
  await draw($, 'u-2', 'second')

  const ui = await $.ui.mount(BAND)
  expect(await head(ui)).toContain('2/2')
  expect(await ui.find({ type: 'Text', text: 'second' })).toBeDefined()
  await ui.unmount()
})

test('band: expanded, it lists the prompts in transcript order and collapses again', async ($, on) => {
  engineDraws(on)
  await draw($, 'u-1', 'one')
  await draw($, 'u-2', 'two')
  await draw($, 'u-3', 'three')

  const ui = await $.ui.mount(BAND)
  await $.ui.press({ plugin: PLUGIN, key: 'expand' })
  expect(await ui.find({ type: 'Text', text: /prompts 1–3 of 3/ })).toBeDefined()
  expect((await ui.find({ type: 'Text', text: /^1\. one/ }))?.text).toBe('1. one')
  expect((await ui.find({ type: 'Text', text: /^3\. three/ }))?.text).toBe('3. three')
  await $.ui.press({ plugin: PLUGIN, key: 'collapse' })
  expect(await head(ui)).toContain('3/3')
  await ui.unmount()
})

test('band: a stored cursor shows its prompt; prompt.submit returns it to live', async ($, on) => {
  engineDraws(on)
  on('prompt.submit', (_, e) => ({ text: e.text }) as never)
  const held = cursorHeld(on, 0)
  await draw($, 'u-1', 'one')
  await draw($, 'u-2', 'two')

  const ui = await $.ui.mount(BAND)
  expect(await head(ui)).toContain('1/2')

  await $.prompt.submit({ text: 'three', origin: { kind: 'composer' } } as never)
  expect(held.value).toBe(null)
  await ui.unmount()
  // The stubbed state.set redraws nobody, so the band is drawn afresh to read it.
  const again = await $.ui.mount(BAND)
  expect(await head(again)).toContain('2/2')
  await again.unmount()
})

test('band: a cursor past the list (a reload emptied it) reads as live', async ($, on) => {
  engineDraws(on)
  cursorHeld(on, 5)
  await draw($, 'u-1', 'one')

  const ui = await $.ui.mount(BAND)
  expect(await head(ui)).toContain('1/1')
  await ui.unmount()
})

test('band: a scroll that fails keeps the cursor where it was', async ($, on) => {
  engineDraws(on)
  const held = cursorHeld(on, null)
  await draw($, 'u-1', 'one')
  await draw($, 'u-2', 'two')

  const ui = await $.ui.mount(BAND)
  await $.ui.press({ plugin: PLUGIN, key: 'expand' })
  // Nothing beneath answers the scroll here, so it fails; the cursor must not move.
  await $.ui.press({ plugin: PLUGIN, key: 'p:u-1' }).catch(() => undefined)
  expect(held.value).toBe(null)
  await ui.unmount()
})

test('band: a row drawn after the band draws it again with the new prompt', async ($, on) => {
  engineDraws(on)
  await draw($, 'u-1', 'one')
  const ui = await $.ui.mount(BAND)
  expect(await head(ui)).toContain('1/1')
  await draw($, 'u-2', 'two')
  expect(await head(ui)).toContain('2/2')
  await ui.unmount()
})

test('band: a swap the engine refuses leaves the list as it was', async ($, on) => {
  engineDraws(on)
  on('session.load', () => ({ skip: 'no' }))
  await draw($, 'u-1', 'one')
  const ui = await $.ui.mount(BAND)
  await $.session.load({} as never)
  expect(await head(ui)).toContain('1/1')
  await ui.unmount()
})

test('band: a submission that is not the person’s own keeps the cursor', async ($, on) => {
  engineDraws(on)
  on('prompt.submit', (_, e) => ({ text: e.text }) as never)
  const held = cursorHeld(on, 0)
  await draw($, 'u-1', 'one')
  await draw($, 'u-2', 'two')
  const ui = await $.ui.mount(BAND)
  for (const kind of ['task-notification', 'peer', 'scheduled-trigger', 'plugin'])
    await $.prompt.submit({ text: 'x', origin: { kind } } as never)
  expect(held.value).toBe(0)
  await $.prompt.submit({ text: 'mine', origin: { kind: 'bridge' } } as never)
  expect(held.value).toBe(null)
  await ui.unmount()
})

test('band: back at the foot after a jump, the band returns to live', async ($, on) => {
  engineDraws(on)
  cursorHeld(on, 0)
  await draw($, 'u-1', 'one')
  await draw($, 'u-2', 'two')
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, view: { isScrolledBack: true } } })
  expect(await head(ui)).toContain('1/2')
  await ui.redraw({ ...BAND.props, view: { isScrolledBack: false } })
  expect(await head(ui)).toContain('2/2')
  expect((await ui.find({ type: 'Text', text: /⇡/ }))?.props.dimColor).toBe(true)
  await ui.unmount()
})

test('band: draws nothing of its own in an agent’s view, and an agent’s rows are not counted', async ($, on) => {
  engineDraws(on)
  await draw($, 'u-1', 'one')
  await $.session.append({
    message: { type: 'user', role: 'user', content: [{ type: 'text', text: 'to the agent' }] },
    door: 'prompt',
    origin: { kind: 'composer' },
    uuid: 'a-1',
    agentId: 'agent-1',
  })
  await draw($, 'a-1', 'to the agent')

  const agent = await $.ui.mount({ ...BAND, props: { ...BAND.props, view: { agentId: 'agent-1' } } })
  expect(await head(agent)).toBeUndefined()
  await agent.unmount()

  const main = await $.ui.mount(BAND)
  expect(await head(main)).toContain('1/1')
  await main.unmount()
})

test('band: outside the fullscreen layout it draws nothing', async ($, on) => {
  engineDraws(on)
  await draw($, 'u-1', 'one')
  const ui = await $.ui.mount({ ...BAND, viewport: { columns: 80, rows: 24, isFullscreen: false } })
  expect(await head(ui)).toBeUndefined()
  await ui.unmount()
})

test('band: a reload at the foot reads live, whatever cursor the atom kept', async ($, on) => {
  engineDraws(on)
  cursorHeld(on, 0)
  await draw($, 'u-1', 'one')
  await draw($, 'u-2', 'two')
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, view: { isScrolledBack: false } } })
  expect(await head(ui)).toContain('2/2')
  expect((await ui.find({ type: 'Text', text: /⇡/ }))?.props.dimColor).toBe(true)
  await ui.unmount()
})

test('band: rows another surface draws are not counted', async ($, on) => {
  engineDraws(on)
  await draw($, 'u-1', 'one')
  await draw($, 'u-0', 'older, drawn on a phone', 'bridge', 'mobile')
  const ui = await $.ui.mount(BAND)
  expect(await head(ui)).toContain('1/1')
  await ui.unmount()
})

test('band: a refused submission keeps the cursor', async ($, on) => {
  engineDraws(on)
  on('prompt.submit', () => ({ drop: 'refused' }) as never)
  const held = cursorHeld(on, 0)
  await draw($, 'u-1', 'one')
  await draw($, 'u-2', 'two')
  const ui = await $.ui.mount(BAND)
  await $.prompt.submit({ text: 'three', origin: { kind: 'composer' } } as never).catch(() => undefined)
  expect(held.value).toBe(0)
  await ui.unmount()
})

test('band: expanded in a short band, the list fits under its header', async ($, on) => {
  engineDraws(on)
  for (let i = 1; i <= 12; i++) await draw($, `u-${i}`, `p${i}`)
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, maxRows: 5 } } as never)
  await $.ui.press({ plugin: PLUGIN, key: 'expand' })
  expect(await ui.find({ type: 'Text', text: /prompts 9–12 of 12/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^12\. p12/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^8\. p8/ })).toBeUndefined()
  await ui.unmount()
})

test('band: a swap that fails empties the list, and the rows still drawn fill it again', async ($, on) => {
  engineDraws(on)
  on('session.load', () => {
    throw new Error('refused beneath')
  })
  const row = await keep($, 'u-1', 'one')
  const ui = await $.ui.mount(BAND)
  await $.session.load({} as never).catch(() => undefined)
  expect(await head(ui)).toContain('1/1')
  await ui.unmount()
  await row.unmount()
})

test('band: a row drawn again with other text shows the new text', async ($, on) => {
  engineDraws(on)
  await draw($, 'u-1', 'first wording')
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /first wording/ })).toBeDefined()
  await draw($, 'u-1', 'rewritten')
  expect(await ui.find({ type: 'Text', text: /rewritten/ })).toBeDefined()
  expect(await head(ui)).toContain('1/1')
  await ui.unmount()
})

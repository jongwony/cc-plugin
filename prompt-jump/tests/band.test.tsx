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
} as const

// A transcript row as the engine draws it; drawing it is how the band learns of a prompt.
const draw = async ($: T$, requestId: string, text: string, kind = 'composer') => {
  const ui = await $.ui.mount({
    plugin: 'core',
    surface: 'terminal',
    component: 'UserMessage',
    requestId,
    props: { text, origin: { kind }, isExpanded: false },
  } as never)
  await ui.unmount()
}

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

  await $.prompt.submit({ text: 'three' } as never)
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

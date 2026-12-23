import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

const PLUGIN = 'prompt-jump'

const band = (props: object = {}, viewport: object = {}) => ({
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
    view: { isScrolledBack: false },
    ...props,
  },
  viewport: { columns: 80, rows: 24, isFullscreen: true, ...viewport },
}) as never

const id = (n: number) => `${String(n).padStart(8, '0')}-2a38-4f21-b01d-87a0b4a134bf`
const said = (n: number, text: string) => ({ uuid: id(n), role: 'user', text, toolUses: [] })

// The engine beneath: a session holding `rows`, its reads counted.
const engine = (on: On, rows: object[] = []) => {
  const seen = { reads: 0, answer: rows as unknown }
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  on('session.start', ((_: unknown, e: { cwd: string }) => ({ cwd: e.cwd })) as never)
  on('session.messages', (() => {
    seen.reads += 1
    return { value: seen.answer }
  }) as never)
  return seen
}

const start = ($: Engine) => $.session.start({ source: 'resume', cwd: '/work' } as never)

const append = ($: Engine, n: number, text: string, extra: object = {}) =>
  $.session.append({
    message: { type: 'user', role: 'user', content: [{ type: 'text', text }] },
    door: 'prompt',
    origin: { kind: 'composer' },
    uuid: id(n),
    ...extra,
  } as never)

const head = async (ui: { find: (q: { type: string; text: RegExp }) => Promise<{ text: string } | undefined> }) =>
  (await ui.find({ type: 'Text', text: /⇡/ }))?.text

test('band: a resumed session’s prompts are there before any row is drawn', async ($, on) => {
  engine(on, [said(1, 'one'), said(2, '<task-notification>done'), said(3, 'two')])
  await start($)
  const ui = await $.ui.mount(band())
  expect(await head(ui)).toContain('2/2')
  expect(await ui.find({ type: 'Text', text: 'two' })).toBeDefined()
  await ui.unmount()
})

test('band: appended rows count when the person sent them, in the main conversation', async ($, on) => {
  engine(on)
  await start($)
  const ui = await $.ui.mount(band())
  expect(await head(ui)).toBeUndefined()
  await append($, 1, 'typed')
  await append($, 2, 'told to an agent', { agentId: 'a-1' })
  await append($, 3, 'queued text', { door: 'queue', origin: { kind: 'engine' } })
  await append($, 4, 'done', { origin: { kind: 'task-notification' } })
  await append($, 5, 'from a phone', { door: 'delivery', origin: { kind: 'bridge' } })
  expect(await head(ui)).toContain('2/2')
  expect(await ui.find({ type: 'Text', text: 'from a phone' })).toBeDefined()
  await ui.unmount()
})

// The kit lets no test answer `session.load` with the `{ id }` of a swap that stood.
test('band: a skipped swap leaves the conversation as it was read', async ($, on) => {
  const seen = engine(on, [said(1, 'one')])
  on('session.load', () => ({ skip: 'no' }))
  await start($)
  await $.session.load({} as never)
  expect(seen.reads).toBe(1)
})

test('band: a stopped turn reads the conversation again, an answered one does not', async ($, on) => {
  const seen = engine(on, [said(1, 'one'), said(2, 'taken back')])
  on('turn.complete', ((_: unknown, e: { text: string }) => ({ text: e.text })) as never)
  await start($)
  const ui = await $.ui.mount(band())
  await $.turn.complete({ turnId: 't', text: '', answer: '', reason: 'answer' } as never)
  expect(seen.reads).toBe(1)
  seen.answer = [said(1, 'one')]
  await $.turn.complete({ turnId: 't', text: '', answer: '', reason: 'aborted' } as never)
  expect(await head(ui)).toContain('1/1')
  await ui.unmount()
})

test('band: a swap that rejects reads the conversation again and still rejects', async ($, on) => {
  const seen = engine(on, [said(1, 'one')])
  on('session.load', () => {
    throw new Error('refused beneath')
  })
  await start($)
  let failed = false
  await $.session.load({} as never).catch(() => { failed = true })
  expect(failed).toBe(true)
  expect(seen.reads).toBe(2)
})

test('band: a conversation that cannot be read leaves none of the last one’s prompts', async ($, on) => {
  const seen = engine(on, [said(1, 'one')])
  on('session.load', () => {
    throw new Error('refused beneath')
  })
  await start($)
  const ui = await $.ui.mount(band())
  expect(await head(ui)).toContain('1/1')
  seen.answer = { deny: 'gone' }
  await $.session.load({} as never).catch(() => undefined)
  expect(await head(ui)).toBeUndefined()
  await ui.unmount()
})

test('band: nothing of its own outside fullscreen, in an agent’s view, under a survey, or off the terminal', async ($, on) => {
  engine(on, [said(1, 'one')])
  await start($)
  for (const at of [band({}, { isFullscreen: false }), band({ view: { agentId: 'a-1' } }), band({ hasSurvey: true }), { ...(band() as object), surface: 'desktop' } as never]) {
    const ui = await $.ui.mount(at)
    expect(await head(ui)).toBeUndefined()
    await ui.unmount()
  }
})

test('band: expanded, it lists what fits under its header and collapses again', async ($, on) => {
  engine(on, Array.from({ length: 12 }, (_, i) => said(i + 1, `p${i + 1}`)))
  await start($)
  const ui = await $.ui.mount(band({ maxRows: 5 }))
  await $.ui.press({ plugin: PLUGIN, key: 'expand' } as never)
  expect(await ui.find({ type: 'Text', text: /prompts 9–12 of 12/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^12\. p12/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^8\. p8/ })).toBeUndefined()
  await $.ui.press({ plugin: PLUGIN, key: 'collapse' } as never)
  expect(await head(ui)).toContain('12/12')
  await ui.unmount()
})

// The kit raises no `ui.key` and answers no scroll to a transcript row, so a jump that lands is
// beyond it; here every scroll is refused.
test('band: a refused scroll says why and leaves the band where the view is', async ($, on) => {
  engine(on, [said(1, 'one'), said(2, 'two')])
  const toasts: string[] = []
  on('ui.toast', ((_: unknown, e: { text: string }) => {
    toasts.push(e.text)
    return { value: undefined }
  }) as never)
  await start($)
  const ui = await $.ui.mount(band())
  await $.ui.press({ plugin: PLUGIN, key: 'expand' } as never)
  await $.ui.press({ plugin: PLUGIN, key: `p:${id(1)}` } as never)
  expect(toasts.length).toBe(1)
  expect(toasts[0]).toContain('prompt-jump: ')
  await $.ui.press({ plugin: PLUGIN, key: 'collapse' } as never)
  expect(await head(ui)).toContain('2/2')
  await ui.unmount()
})

test('band: scrolled by hand, it follows the row at the top of the screen', async ($, on) => {
  const clock = mock.clock(on)
  engine(on, [said(1, 'one'), said(2, 'two'), said(3, 'three')])
  await start($)
  const ui = await $.ui.mount(band({ view: { isScrolledBack: true } }))
  const row = await $.ui.mount({
    plugin: 'core',
    surface: 'terminal',
    component: 'UserMessage',
    requestId: id(2),
    props: { text: 'two', origin: { kind: 'composer' }, isExpanded: false, onScreen: { first: 1, last: 3, of: 4 } },
  } as never)
  await clock.advance(200)
  expect(await head(ui)).toContain('2/3')
  await row.unmount()
  await ui.unmount()
})

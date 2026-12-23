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

// The engine beneath: a session holding `rows` and its reads counted, a surface that opens and
// closes panes, and what differs of its answers.
type Answers = { focus?: object; open?: () => object; register?: () => object }
const engine = (on: On, rows: object[] = [], answers: Answers = {}) => {
  const seen = { opened: 0, closed: 0, reads: 0, answer: rows as unknown }
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  on('ui.open', (() => {
    seen.opened += 1
    return answers.open?.() ?? { value: { isPlaced: true } }
  }) as never)
  on('ui.close', ((_: unknown, e: { id: string }) => {
    seen.closed += 1
    return { value: undefined, id: e.id }
  }) as never)
  on('ui.focus', { plugin: '*' }, (() => answers.focus ?? { value: {} }) as never)
  on('command.register', (() => answers.register?.() ?? { value: { command: 'prompts' } }) as never)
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

const window = (props: object = {}, viewport: object = {}) => ({
  plugin: PLUGIN,
  surface: 'terminal',
  component: 'Pane',
  requestId: PLUGIN,
  props: { title: 'Prompts', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {}, ...props },
  viewport: { columns: 150, rows: 24, isFullscreen: true, ...viewport },
}) as never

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

// The kit raises no `ui.key` and answers no scroll to a transcript row, so a jump that lands is
// beyond it; here every scroll is refused.
test('band: a refused scroll says why and leaves the band where the view is', async ($, on) => {
  on('clock.sleep', (() => ({ value: undefined })) as never)
  engine(on, [said(1, 'one'), said(2, 'two')])
  const toasts: string[] = []
  on('ui.toast', ((_: unknown, e: { text: string }) => {
    toasts.push(e.text)
    return { value: undefined }
  }) as never)
  await start($)
  const ui = await $.ui.mount(band())
  await ui.press({ key: 'window' })
  const pane = await $.ui.mount(window())
  await pane.press({ key: `p:${id(1)}` })
  expect(toasts.length).toBe(1)
  expect(toasts[0]).toContain('prompt-jump: ')
  expect(await head(ui)).toContain('2/2')
  await pane.unmount()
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

type Drawn = {
  find: (q: { type?: string; key?: string; text?: RegExp | string }) => Promise<{ text: string } | undefined>
  findAll: (q: { type?: string; text?: RegExp }) => Promise<{ text: string }[]>
}
const listed = async (ui: Drawn) => (await ui.findAll({ type: 'Button' })).map(b => b.text).filter(t => !/^ [↑↓] $/.test(t))
const place = async (ui: Drawn) => (await ui.find({ type: 'Text', text: /\d+\/\d+$/ }))?.text

test('window: the band’s toggle opens it with every prompt and the newest chosen, and closes it', async ($, on) => {
  const seen = engine(on, [said(1, 'one'), said(2, 'two'), { uuid: id(3), role: 'assistant', text: 'the answer', toolUses: [] }])
  await start($)
  const ui = await $.ui.mount(band())
  await ui.press({ key: 'window' })
  expect(seen.opened).toBe(1)
  const pane = await $.ui.mount(window())
  expect(await listed(pane as never)).toHaveLength(2)
  expect(await place(pane as never)).toBe('2/2')
  expect(await pane.find({ type: 'Text', text: 'the answer' })).toBeDefined()
  expect((await ui.find({ key: 'window' }))?.text).toBe('jump ⌥j ▾')
  await ui.press({ key: 'window' })
  expect(seen.closed).toBe(1)
  expect((await ui.find({ key: 'window' }))?.text).toBe('jump ⌥j ▸')
  await pane.unmount()
  await ui.unmount()
})

test('window: the filter narrows the list, and a word nothing holds leaves a line saying so', async ($, on) => {
  engine(on, [said(1, 'add json'), said(2, 'colors\nin the JSON'), said(3, 'last')])
  await start($)
  const ui = await $.ui.mount(band())
  await ui.press({ key: 'window' })
  const pane = await $.ui.mount(window())
  await pane.input({ key: 'filter:0', text: 'json', kind: 'change' })
  expect(await place(pane as never)).toBe('2/3')
  expect(await pane.find({ type: 'Text', text: 'in the JSON' })).toBeDefined()
  expect(await pane.find({ type: 'Button', text: /last/ })).toBeUndefined()
  await pane.input({ key: 'filter:0', text: 'nothing', kind: 'change' })
  expect(await pane.find({ type: 'Text', text: /No prompt matches/ })).toBeDefined()
  await pane.unmount()
  await ui.unmount()
})

test('window: ↑ and ↓ move the choice and stop at the ends', async ($, on) => {
  engine(on, [said(1, 'one'), said(2, 'two'), said(3, 'three')])
  await start($)
  const ui = await $.ui.mount(band())
  await ui.press({ key: 'window' })
  const pane = await $.ui.mount(window())
  const seen: (string | undefined)[] = []
  for (const key of ['up', 'up', 'up', 'down']) {
    await pane.press({ key })
    seen.push(await place(pane as never))
  }
  expect(seen).toEqual(['2/3', '1/3', '1/3', '2/3'])
  expect(await head(ui)).toContain('3/3')
  await pane.unmount()
  await ui.unmount()
})

test('window: beside an agent’s transcript it says whose prompts it lists', async ($, on) => {
  engine(on, [said(1, 'one')])
  await start($)
  const pane = await $.ui.mount(window({ view: { agentId: 'a-1' } }))
  expect(await pane.find({ type: 'Text', text: /main conversation/ })).toBeDefined()
  expect(await listed(pane as never)).toHaveLength(1)
  await pane.unmount()
})

test('window: a long prompt’s row shows the word that matched', async ($, on) => {
  const line = '우리 배포 파이프라인에서 스테이징이 계속 실패하는데 원인을 찾아 주세요 지난주부터 그렇고 어제는 두 번이나 terraform 상태가 어긋났습니다'
  engine(on, [said(1, line), said(2, 'terraform plan')])
  await start($)
  const ui = await $.ui.mount(band())
  await ui.press({ key: 'window' })
  const pane = await $.ui.mount(window())
  expect((await listed(pane as never))[0]).toContain('우리 배포')
  await pane.input({ key: 'filter:0', text: 'terraform', kind: 'change' })
  expect((await listed(pane as never))[0]).toContain('terraform')
  await pane.press({ key: 'up' })
  expect(await pane.find({ type: 'Text', text: /terraform 상태/ })).toBeDefined()
  await pane.unmount()
  await ui.unmount()
})

test('band: once the window has been opened, a load of the plugin has the file’s rows again and opens nothing', async ($, on) => {
  on('state.get', ((_: unknown, e: { key: string }) => ({ value: { value: e.key === 'isFileWanted' ? true : null, version: 1 } })) as never)
  const seen = engine(on, [said(2, 'listed')])
  const row = (n: number, text: string) => JSON.stringify({ parentUuid: n === 1 ? null : id(n - 1), type: 'user', message: { content: text }, origin: { kind: 'human' }, uuid: id(n) })
  on('session.info', (() => ({ value: { transcriptPath: '/t.jsonl' } })) as never)
  on('fs.stat', (() => ({ value: { size: 1000 } })) as never)
  on('fs.read', (() => ({ value: `${row(1, 'earlier')}\n${row(2, 'listed')}\n` })) as never)
  await start($)
  const ui = await $.ui.mount(band())
  expect(await head(ui)).toContain('2/2')
  expect(seen.opened).toBe(0)
  await ui.unmount()
})

// The kit answers no swap that stood; the state is what tells the two apart.
test('window: after a swap the pane goes where its state is gone, and stays where it stands', async ($, on) => {
  const seen = engine(on, [said(1, 'one')])
  on('session.load', () => ({ skip: 'no' }))
  await start($)
  const ui = await $.ui.mount(band())
  await ui.press({ key: 'window' })
  await $.session.load({} as never)
  expect(seen.closed).toBe(0)
  expect((await ui.find({ key: 'window' }))?.text).toBe('jump ⌥j ▾')
  await ui.press({ key: 'window' })
  await $.session.load({} as never)
  expect([seen.opened, seen.closed]).toEqual([1, 2])
  await ui.unmount()
})

// Every scroll is refused here, so a jump waits for pages: what happens at the first wait.
const waiting = (on: On, then: () => Promise<unknown>) => {
  let isFirst = true
  on('ui.toast', (() => ({ value: undefined })) as never)
  on('clock.sleep', (async () => {
    if (isFirst) {
      isFirst = false
      await then()
    }
    return { value: undefined }
  }) as never)
}

test('window: Enter asks for the nearest match and keeps the filter in the field', async ($, on) => {
  engine(on, [said(1, 'json one'), said(2, 'json two'), said(3, 'last')])
  let asked: string | undefined
  waiting(on, async () => {
    const probe = await $.ui.mount({ ...(band() as object), requestId: 'probe' } as never)
    asked = await head(probe)
    await probe.unmount()
  })
  await start($)
  const ui = await $.ui.mount(band())
  await ui.press({ key: 'window' })
  const pane = await $.ui.mount(window())
  await pane.input({ key: 'filter:0', text: 'json', kind: 'change' })
  expect(await head(ui)).toContain('3/3')
  await pane.input({ key: 'filter:0', text: 'json' })
  expect(asked).toContain('2/3')
  expect(await pane.find({ key: 'filter:1' })).toBeDefined()
  expect(await place(pane as never)).toBe('2/3')
  await pane.unmount()
  await ui.unmount()
})

test('window: typing on keeps the choice the person moved while it matches, and Enter asks for it', async ($, on) => {
  engine(on, [said(1, 'json one'), said(2, 'json two'), said(3, 'jsonl three')])
  let asked: string | undefined
  waiting(on, async () => {
    const probe = await $.ui.mount({ ...(band() as object), requestId: 'probe' } as never)
    asked = await head(probe)
    await probe.unmount()
  })
  await start($)
  const ui = await $.ui.mount(band())
  await ui.press({ key: 'window' })
  const pane = await $.ui.mount(window())
  await pane.input({ key: 'filter:0', text: 'jso', kind: 'change' })
  await pane.press({ key: 'up' })
  await pane.press({ key: 'up' })
  await pane.input({ key: 'filter:0', text: 'json', kind: 'change' })
  expect(await place(pane as never)).toBe('1/3')
  await pane.input({ key: 'filter:0', text: 'jsonl', kind: 'change' })
  expect(await place(pane as never)).toBe('3/3')
  await pane.input({ key: 'filter:0', text: 'json', kind: 'change' })
  await pane.input({ key: 'filter:0', text: 'json' })
  expect(asked).toContain('1/3')
  await pane.unmount()
  await ui.unmount()
})

test('window: a jump that is refused leaves the choice on its prompt, or where the person moved it meanwhile', async ($, on) => {
  engine(on, [said(1, 'one'), said(2, 'two'), said(3, 'three'), said(4, 'four')])
  let then: () => Promise<unknown> = async () => undefined
  waiting(on, () => then())
  await start($)
  const ui = await $.ui.mount(band())
  await ui.press({ key: 'window' })
  const pane = await $.ui.mount(window())
  then = () => pane.press({ key: 'up' })
  await pane.press({ key: `p:${id(3)}` })
  expect(await place(pane as never)).toBe('2/4')
  await pane.press({ key: `p:${id(1)}` })
  expect(await place(pane as never)).toBe('1/4')
  await pane.unmount()
  await ui.unmount()
})

test('window: a press in it with the cursor in the prompt jumps, moves the choice and opens nothing', async ($, on) => {
  const seen = engine(on, [said(1, 'one'), said(2, 'two')], { focus: { deny: 'the prompt has the keys' } })
  waiting(on, async () => undefined)
  await start($)
  const ui = await $.ui.mount(band())
  await ui.press({ key: 'window' })
  const pane = await $.ui.mount(window())
  await pane.press({ key: `p:${id(1)}` })
  expect(await place(pane as never)).toBe('1/2')
  await pane.press({ key: 'down' })
  expect(await place(pane as never)).toBe('2/2')
  expect(seen.opened).toBe(1)
  await pane.unmount()
  await ui.unmount()
})

test('window: closed while a jump from it still runs, it stays closed', async ($, on) => {
  const seen = engine(on, [said(1, 'one'), said(2, 'two')], { focus: { deny: 'no such site' } })
  let close: (() => Promise<unknown>) | undefined
  on('clock.sleep', (async () => {
    await close?.()
    close = undefined
    return { value: undefined }
  }) as never)
  await start($)
  const ui = await $.ui.mount(band())
  await ui.press({ key: 'window' })
  const pane = await $.ui.mount(window())
  close = () => ui.press({ key: 'window' })
  await pane.press({ key: `p:${id(1)}` })
  expect([seen.opened, seen.closed]).toEqual([1, 1])
  await pane.unmount()
  await ui.unmount()
})

for (const [how, refuse, words] of [
  ['rejects', () => { throw new Error('refused') }, 'could not open'],
  ['answers why', () => ({ value: { isPlaced: false, reason: 'not now' } }), 'not now'],
] as const)
  test(`window: where its opening ${how}, the band says so and stays closed`, async ($, on) => {
    engine(on, [said(1, 'one')], { open: refuse })
    const toasts: string[] = []
    on('ui.toast', ((_: unknown, e: { text: string }) => {
      toasts.push(e.text)
      return { value: undefined }
    }) as never)
    await start($)
    const ui = await $.ui.mount(band())
    await ui.press({ key: 'window' })
    expect((await ui.find({ key: 'window' }))?.text).toBe('jump ⌥j ▸')
    expect(toasts).toHaveLength(1)
    expect(toasts[0]).toContain(words)
    await ui.unmount()
  })

test('window: too narrow or too low, it leaves its ticks out', async ($, on) => {
  engine(on, [said(1, 'one'), said(2, 'two')])
  await start($)
  for (const [props, ticks] of [[{}, 1], [{ bodyColumns: 30 }, 0], [{ scroll: { offset: 0, bodyRows: 5 } }, 0]] as const) {
    const pane = await $.ui.mount(window(props))
    expect(await pane.findAll({ type: 'Text', text: /^━━━$/ })).toHaveLength(ticks)
    await pane.unmount()
  }
})

test('window: its first opening adds what the transcript file holds, read piece by piece, a line longer than a piece included', async ($, on) => {
  engine(on, [said(9, 'listed')])
  const row = (n: number, text: string) =>
    JSON.stringify({ parentUuid: n === 1 ? null : id(n - 1), type: 'user', message: { content: text }, origin: { kind: 'human' }, uuid: id(n), timestamp: '2026-01-02T03:04:05.000Z' })
  const file = new TextEncoder().encode([1, 2, 3, 4, 5, 6, 7, 8].map(n => row(n, `기온 ${n} ${'가'.repeat(n === 5 ? 3_000_000 : 400_000)}`)).concat(row(9, 'listed'), '').join('\n'))
  let reads = 0
  on('session.info', (() => ({ value: { transcriptPath: '/t.jsonl' } })) as never)
  on('fs.stat', (() => ({ value: { size: file.length } })) as never)
  on('fs.read', ((_: unknown, e: { offset: number; length: number }) => {
    reads += 1
    return { value: new TextDecoder().decode(file.subarray(e.offset, e.offset + e.length)) }
  }) as never)
  await start($)
  const ui = await $.ui.mount(band())
  expect(await head(ui)).toContain('1/1')
  await ui.press({ key: 'window' })
  expect(await head(ui)).toContain('9/9')
  const once = reads
  expect(once > 1).toBe(true)
  await ui.press({ key: 'window' })
  await ui.press({ key: 'window' })
  expect(reads).toBe(once)
  await ui.unmount()
})

test('window: a file that ends inside a character is read to its end, for the rows before', async ($, on) => {
  engine(on, [said(2, 'listed')])
  const row = (n: number, text: string) => `{"parentUuid":${n === 1 ? null : `"${id(n - 1)}"`},"type":"user","origin":{"kind":"human"},"uuid":"${id(n)}","message":{"content":"${text}"}}\n`
  const file = new TextEncoder().encode(`${row(1, '기온')}${row(2, 'listed')}{"parentUuid":"글`).slice(0, -1)
  let reads = 0
  on('session.info', (() => ({ value: { transcriptPath: '/t.jsonl' } })) as never)
  on('fs.stat', (() => ({ value: { size: file.length } })) as never)
  on('fs.read', ((_: unknown, e: { offset: number; length: number }) => {
    if (++reads > 1) throw new Error('read past the end')
    return { value: new TextDecoder().decode(file.subarray(e.offset, e.offset + e.length)) }
  }) as never)
  await start($)
  const ui = await $.ui.mount(band())
  await ui.press({ key: 'window' })
  expect(await head(ui)).toContain('2/2')
  await ui.unmount()
})

test('/prompts: opens the window in fullscreen and says what it needs elsewhere', async ($, on) => {
  const seen = engine(on, [said(1, 'one')])
  await start($)
  const run = (isFullscreen: boolean) =>
    $.command.run({ command: 'prompts', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen, columns: 150 } } as never)
  expect((await run(false) as { text?: string }).text).toContain('fullscreen')
  expect(seen.opened).toBe(0)
  await run(true)
  expect(seen.opened).toBe(1)
})

test('/prompts: held by another plugin, it is left to that one', async ($, on) => {
  const seen = engine(on, [said(1, 'one')], { register: () => { throw new Error('/prompts is taken') } })
  on('command.run', (() => ({ text: 'the other’s' })) as never)
  await start($)
  const r = await $.command.run({ command: 'prompts', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 150 } } as never)
  expect((r as { text?: string }).text).toBe('the other’s')
  expect(seen.opened).toBe(0)
})

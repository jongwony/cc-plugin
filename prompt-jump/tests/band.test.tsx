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

// The surface beneath: what was opened and closed, whether an open or a close is refused, and
// whether the pane is there, which the surface can end by itself.
const windows = (on: On, focus: object = { value: {} }, isKept = false) => {
  const seen = { opened: 0, closed: 0, isUp: false, isRefusing: false, unplaced: undefined as object | undefined, isWaiting: false }
  on('ui.open', (() => {
    if (seen.isRefusing) throw new Error('another plugin holds it')
    seen.opened += 1
    seen.isUp = seen.unplaced === undefined || seen.isWaiting
    return { value: seen.unplaced ?? { isPlaced: true } }
  }) as never)
  on('ui.close', ((_: unknown, e: { id: string }) => {
    seen.closed += 1
    seen.isUp = isKept
    return { value: undefined, id: e.id }
  }) as never)
  on('ui.panes', (() => ({ value: seen.isUp ? [{ id: PLUGIN }] : [] })) as never)
  on('ui.focus', { plugin: '*' }, (() => focus) as never)
  return seen
}

// The engine beneath: a session holding `rows`, its reads counted, and that surface.
const engine = (on: On, rows: object[] = [], focus?: object, isKept = false, isHeld = false) => {
  const seen = Object.assign(windows(on, focus, isKept), { reads: 0, answer: rows as unknown })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  on('command.register', (() => {
    if (isHeld) throw new Error('/prompts is taken')
    return { value: { command: 'prompts' } }
  }) as never)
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

test('window: a jump that does not land leaves the choice where the person moved it, before it or meanwhile', async ($, on) => {
  engine(on, [said(1, 'one'), said(2, 'two'), said(3, 'three'), said(4, 'four')])
  let then: () => Promise<unknown> = async () => undefined
  waiting(on, () => then())
  await start($)
  const ui = await $.ui.mount(band())
  await ui.press({ key: 'window' })
  const pane = await $.ui.mount(window())
  await pane.press({ key: 'up' })
  then = () => pane.press({ key: 'up' })
  await pane.input({ key: 'filter:0', text: '' })
  expect(await place(pane as never)).toBe('2/4')
  await pane.input({ key: 'filter:1', text: '' })
  expect(await place(pane as never)).toBe('2/4')
  await pane.unmount()
  await ui.unmount()
})

test('window: closed while a jump from it still runs, it stays closed', async ($, on) => {
  const seen = engine(on, [said(1, 'one'), said(2, 'two')], { deny: 'no such site' })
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

test('window: a close that is refused leaves it as it was', async ($, on) => {
  engine(on, [said(1, 'json one'), said(2, 'two')], undefined, true)
  await start($)
  const ui = await $.ui.mount(band())
  await ui.press({ key: 'window' })
  const pane = await $.ui.mount(window())
  await pane.input({ key: 'filter:0', text: 'json', kind: 'change' })
  await ui.press({ key: 'window' })
  expect((await ui.find({ key: 'window' }))?.text).toBe('jump ⌥j ▾')
  expect(await listed(pane as never)).toHaveLength(1)
  await pane.unmount()
  await ui.unmount()
})

test('window: one that cannot open is not taken for open, and one taken away opens at the next press', async ($, on) => {
  const seen = engine(on, [said(1, 'json one'), said(2, 'two')])
  const toasts: string[] = []
  on('ui.toast', ((_: unknown, e: { text: string }) => {
    toasts.push(e.text)
    return { value: undefined }
  }) as never)
  await start($)
  const ui = await $.ui.mount(band())
  seen.isRefusing = true
  await ui.press({ key: 'window' })
  expect((await ui.find({ key: 'window' }))?.text).toBe('jump ⌥j ▸')
  expect(toasts).toHaveLength(1)
  seen.isRefusing = false
  await ui.press({ key: 'window' })
  const pane = await $.ui.mount(window())
  await pane.input({ key: 'filter:0', text: 'json', kind: 'change' })
  seen.isUp = false
  await ui.press({ key: 'window' })
  expect(seen).toMatchObject({ opened: 2, closed: 0 })
  expect(await listed(pane as never)).toHaveLength(2)
  await pane.unmount()
  await ui.unmount()
})

test('window: an open answered with a reason and no pane says so and reads no file', async ($, on) => {
  const seen = engine(on, [said(1, 'one')])
  const toasts: string[] = []
  let infos = 0
  on('ui.toast', ((_: unknown, e: { text: string }) => {
    toasts.push(e.text)
    return { value: undefined }
  }) as never)
  on('session.info', (() => {
    infos += 1
    return { value: { transcriptPath: '/none' } }
  }) as never)
  await start($)
  const ui = await $.ui.mount(band())
  seen.unplaced = { isPlaced: false, reason: 'not now' }
  await ui.press({ key: 'window' })
  expect((await ui.find({ key: 'window' }))?.text).toBe('jump ⌥j ▸')
  expect([toasts.length, toasts[0]?.includes('not now'), infos]).toEqual([1, true, 0])
  // One that waits for a wider terminal is listed, and open.
  seen.isWaiting = true
  await ui.press({ key: 'window' })
  expect((await ui.find({ key: 'window' }))?.text).toBe('jump ⌥j ▾')
  expect([toasts.length, infos]).toEqual([1, 1])
  await ui.unmount()
})

// Opens, closes, a reading and a jump's end side by side, each call to the engine held until a
// schedule lets it go: whatever the order, the band and the filter agree with the pane.
type Act = 'toggle' | 'refresh' | 'jump' | 'vanish'
for (const acts of [['toggle', 'refresh'], ['toggle', 'jump'], ['toggle', 'toggle'], ['toggle', 'vanish', 'refresh'], ['refresh', 'toggle', 'jump']] as Act[][])
  test(`window: ${acts.join(', ')} at once, in any order, leave it open exactly where the pane is`, async ($, on) => {
    let held: (() => void)[] | undefined
    for (const event of ['ui.open', 'ui.close', 'ui.panes', 'ui.focus', 'state.get', 'state.set'] as const)
      on(event, (event === 'ui.focus' ? { plugin: '*' } : {}) as never, (async (_: unknown, e: unknown, next: (e: unknown) => unknown) => {
        if (held) await new Promise<void>(go => held!.push(go))
        return next(e)
      }) as never)
    const seen = engine(on, [said(1, 'json one'), said(2, 'two')], { deny: 'no keys' })
    on('turn.complete', ((_: unknown, e: { text: string }) => ({ text: e.text })) as never)
    on('clock.sleep', (() => ({ value: undefined })) as never)
    on('ui.toast', (() => ({ value: undefined })) as never)
    await start($)
    const ui = await $.ui.mount(band())
    const pane = await $.ui.mount(window())
    const run: Record<Act, () => Promise<unknown>> = {
      toggle: () => ui.press({ key: 'window' }),
      refresh: () => $.turn.complete({ turnId: 't', text: '', answer: '', reason: 'aborted' } as never),
      jump: () => pane.press({ key: `p:${id(1)}` }),
      vanish: async () => { seen.isUp = false },
    }
    const wrong: string[] = []
    for (let seed = 1; seed <= 16; seed += 1) {
      if (seen.isUp !== (seed % 2 === 0)) await run.toggle()
      held = []
      let isDone = false
      const all = Promise.all(acts.map(act => run[act]())).then(() => { isDone = true })
      for (let random = seed; !isDone; ) {
        await new Promise<void>(go => setTimeout(go, 0))
        random = (random * 1103515245 + 12345) % 2147483648
        held.splice((random >> 8) % Math.max(1, held.length), 1)[0]?.()
      }
      await all
      held = undefined
      const label = (await ui.find({ key: 'window' }))?.text
      if (label !== `jump ⌥j ${seen.isUp ? '▾' : '▸'}`) wrong.push(`${seed}: ${label} where the pane is ${seen.isUp ? 'up' : 'gone'}`)
    }
    expect(wrong).toEqual([])
    await pane.unmount()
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
  for (let i = 0; i < 50 && !(await head(ui))?.includes('9/9'); i += 1) await Promise.resolve()
  expect(await head(ui)).toContain('9/9')
  const once = reads
  expect(once > 1).toBe(true)
  await ui.press({ key: 'window' })
  await ui.press({ key: 'window' })
  expect(reads).toBe(once)
  await ui.unmount()
})

test('window: a character that a piece of the file would cut is read whole', async ($, on) => {
  const utf8 = new TextEncoder()
  let file: Uint8Array = new Uint8Array()
  const seen = engine(on)
  on('session.info', (() => ({ value: { transcriptPath: '/t.jsonl' } })) as never)
  on('fs.stat', (() => ({ value: { size: file.length } })) as never)
  on('fs.read', ((_: unknown, e: { offset: number; length: number }) => ({ value: new TextDecoder().decode(file.subarray(e.offset, e.offset + e.length)) })) as never)
  let n = 0
  for (const [text, bytes] of [['한글', 6], ['x\ufffd글', 7], ['🌧글', 4]] as const) {
    for (let cut = 0; cut <= bytes; cut += 1) {
      // A conversation of its own: the piece ends `cut` bytes into the text.
      const [prompt, listing] = [id(++n), id(++n)]
      const open = `{"parentUuid":null,"type":"user","origin":{"kind":"human"},"uuid":"${prompt}","message":{"content":"`
      file = utf8.encode(`${open}${'x'.repeat(4 * 1024 * 1024 - open.length - cut)}${text}"}}\n{"parentUuid":"${prompt}","uuid":"${listing}"}\n`)
      seen.answer = [{ uuid: listing, role: 'user', text: 'listed' }]
      await start($)
      const ui = await $.ui.mount(band())
      await ui.press({ key: 'window' })
      for (let i = 0; i < 50 && !(await head(ui))?.includes('2/2'); i += 1) await Promise.resolve()
      const pane = await $.ui.mount(window())
      await pane.input({ key: 'filter:0', text, kind: 'change' })
      expect([text, cut, await place(pane as never)]).toEqual([text, cut, '1/2'])
      await pane.unmount()
      await ui.press({ key: 'window' })
      await ui.unmount()
    }
  }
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
  const seen = engine(on, [said(1, 'one')], undefined, false, true)
  on('command.run', (() => ({ text: 'the other’s' })) as never)
  await start($)
  const r = await $.command.run({ command: 'prompts', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 150 } } as never)
  expect((r as { text?: string }).text).toBe('the other’s')
  expect(seen.opened).toBe(0)
})

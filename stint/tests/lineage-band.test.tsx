import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const HOME = '/home/t'
const SELF = '11111111-1111-4111-8111-111111111111'
const PARENT = '22222222-2222-4222-8222-222222222222'
const CHILD_A = '33333333-3333-4333-8333-333333333333'
const CHILD_B = '44444444-4444-4444-8444-444444444444'
const LINEAGE = `${HOME}/.claude/stint/lineage`
const SESSIONS = `${HOME}/.claude/sessions`

const edge = (parent: string, child: string, name: string) => ({
  [`${LINEAGE}/${parent}__${child}.json`]: JSON.stringify({ parent, child, name, recordedAt: '2026-12-01T00:00:00Z' }),
})

const registry = (pid: number, sessionId: string, status: string, name: string) => ({
  [`${SESSIONS}/${pid}.json`]: JSON.stringify({ pid, sessionId, status, name }),
})

/** Answers `$.fs`, `$.env` and `$.session.id` from an in-memory tree the test can change. */
function world(on: On, files: Record<string, string>) {
  mock.env(on, { HOME })
  on('session.id', () => ({ value: SELF }))
  on('fs.list', (_, e) => {
    const prefix = `${e.path}/`
    const names = Object.keys(files)
      .filter(p => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
      .map(p => ({ name: p.slice(prefix.length), kind: 'file' as const, size: files[p]!.length, mtimeMs: 0, isLink: false }))
    return { value: names }
  })
  on('fs.read', (_, e) => (e.path in files ? { value: files[e.path]! } : { deny: 'ENOENT' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  return files
}

const BAND = (surface: 'terminal' | 'desktop') =>
  ({
    plugin: 'stint',
    component: 'AbovePrompt',
    surface,
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking: false,
      maxRows: 12,
      bodyColumns: 100,
      scroll: { offset: 0, bodyRows: 11 },
      view: {},
    },
  }) as const

test('collapsed by default: one line with the parent and the children count', async ($, on) => {
  mock.clock(on)
  world(on, {
    ...edge(PARENT, SELF, 'stint::self'),
    ...edge(SELF, CHILD_A, 'stint::docs-sweep'),
    ...edge(SELF, CHILD_B, 'stint::brief-watch'),
    ...registry(10, PARENT, 'busy', 'roo-412-review-loop'),
    ...registry(11, CHILD_A, 'idle', 'stint::docs-sweep'),
    '/home/t/.claude/sessions/11.key': 'not json',
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount(BAND(surface))
    const line = await ui.find({ type: 'Text', text: /stint ▸/ })
    expect(line?.text).toContain('↑ parent roo-412-review-loop · ↓ children 2 (실행 1)')
    expect(await ui.find({ type: 'Text', text: /docs-sweep/ })).toBe(undefined)
    await ui.unmount()
  }
})

test('expanded: parent, this session and each child with its status', async ($, on) => {
  mock.clock(on)
  world(on, {
    ...edge(PARENT, SELF, 'stint::self'),
    ...edge(SELF, CHILD_A, 'stint::docs-sweep'),
    ...edge(SELF, CHILD_B, 'stint::brief-watch'),
    ...registry(10, PARENT, 'busy', 'roo-412-review-loop'),
    ...registry(11, CHILD_A, 'idle', 'stint::docs-sweep'),
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(BAND('terminal'))
  await ui.press({ key: 'toggle' })
  expect((await ui.find({ type: 'Text', text: /↑/ }))?.text).toContain('● roo-412-review-loop  busy')
  expect((await ui.find({ type: 'Text', text: /이 세션/ }))?.text).toContain('◆ 이 세션')
  expect((await ui.find({ type: 'Text', text: /docs-sweep/ }))?.text).toContain('├ ◐ stint::docs-sweep  idle')
  expect((await ui.find({ type: 'Text', text: /brief-watch/ }))?.text).toContain('└ ○ stint::brief-watch  stopped')
  await ui.press({ key: 'toggle' })
  expect(await ui.find({ type: 'Text', text: /brief-watch/ })).toBe(undefined)
  await ui.unmount()
})

test('a session with no records still shows the band', async ($, on) => {
  mock.clock(on)
  world(on, { ...edge(PARENT, CHILD_A, 'someone else') })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(BAND('terminal'))
  expect((await ui.find({ type: 'Text', text: /stint ▸/ }))?.text).toContain('↑ parent 없음 · ↓ children 0 (실행 0)')
  await ui.unmount()
})

test('an edge recorded after session start shows on the next refresh', async ($, on) => {
  const clock = mock.clock(on)
  const files = world(on, {})
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const before = await $.ui.mount(BAND('terminal'))
  expect((await before.find({ type: 'Text', text: /stint ▸/ }))?.text).toContain('↑ parent 없음')
  await before.unmount()

  Object.assign(files, edge(PARENT, SELF, 'stint::self'), registry(10, PARENT, 'busy', 'spawner'))
  await clock.advance(30_000)

  const after = await $.ui.mount(BAND('terminal'))
  expect((await after.find({ type: 'Text', text: /stint ▸/ }))?.text).toContain('↑ parent spawner')
  await after.unmount()
})

test('a garbled or mismatched edge file is skipped', async ($, on) => {
  mock.clock(on)
  world(on, {
    [`${LINEAGE}/${SELF}__${CHILD_A}.json`]: '{ not json',
    [`${LINEAGE}/${SELF}__${CHILD_B}.json`]: JSON.stringify({ parent: SELF, child: CHILD_A, name: 'lies' }),
    [`${LINEAGE}/notes.txt`]: 'x',
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(BAND('terminal'))
  expect((await ui.find({ type: 'Text', text: /stint ▸/ }))?.text).toContain('↓ children 0')
  await ui.unmount()
})

test('a survey holds the band', async ($, on) => {
  mock.clock(on)
  world(on, {})
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const base = BAND('terminal')
  const ui = await $.ui.mount({ ...base, props: { ...base.props, hasSurvey: true } })
  expect(await ui.find({ type: 'Text', text: /stint/ })).toBe(undefined)
  await ui.unmount()
})

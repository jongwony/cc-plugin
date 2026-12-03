import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { EMPTY, cellWidth, fit, isJobDir, isMissing, isShortcut, jobState, selfLabel } from '../hooks/lineage'
import { register } from '../hooks/lineage-band'

const HOME = '/home/t'
const SELF = '11111111-1111-4111-8111-111111111111'
const PARENT = '22222222-2222-4222-8222-222222222222'
const CHILD_A = '33333333-3333-4333-8333-333333333333'
const CHILD_B = '44444444-4444-4444-8444-444444444444'
const LINEAGE = `${HOME}/.claude/stint/lineage`
const SESSIONS = `${HOME}/.claude/sessions`

const JOBS = `${HOME}/.claude/jobs`
const jobDir = (id: string) => `${JOBS}/${id.slice(0, 8)}`

const edge = (parent: string, child: string, name: string, dirs: { parentJobDir?: string | null; childJobDir?: string | null } = {}) => ({
  [`${LINEAGE}/${parent}__${child}.json`]: JSON.stringify({ parent, child, name, recordedAt: '2026-12-01T00:00:00Z', ...dirs }),
})

/** A job the fleet lists: its directory's state.json names the session. */
const job = (id: string) => ({ [`${jobDir(id)}/state.json`]: JSON.stringify({ sessionId: id }) })

/** The account's jobs/ directory, standing apart from any one job (the daemon keeps it). */
const JOBS_ROOT = { [`${JOBS}/.daemon`]: '' }

/** How the host rejects a missing path: ` failed: ENOENT` last, and for nothing else. */
const missing = (path: string) => ({ deny: `${path} failed: ENOENT` })

/** A file's version: changes whenever its content does. */
const versionOf = (text: string) => Array.from(text).reduce((h, ch) => (h * 31 + ch.codePointAt(0)!) >>> 0, 7) + 1

const registry = (pid: number, sessionId: string, status: string, name: string) => ({
  [`${SESSIONS}/${pid}.json`]: JSON.stringify({ pid, sessionId, status, name }),
})

const under = (files: Record<string, string>, dir: string) => Object.keys(files).some(p => p.startsWith(`${dir}/`))

type Gate = {
  list?: (path: string) => Promise<void> | void
  stat?: (path: string) => void
  read?: (path: string) => void
}

/**
 * Answers `$.fs`, `$.env` and `$.session.id` from an in-memory tree the test can change. A
 * directory exists while a file lies under it, and a missing one is denied `ENOENT` on list and
 * stat. `gate.list` runs after a listing is taken and before it is answered, and may throw or
 * wait; `gate.stat` and `gate.read` run before a stat or a read is answered, and may throw.
 */
function world(on: On, files: Record<string, string>, env: Record<string, string> = {}, gate: Gate = {}) {
  mock.env(on, { HOME, ...env })
  on('session.id', () => ({ value: SELF }))
  on('fs.list', async (_, e) => {
    if (!under(files, e.path!)) return missing(e.path!)
    const prefix = `${e.path}/`
    const names = Object.keys(files)
      .filter(p => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
      .map(p => ({ name: p.slice(prefix.length), kind: 'file' as const, size: files[p]!.length, mtimeMs: 0, isLink: false }))
    await gate.list?.(e.path!)
    return { value: names }
  })
  on('fs.stat', (_, e) => {
    gate.stat?.(e.path!)
    if (e.path! in files) {
      const text = files[e.path!]!
      return { value: { kind: 'file' as const, size: text.length, mtimeMs: 0, isLink: false, version: versionOf(text) } }
    }
    return under(files, e.path!) ? { value: { kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false } } : missing(e.path!)
  })
  on('fs.read', (_, e) => {
    gate.read?.(e.path!)
    return e.path! in files ? { value: files[e.path!]! } : missing(e.path!)
  })
  on('fs.remove', (_, e) => {
    if (!(e.path in files)) return missing(e.path)
    if (e.ifVersion !== undefined) {
      const version = versionOf(files[e.path]!)
      if (version !== e.ifVersion) return { value: { isDeleted: false, version } }
      delete files[e.path]
      return { value: { isDeleted: true, version: 0 } }
    }
    delete files[e.path]
    return { value: undefined }
  })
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
    ...edge(SELF, CHILD_B, 'stint::brief-watch', { childJobDir: jobDir(CHILD_B) }),
    ...job(CHILD_B),
    ...registry(10, PARENT, 'busy', 'roo-412-review-loop'),
    ...registry(11, CHILD_A, 'idle', 'stint::docs-sweep'),
    '/home/t/.claude/sessions/11.key': 'not json',
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount(BAND(surface))
    const line = await ui.find({ type: 'Text', text: /↓ children/ })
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
    ...edge(SELF, CHILD_B, 'stint::brief-watch', { childJobDir: jobDir(CHILD_B) }),
    ...job(CHILD_B),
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
  expect((await ui.find({ type: 'Text', text: /↓ children/ }))?.text).toContain('↑ parent 0 · ↓ children 0 (실행 0)')
  await ui.unmount()
})

test('a session with no parent is drawn under its registry name as main, with 0 on each side', async ($, on) => {
  mock.clock(on)
  world(on, { ...registry(9, SELF, 'busy', 'session-main-none-to-zero') })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(BAND('terminal'))
  await ui.press({ key: 'toggle' })
  expect((await ui.find({ type: 'Text', text: /↑/ }))?.text).toContain('↑ parent 0')
  expect((await ui.find({ type: 'Text', text: /◆/ }))?.text).toContain('◆ session-main-none-to-zero (main)')
  expect((await ui.find({ type: 'Text', text: /children/ }))?.text).toContain('children 0')
  await ui.unmount()
})

test('a session with a parent is drawn under its registry name, not as main', async ($, on) => {
  mock.clock(on)
  world(on, {
    ...edge(PARENT, SELF, 'stint::self'),
    ...registry(9, SELF, 'busy', 'stint::self'),
    ...registry(10, PARENT, 'busy', 'spawner'),
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(BAND('terminal'))
  await ui.press({ key: 'toggle' })
  const row = (await ui.find({ type: 'Text', text: /◆/ }))?.text
  expect(row).toContain('◆ stint::self')
  expect(row).not.toContain('(main)')
  await ui.unmount()
})

test('a session with no registry row and no edge is drawn as 이 세션, main', async ($, on) => {
  mock.clock(on)
  world(on, {})
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(BAND('terminal'))
  await ui.press({ key: 'toggle' })
  expect((await ui.find({ type: 'Text', text: /◆/ }))?.text).toContain('◆ 이 세션 (main)')
  await ui.unmount()
})

// Named off the stint:: convention, so only the edge keeps it from main.
test('a child whose parent the fleet no longer shows reads parent 0 and is still not main', async ($, on) => {
  mock.clock(on)
  world(on, {
    ...edge(PARENT, SELF, 'orphan', { parentJobDir: null }),
    ...registry(9, SELF, 'busy', 'orphan'),
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(BAND('terminal'))
  await ui.press({ key: 'toggle' })
  expect((await ui.find({ type: 'Text', text: /↑/ }))?.text).toContain('↑ parent 0')
  const row = (await ui.find({ type: 'Text', text: /◆/ }))?.text
  expect(row).toContain('◆ orphan')
  expect(row).not.toContain('(main)')
  await ui.unmount()
})

test('a Stint named stint:: is not main before its edge is recorded', async ($, on) => {
  mock.clock(on)
  world(on, { ...registry(9, SELF, 'busy', 'stint::fresh') })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(BAND('terminal'))
  await ui.press({ key: 'toggle' })
  expect((await ui.find({ type: 'Text', text: /↑/ }))?.text).toContain('↑ parent 0')
  const row = (await ui.find({ type: 'Text', text: /◆/ }))?.text
  expect(row).toContain('◆ stint::fresh')
  expect(row).not.toContain('(main)')
  await ui.unmount()
})

test('the view before any load claims no main', () => {
  expect(selfLabel(EMPTY)).toBe('이 세션')
})

test('an edge recorded after session start shows on the next refresh', async ($, on) => {
  const clock = mock.clock(on)
  const files = world(on, {})
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const before = await $.ui.mount(BAND('terminal'))
  expect((await before.find({ type: 'Text', text: /↓ children/ }))?.text).toContain('↑ parent 0')
  await before.unmount()

  Object.assign(files, edge(PARENT, SELF, 'stint::self'), registry(10, PARENT, 'busy', 'spawner'))
  await clock.advance(30_000)

  const after = await $.ui.mount(BAND('terminal'))
  expect((await after.find({ type: 'Text', text: /↓ children/ }))?.text).toContain('↑ parent spawner')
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
  expect((await ui.find({ type: 'Text', text: /↓ children/ }))?.text).toContain('↓ children 0')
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

test('a listing that fails keeps the last view; a missing directory reads as no records', async ($, on) => {
  const clock = mock.clock(on)
  const gate: Gate = {}
  const files = world(on, { ...edge(SELF, CHILD_A, 'stint::docs-sweep'), ...registry(11, CHILD_A, 'idle', 'stint::docs-sweep') }, {}, gate)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const shown = async () => {
    const ui = await $.ui.mount(BAND('terminal'))
    const text = (await ui.find({ type: 'Text', text: /↓ children/ }))?.text
    await ui.unmount()
    return text
  }
  const failing = (dir: string) => (path: string) => {
    if (path === dir) throw new Error('EACCES')
  }
  expect(await shown()).toContain('↓ children 1 (실행 1)')

  gate.list = failing(LINEAGE)
  await clock.advance(30_000)
  expect(await shown()).toContain('↓ children 1 (실행 1)')

  gate.list = failing(SESSIONS)
  await clock.advance(30_000)
  expect(await shown()).toContain('↓ children 1 (실행 1)')

  // an ancestor that cannot be searched: the listing and the stat both fail, neither with ENOENT
  gate.list = failing(LINEAGE)
  gate.stat = failing(LINEAGE)
  await clock.advance(30_000)
  expect(await shown()).toContain('↓ children 1 (실행 1)')

  gate.list = undefined
  gate.stat = undefined
  for (const p of Object.keys(files)) if (p.startsWith(`${LINEAGE}/`)) delete files[p]
  await clock.advance(30_000)
  expect(await shown()).toContain('↓ children 0')
})

test('a file that cannot be read keeps the last view; one gone by read time is drawn stopped', async ($, on) => {
  const clock = mock.clock(on)
  const gate: Gate = {}
  const edgeFile = `${LINEAGE}/${SELF}__${CHILD_A}.json`
  const registryFile = `${SESSIONS}/11.json`
  const files = world(
    on,
    {
      ...edge(SELF, CHILD_A, 'stint::docs-sweep', { childJobDir: jobDir(CHILD_A) }),
      ...job(CHILD_A),
      ...registry(11, CHILD_A, 'idle', 'stint::docs-sweep'),
    },
    {},
    gate,
  )
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const shown = async () => {
    const ui = await $.ui.mount(BAND('terminal'))
    const text = (await ui.find({ type: 'Text', text: /↓ children/ }))?.text
    await ui.unmount()
    return text
  }
  const denied = (file: string) => (path: string) => {
    if (path === file) throw new Error('EACCES')
  }
  expect(await shown()).toContain('↓ children 1 (실행 1)')

  gate.read = denied(registryFile)
  await clock.advance(30_000)
  expect(await shown()).toContain('↓ children 1 (실행 1)')

  gate.read = denied(edgeFile)
  await clock.advance(30_000)
  expect(await shown()).toContain('↓ children 1 (실행 1)')

  // the child's session exits between the listing and the read
  gate.read = undefined
  gate.list = path => {
    if (path === SESSIONS) delete files[registryFile]
  }
  await clock.advance(30_000)
  expect(await shown()).toContain('↓ children 1 (실행 0)')
})

test('an older refresh that finishes last does not replace a newer view', async ($, on) => {
  const clock = mock.clock(on)
  let release: (() => void) | undefined
  let hold = false
  let reached = false
  const gate = {
    list: async (path: string) => {
      if (path !== LINEAGE || !hold) return
      hold = false
      reached = true
      await new Promise<void>(r => (release = r))
    },
  }
  // an edge between two other sessions keeps the lineage directory there for both refreshes
  const files = world(on, edge(PARENT, CHILD_B, 'someone else'), {}, gate)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  hold = true
  await clock.advance(30_000) // the older refresh takes its listing, then waits
  expect(reached).toBe(true)
  Object.assign(files, edge(SELF, CHILD_A, 'stint::docs-sweep'), registry(11, CHILD_A, 'idle', 'stint::docs-sweep'))
  await clock.advance(30_000) // the newer refresh sees the child and writes
  release?.()
  await clock.settle()

  const ui = await $.ui.mount(BAND('terminal'))
  expect((await ui.find({ type: 'Text', text: /↓ children/ }))?.text).toContain('↓ children 1 (실행 1)')
  await ui.unmount()
})

test('an older write that misses its version does not land over a newer view', async ($, on) => {
  const clock = mock.clock(on)
  let release: (() => void) | undefined
  let hold = false
  let reached = false
  on('state.set', async (_, e, next) => {
    if (hold && e.key === 'view') {
      hold = false
      reached = true
      await new Promise<void>(r => (release = r))
    }
    return next(e)
  })
  const files = world(on, edge(PARENT, CHILD_B, 'someone else'))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  hold = true
  await clock.advance(30_000) // the older refresh read no child; its write waits
  expect(reached).toBe(true)
  Object.assign(files, edge(SELF, CHILD_A, 'stint::docs-sweep'), registry(11, CHILD_A, 'idle', 'stint::docs-sweep'))
  await clock.advance(30_000) // the newer refresh writes the child
  release?.() // the older write now misses its version, and update tries it again
  await clock.settle()

  const ui = await $.ui.mount(BAND('terminal'))
  expect((await ui.find({ type: 'Text', text: /↓ children/ }))?.text).toContain('↓ children 1 (실행 1)')
  await ui.unmount()
})

test('the registry is read from CLAUDE_CONFIG_DIR when it is set', async ($, on) => {
  mock.clock(on)
  const ALT = '/home/t/.claude-alt'
  world(
    on,
    {
      ...edge(SELF, CHILD_A, 'stint::docs-sweep'),
      [`${ALT}/sessions/11.json`]: JSON.stringify({ pid: 11, sessionId: CHILD_A, status: 'busy', name: 'stint::docs-sweep' }),
    },
    { CLAUDE_CONFIG_DIR: ALT },
  )
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(BAND('terminal'))
  expect((await ui.find({ type: 'Text', text: /↓ children/ }))?.text).toContain('↓ children 1 (실행 1)')
  await ui.unmount()
})

test('fit counts an emoji as two cells', () => {
  expect(fit('😀', 1)).toBe('…')
  expect(fit('a😀b', 3)).toBe('a…')
  expect(fit('a😀b', 4)).toBe('a😀b')
  expect(fit('가나', 3)).toBe('가…')
})

const shownLine = async ($: Engine) => {
  const ui = await $.ui.mount(BAND('terminal'))
  const text = (await ui.find({ type: 'Text', text: /↓ children/ }))?.text
  await ui.unmount()
  return text
}

test('an end the fleet does not show is not drawn: no registry row and no job directory', async ($, on) => {
  mock.clock(on)
  world(on, {
    ...edge(PARENT, SELF, 'stint::self'),
    ...edge(SELF, CHILD_A, 'stint::gone-legacy'),
    ...edge(SELF, CHILD_B, 'stint::gone', { childJobDir: jobDir(CHILD_B) }),
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  expect(await shownLine($)).toContain('↑ parent 0 · ↓ children 0 (실행 0)')
})

// The fleet lists a stopped job under its state.json name (a /rename lands there); the band
// draws an end shown through that file the same way, and falls back where it has none.
test('a stopped end is drawn under the name its job state.json gives, as the fleet lists it', async ($, on) => {
  mock.clock(on)
  world(on, {
    ...edge(PARENT, SELF, 'stint::self', { parentJobDir: jobDir(PARENT) }),
    [`${jobDir(PARENT)}/state.json`]: JSON.stringify({ sessionId: PARENT, name: 'roo-412-review-loop' }),
    ...edge(SELF, CHILD_A, 'stint::recorded', { childJobDir: jobDir(CHILD_A) }),
    [`${jobDir(CHILD_A)}/state.json`]: JSON.stringify({ sessionId: CHILD_A, name: 'stint::renamed', nameSource: 'user' }),
    ...edge(SELF, CHILD_B, 'stint::no-name', { childJobDir: jobDir(CHILD_B) }),
    ...job(CHILD_B),
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(BAND('terminal'))
  await ui.press({ key: 'toggle' })
  expect((await ui.find({ type: 'Text', text: /↑/ }))?.text).toContain('○ roo-412-review-loop  stopped')
  expect((await ui.find({ type: 'Text', text: /renamed/ }))?.text).toContain('○ stint::renamed  stopped')
  expect(await ui.find({ type: 'Text', text: /stint::recorded/ })).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /no-name/ }))?.text).toContain('○ stint::no-name  stopped')
  await ui.unmount()
})

test('a live end keeps its registry name over its job state.json name', async ($, on) => {
  mock.clock(on)
  world(on, {
    ...edge(SELF, CHILD_A, 'stint::recorded', { childJobDir: jobDir(CHILD_A) }),
    [`${jobDir(CHILD_A)}/state.json`]: JSON.stringify({ sessionId: CHILD_A, name: 'stint::from-state' }),
    ...registry(11, CHILD_A, 'idle', 'stint::from-registry'),
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(BAND('terminal'))
  await ui.press({ key: 'toggle' })
  expect((await ui.find({ type: 'Text', text: /from-/ }))?.text).toContain('◐ stint::from-registry  idle')
  await ui.unmount()
})

test('a parent seen only by its job directory is drawn stopped', async ($, on) => {
  mock.clock(on)
  world(on, { ...edge(PARENT, SELF, 'stint::self', { parentJobDir: jobDir(PARENT) }), ...job(PARENT) })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(BAND('terminal'))
  await ui.press({ key: 'toggle' })
  expect((await ui.find({ type: 'Text', text: /↑/ }))?.text).toContain(`○ ${PARENT.slice(0, 8)}  stopped`)
  await ui.unmount()
})

test('an edge is deleted only when its recorded child job directory is gone and no registry row is live', async ($, on) => {
  const clock = mock.clock(on)
  const CHILD_C = '55555555-5555-4555-8555-555555555555'
  const CHILD_D = '66666666-6666-4666-8666-666666666666'
  const removed = `${LINEAGE}/${SELF}__${CHILD_A}.json`
  const files = world(on, {
    ...edge(SELF, CHILD_A, 'stint::rm-ed', { childJobDir: jobDir(CHILD_A) }),
    ...edge(SELF, CHILD_B, 'stint::legacy'),
    ...edge(SELF, CHILD_C, 'stint::stopped', { childJobDir: jobDir(CHILD_C) }),
    ...job(CHILD_C),
    ...edge(SELF, CHILD_D, 'stint::live', { childJobDir: jobDir(CHILD_D) }),
    ...registry(12, CHILD_D, 'busy', 'stint::live'),
    ...JOBS_ROOT,
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  expect(removed in files).toBe(false)
  expect(`${LINEAGE}/${SELF}__${CHILD_B}.json` in files).toBe(true)
  expect(`${LINEAGE}/${SELF}__${CHILD_C}.json` in files).toBe(true)
  expect(`${LINEAGE}/${SELF}__${CHILD_D}.json` in files).toBe(true)
  expect(await shownLine($)).toContain('↓ children 2 (실행 1)')

  // the stopped child is retired: its job directory goes, and the next refresh drops its edge
  delete files[`${jobDir(CHILD_C)}/state.json`]
  await clock.advance(30_000)
  expect(`${LINEAGE}/${SELF}__${CHILD_C}.json` in files).toBe(false)
  expect(await shownLine($)).toContain('↓ children 1 (실행 1)')
})

test('a job directory without state.json is out of the fleet: hidden, and its edge dropped', async ($, on) => {
  mock.clock(on)
  const files = world(on, {
    ...edge(SELF, CHILD_A, 'stint::tmp-left', { childJobDir: jobDir(CHILD_A) }),
    [`${jobDir(CHILD_A)}/tmp/scratch`]: 'x',
    ...JOBS_ROOT,
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  expect(`${LINEAGE}/${SELF}__${CHILD_A}.json` in files).toBe(false)
  expect(await shownLine($)).toContain('↓ children 0')
})

test('a state.json naming another session neither shows the child nor drops its edge', async ($, on) => {
  mock.clock(on)
  const files = world(on, {
    ...edge(SELF, CHILD_A, 'stint::reused', { childJobDir: jobDir(CHILD_A) }),
    [`${jobDir(CHILD_A)}/state.json`]: JSON.stringify({ sessionId: CHILD_B }),
    ...JOBS_ROOT,
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  expect(`${LINEAGE}/${SELF}__${CHILD_A}.json` in files).toBe(true)
  expect(await shownLine($)).toContain('↓ children 0')
})

test('no delete without the jobs/ directory standing, or on a failure that is not a missing path', async ($, on) => {
  const clock = mock.clock(on)
  const gate: Gate = {}
  const edgeFile = `${LINEAGE}/${SELF}__${CHILD_A}.json`
  const files = world(on, { ...edge(SELF, CHILD_A, 'stint::unproven', { childJobDir: jobDir(CHILD_A) }) }, {}, gate)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(edgeFile in files).toBe(true) // no jobs/ directory: the volume or the account is not there

  Object.assign(files, JOBS_ROOT)
  // a refusal whose text carries ENOENT, but not as the host's missing-path ending
  gate.stat = path => {
    if (path === `${jobDir(CHILD_A)}/state.json`) throw new Error(`${path} (ENOENT in name) failed: EACCES`)
  }
  await clock.advance(30_000)
  expect(edgeFile in files).toBe(true)

  gate.stat = undefined
  await clock.advance(30_000)
  expect(edgeFile in files).toBe(false)
})

test('an edge rewritten after it was read is not deleted', async ($, on) => {
  mock.clock(on)
  const gate: Gate = {}
  const edgeFile = `${LINEAGE}/${SELF}__${CHILD_A}.json`
  const files = world(
    on,
    { ...edge(SELF, CHILD_A, 'stint::resumed', { childJobDir: jobDir(CHILD_A) }), ...JOBS_ROOT },
    {},
    gate,
  )
  let rewritten = false
  gate.read = path => {
    if (path !== edgeFile || rewritten) return
    rewritten = true
    // the child is spawned again under the same id and its edge recorded anew
    files[edgeFile] = JSON.stringify({ parent: SELF, child: CHILD_A, name: 'stint::resumed', recordedAt: '2026-12-02T00:00:00Z', childJobDir: jobDir(CHILD_A) })
  }
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  expect(rewritten).toBe(true)
  expect(edgeFile in files).toBe(true)
})

test('an edge a remove missed stays in view as it now reads', async ($, on) => {
  mock.clock(on)
  const gate: Gate = {}
  const edgeFile = `${LINEAGE}/${SELF}__${CHILD_A}.json`
  const NEW_JOB = `${JOBS}/bbbbbbbb`
  const files = world(
    on,
    {
      ...edge(SELF, CHILD_A, 'stint::respawned', { childJobDir: jobDir(CHILD_A) }),
      [`${NEW_JOB}/state.json`]: JSON.stringify({ sessionId: CHILD_A }),
      ...JOBS_ROOT,
    },
    {},
    gate,
  )
  let rewritten = false
  gate.stat = path => {
    if (path !== `${jobDir(CHILD_A)}/state.json` || rewritten) return
    rewritten = true
    // while the band proves the old job gone, the child is recorded anew under a job the fleet lists
    files[edgeFile] = JSON.stringify({ parent: SELF, child: CHILD_A, name: 'stint::respawned', recordedAt: '2026-12-02T00:00:00Z', childJobDir: NEW_JOB })
  }
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  expect(rewritten).toBe(true)
  expect(edgeFile in files).toBe(true)
  expect(await shownLine($)).toContain('↓ children 1')
})

test('any band sweeps an edge whose child was removed, even between two other sessions', async ($, on) => {
  mock.clock(on)
  const CHILD_C = '55555555-5555-4555-8555-555555555555'
  const files = world(on, {
    ...edge(PARENT, CHILD_A, 'stint::removed', { childJobDir: jobDir(CHILD_A) }),
    ...edge(PARENT, CHILD_B, 'stint::stopped', { childJobDir: jobDir(CHILD_B) }),
    ...job(CHILD_B),
    ...edge(PARENT, CHILD_C, 'stint::legacy'),
    ...JOBS_ROOT,
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  expect(`${LINEAGE}/${PARENT}__${CHILD_A}.json` in files).toBe(false)
  expect(`${LINEAGE}/${PARENT}__${CHILD_B}.json` in files).toBe(true)
  expect(`${LINEAGE}/${PARENT}__${CHILD_C}.json` in files).toBe(true)
  expect(await shownLine($)).toContain('↑ parent 0 · ↓ children 0')
})

test('a legacy edge is shown while its account job names the child, and never deleted', async ($, on) => {
  const clock = mock.clock(on)
  const files = world(on, { ...edge(SELF, CHILD_A, 'stint::legacy'), ...job(CHILD_A), ...JOBS_ROOT })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await shownLine($)).toContain('↓ children 1 (실행 0)')

  delete files[`${jobDir(CHILD_A)}/state.json`]
  await clock.advance(30_000)
  expect(`${LINEAGE}/${SELF}__${CHILD_A}.json` in files).toBe(true)
  expect(await shownLine($)).toContain('↓ children 0')
})

test('a recorded job directory that is not absolute or not under jobs/ reads as legacy', () => {
  expect(isJobDir(jobDir(CHILD_A))).toBe(true)
  expect(isJobDir('.claude/jobs/33333333')).toBe(false)
  expect(isJobDir('/home/t/.claude/jobs/33333333\n/x')).toBe(false)
  expect(isJobDir('/home/t/.claude/jobs/3333333')).toBe(false)
  expect(isMissing(new Error('/a/b failed: ENOENT'))).toBe(true)
  expect(isMissing(new Error('/ENOENT/b failed: EACCES'))).toBe(false)
  expect(jobState(JSON.stringify({ sessionId: CHILD_A }), CHILD_A)).toEqual({})
  expect(jobState(JSON.stringify({ sessionId: CHILD_A, name: 'stint::x' }), CHILD_A)).toEqual({ name: 'stint::x' })
  expect(jobState(JSON.stringify({ sessionId: CHILD_A, name: '' }), CHILD_A)).toEqual({})
  expect(jobState('{}', CHILD_A)).toBe(null)
  expect(jobState('not json', CHILD_A)).toBe(null)
})

test('meta+s alone, unbound, is the shortcut; a bound or other key is not', () => {
  expect(isShortcut({ key: 's', meta: true })).toBe(true)
  expect(isShortcut({ key: 's', meta: true, action: 'chat:modelPicker' })).toBe(false)
  expect(isShortcut({ key: 's' })).toBe(false)
  expect(isShortcut({ key: 's', meta: true, ctrl: true })).toBe(false)
  expect(isShortcut({ key: 's', meta: true, shift: true })).toBe(false)
  expect(isShortcut({ key: 'p', meta: true })).toBe(false)
})

test('pressing the toggle folds and unfolds the band', async ($, on) => {
  mock.clock(on)
  world(on, {})
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(BAND('terminal'))
  await ui.press({ key: 'toggle' })
  expect((await ui.find({ type: 'Button', key: 'toggle' }))?.props.label).toBe('stint ⌥s ▾')
  expect(await ui.find({ type: 'Text', text: /세션 관계/ })).not.toBe(undefined)
  await ui.press({ key: 'toggle' })
  expect((await ui.find({ type: 'Button', key: 'toggle' }))?.props.label).toBe('stint ⌥s ▸')
  expect(await ui.find({ type: 'Text', text: /↓ children/ })).not.toBe(undefined)
  await ui.unmount()
})

// The test kit raises no `ui.key`, so the hook is read where it registers: its matcher, and that a
// key it declines goes on.
test('the prompt hook matches meta+s only, and lets a key it declines go on', async () => {
  const hooks: { event: string; matcher: unknown; hook: Function }[] = []
  register(((event: string, matcher: unknown, hook: Function) => {
    hooks.push({ event, matcher, hook })
  }) as unknown as On, {})
  const keyHooks = hooks.filter(h => h.event === 'ui.key')
  expect(keyHooks.map(h => h.matcher)).toEqual([{ component: 'Prompt', key: 's', meta: true }])

  const went: unknown[] = []
  const next = (e: unknown) => (went.push(e), {})
  const bound = { component: 'Prompt', requestId: 'site:prompt', key: 's', meta: true, action: 'chat:modelPicker' }
  expect(await keyHooks[0]!.hook({}, bound, next)).toEqual({})
  expect(went).toEqual([bound])
})

test('⌥s goes on while a survey holds the band or the band is collapsed, and is taken once the toggle shows', async () => {
  const hooks: { event: string; hook: Function }[] = []
  register(((event: string, _matcher: unknown, hook: Function) => {
    hooks.push({ event, hook })
  }) as unknown as On, {})
  const keyHook = hooks.find(h => h.event === 'ui.key')!.hook
  const renderHook = hooks.find(h => h.event === 'ui.render')!.hook
  // The render hook records whether the toggle shows before it draws; drawing against this bare `$`
  // then fails, which this test does not read.
  const render = (props: { hasSurvey: boolean; isCollapsed: boolean }) =>
    Promise.resolve(renderHook({}, { ...BAND('terminal'), props: { ...BAND('terminal').props, ...props } }, () => null)).catch(
      () => undefined,
    )

  const went: unknown[] = []
  const next = (e: unknown) => (went.push(e), {})
  const key = { component: 'Prompt', requestId: 'site:prompt', key: 's', meta: true }

  await render({ hasSurvey: true, isCollapsed: false })
  await keyHook({}, key, next)
  expect(went).toEqual([key])

  await render({ hasSurvey: false, isCollapsed: true })
  await keyHook({}, key, next)
  expect(went).toEqual([key, key])

  await render({ hasSurvey: false, isCollapsed: false })
  const written: unknown[] = []
  const state = {
    get: async () => ({ value: false, version: 1 }),
    set: async (_ref: unknown, value: unknown) => (written.push(value), { isSet: true, version: 2 }),
  }
  expect(await keyHook({ state }, key, next)).toEqual({})
  expect(went).toEqual([key, key])
  await Promise.resolve()
  await Promise.resolve()
  expect(written).toEqual([{ shape: 'expanded-1', value: true }])
})

test('the toggle leads the line, chrome-less, and the summary is cut to what is left', async ($, on) => {
  mock.clock(on)
  world(on, { ...edge(PARENT, SELF, 'stint::self'), ...registry(10, PARENT, 'busy', 'a-rather-long-parent-session-name') })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const wide = await $.ui.mount(BAND('terminal'))
  const button = await wide.find({ type: 'Button', key: 'toggle' })
  expect(button?.props.label).toBe('stint ⌥s ▸')
  expect(button?.props.plain).toBe(true)
  expect(button?.props.hotkey).toBe(undefined)
  expect((await wide.find({ type: 'Text', text: /↓ children/ }))?.text).toBe(
    ' ↑ parent a-rather-long-parent-session-name · ↓ children 0 (실행 0)',
  )
  await wide.unmount()

  const base = BAND('terminal')
  const narrow = await $.ui.mount({ ...base, props: { ...base.props, bodyColumns: 30 } })
  expect((await narrow.find({ type: 'Button', key: 'toggle' }))?.props.label).toBe('stint ⌥s ▸')
  const cut = (await narrow.find({ type: 'Text', text: /↑ parent/ }))?.text
  expect(cut).toBe(` ${fit('↑ parent a-rather-long-parent-session-name · ↓ children 0 (실행 0)', 30 - cellWidth('stint ⌥s ▸') - 1)}`)
  expect(cellWidth('stint ⌥s ▸') + cellWidth(cut!)).toBeLessThanOrEqual(30)
  await narrow.unmount()
})

test('the shortcut is named on the terminal only, where ui.key is raised', async ($, on) => {
  mock.clock(on)
  world(on, {})
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const desktop = await $.ui.mount(BAND('desktop'))
  const button = await desktop.find({ type: 'Button', key: 'toggle' })
  expect(button?.props.label).toBe('stint ▸')
  await desktop.press({ key: 'toggle' })
  expect((await desktop.find({ type: 'Button', key: 'toggle' }))?.props.label).toBe('stint ▾')
  await desktop.unmount()
})

test("another session's edge that cannot be read is skipped; this session's view still draws", async ($, on) => {
  mock.clock(on)
  const gate: Gate = {}
  const foreign = `${LINEAGE}/${PARENT}__${CHILD_B}.json`
  const files = world(
    on,
    {
      ...edge(SELF, CHILD_A, 'stint::live', { childJobDir: jobDir(CHILD_A) }),
      ...job(CHILD_A),
      ...registry(11, CHILD_A, 'busy', 'stint::live'),
      ...edge(PARENT, CHILD_B, 'stint::elsewhere', { childJobDir: jobDir(CHILD_B) }),
      ...JOBS_ROOT,
    },
    {},
    gate,
  )
  gate.stat = path => {
    if (path === foreign) throw new Error('EACCES')
  }
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await shownLine($)).toContain('↓ children 1 (실행 1)')
  expect(foreign in files).toBe(true)
})

test("another session's edge whose read is refused is skipped too", async ($, on) => {
  mock.clock(on)
  const gate: Gate = {}
  const foreign = `${LINEAGE}/${PARENT}__${CHILD_B}.json`
  const files = world(
    on,
    {
      ...edge(SELF, CHILD_A, 'stint::live', { childJobDir: jobDir(CHILD_A) }),
      ...job(CHILD_A),
      ...registry(11, CHILD_A, 'busy', 'stint::live'),
      ...edge(PARENT, CHILD_B, 'stint::elsewhere', { childJobDir: jobDir(CHILD_B) }),
      ...JOBS_ROOT,
    },
    {},
    gate,
  )
  gate.read = path => {
    if (path === foreign) throw new Error('EACCES')
  }
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(await shownLine($)).toContain('↓ children 1 (실행 1)')
  expect(foreign in files).toBe(true)
})

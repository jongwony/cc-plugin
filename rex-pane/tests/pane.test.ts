import { expect, test } from 'claude-code/testing'
import {
  appSessionIds,
  focusedBlock,
  frontApp,
  isRexFront,
  mode,
  NO_LSAPPINFO,
  ownIds,
  ownsPane,
  PENDING_MS,
  place,
  pushPending,
  runsClaude,
  soleViewer,
  takePending,
} from '../hooks/pane.ts'

test('mode: only a command typed at a terminal is foreground', () => {
  expect(mode({ kind: 'composer' })).toBe('foreground')
  for (const kind of ['bridge', 'sdk', 'task-notification', 'scheduled-trigger', 'peer', 'peer-send-message', 'projects-relay', 'plugin', 'unclassified'])
    expect(mode({ kind })).toBe('background')
  expect(mode(undefined)).toBe('background')
})

const proc = (pid: number, argv0: string) => ({
  last_exit: null,
  child: { pid: 28292, name: 'login', path: '/usr/bin/login' },
  foreground: { pid, name: '2.1.336', path: '/Users/u/.local/share/claude/versions/2.1.336', argv0, cwd: '/w' },
  home: '/Users/u',
})

test('ownIds: this Claude, and its parent only where the shell line names it', () => {
  expect(ownIds('5315\n')).toEqual([5315])
  expect(ownIds('68306 68253\n')).toEqual([68306, 68253])
  expect(ownIds('')).toEqual([])
  expect(ownIds('x 12')).toEqual([12])
})

test('ownsPane: the pane is this process when its foreground group leader is this Claude or the wrapper that launched it', () => {
  expect(ownsPane(proc(5315, 'claude'), [5315])).toBe(true)
  // A wrapper (caffeinate -i claude) leads the foreground group and is this Claude's parent.
  expect(ownsPane(proc(68253, 'caffeinate'), [68306, 68253])).toBe(true)
  // A Claude in another Claude's group whose parent is not the leader (spawned by a tool or server of that Claude):
  // the shell line names only itself, so the leader does not match.
  expect(ownsPane(proc(5315, 'claude'), ownIds('7001'))).toBe(false)
  expect(ownsPane(proc(5315, 'claude'), [24130, 24085])).toBe(false)
  expect(ownsPane({ child: { pid: 5315 } }, [5315])).toBe(false)
  expect(ownsPane(undefined, [5315])).toBe(false)
  expect(ownsPane(proc(5315, 'claude'), [NaN, NaN])).toBe(false)
  expect(ownsPane(proc(5315, 'claude'), [])).toBe(false)
})

const layout = {
  session_id: 'session:1',
  active_window_id: 'window:a',
  windows: [
    { window_id: 'window:a', focused_block_id: 'block:a1', layers: [{ blocks: [{ block_id: 'block:a1' }, { block_id: 'block:a2' }] }] },
    { window_id: 'window:b', focused_block_id: 'block:b1', layers: [{ blocks: [{ block_id: 'block:b1' }] }, { blocks: [{ block_id: 'block:b2' }] }] },
  ],
}

test('runsClaude: reads argv0, by basename, not the versioned name; no argv0 is unknown', () => {
  expect(runsClaude(proc(1, 'claude'))).toBe(true)
  expect(runsClaude(proc(1, '/Users/u/.local/bin/claude'))).toBe(true)
  expect(runsClaude(proc(1, '-zsh'))).toBe(false)
  expect(runsClaude({ foreground: { pid: 1, name: 'claude' } })).toBe(undefined)
  expect(runsClaude({ child: { pid: 1, argv0: 'claude' } })).toBe(undefined)
  expect(runsClaude(null)).toBe(undefined)
})

test('appSessionIds: sessions of connected app clients, each once; CLI, lost clients and missing fields are skipped', () => {
  const clients = {
    clients: [
      { client_id: 'client:a', principal: { pid: 1 }, connection_state: 'connected' },
      { client_id: 'client:b', info: { kind: 'app', name: 'Rex' }, connection_state: 'connected', session_ids: ['session:1', 'session:2'] },
      { client_id: 'client:c', info: { kind: 'cli', name: 'rex' }, connection_state: 'connected', session_ids: ['session:3'] },
      { client_id: 'client:d', info: { kind: 'app' }, connection_state: 'connected', session_ids: ['session:2', 7] },
      { client_id: 'client:e', info: { kind: 'app' }, connection_state: 'connected' },
      // An app Rex keeps for a while after losing its connection is not a destination.
      { client_id: 'client:f', info: { kind: 'app' }, connection_state: 'lost', session_ids: ['session:4'] },
      { client_id: 'client:g', info: { kind: 'app' }, session_ids: ['session:5'] },
    ],
  }
  expect(appSessionIds(clients)).toEqual(['session:1', 'session:2'])
  expect(appSessionIds({})).toEqual([])
  expect(appSessionIds('oops')).toEqual([])
})

test('focusedBlock: the active window’s focused block', () => {
  const inspect = {
    session_id: 'session:1',
    active_window_id: 'window:b',
    windows: [
      { window_id: 'window:a', focused_block_id: 'block:a1' },
      { window_id: 'window:b', focused_block_id: 'block:b1' },
    ],
  }
  expect(focusedBlock(inspect)).toBe('block:b1')
  expect(focusedBlock({ ...inspect, active_window_id: 'window:z' })).toBe(undefined)
  expect(focusedBlock({ windows: inspect.windows })).toBe(undefined)
  expect(focusedBlock({ active_window_id: 'window:a', windows: [{ window_id: 'window:a' }] })).toBe(undefined)
  expect(focusedBlock(undefined)).toBe(undefined)
})

test('isRexFront: matches the Rex bundle id in lsappinfo output', () => {
  expect(isRexFront('"Rex" ASN:0x0-0x75e95e2:\n    bundleID="com.superlogical.rex"\n')).toBe(true)
  expect(isRexFront('"Ghostty" ASN:0x0-0x1:\n    bundleID="com.mitchellh.ghostty"\n')).toBe(false)
  expect(isRexFront('')).toBe(false)
})

test('frontApp: tells Rex in front, another app in front, and no lsappinfo apart', () => {
  expect(frontApp('"Rex" ASN:0x0-0x75e95e2:\n    bundleID="com.superlogical.rex"\n')).toBe('rex')
  expect(frontApp('"Google Chrome" ASN:0x0-0x2:\n    bundleID="com.google.Chrome"\n')).toBe('other')
  expect(frontApp('')).toBe('other')
  expect(frontApp(`${NO_LSAPPINFO}\n`)).toBe('unknown')
})

test('place: the decision table over mode and the anchors found', () => {
  const tail = ['-c', '/w', '--', 'claude', 'attach', 'x']
  // Foreground
  expect(place('foreground', { own: { block: 'block:o', focus: true } }, tail)).toEqual(['split', '-b', 'block:o', ...tail])
  expect(place('foreground', { own: { block: 'block:o', focus: false } }, tail)).toEqual(['split', '-b', 'block:o', '--focus=false', ...tail])
  expect(place('foreground', { own: { block: 'block:o', focus: true }, viewer: 'block:v' }, tail)).toEqual(['split', '-b', 'block:o', ...tail])
  expect(place('foreground', { viewer: 'block:v' }, tail)).toEqual(['split', '-b', 'block:v', ...tail])
  expect(place('foreground', { session: 'session:1' }, tail)).toBe(undefined)
  expect(place('foreground', {}, tail)).toBe(undefined)
  // Background
  expect(place('background', { own: { block: 'block:o', focus: true } }, tail)).toEqual(['split', '-b', 'block:o', '--focus=false', ...tail])
  expect(place('background', { own: { block: 'block:o', focus: false } }, tail)).toEqual(['split', '-b', 'block:o', '--focus=false', ...tail])
  expect(place('background', { session: 'session:1' }, tail)).toEqual(['run', '-s', 'session:1', '--focus=false', ...tail])
  expect(place('background', { viewer: 'block:v' }, tail)).toBe(undefined)
  expect(place('background', {}, tail)).toBe(undefined)
})

test('place: background never takes focus and never uses the viewer', () => {
  const tail = ['--', 'claude']
  const anchors = [
    { own: { block: 'block:o', focus: true } },
    { own: { block: 'block:o', focus: false } },
    { own: { block: 'block:o', focus: true }, viewer: 'block:v', session: 'session:1' },
    { viewer: 'block:v' },
    { viewer: 'block:v', session: 'session:1' },
    { session: 'session:1' },
    {},
  ]
  for (const a of anchors) {
    const argv = place('background', a, tail)
    if (argv === undefined) continue
    expect(argv.includes('--focus=false')).toBe(true)
    expect(argv.includes('block:v')).toBe(false)
  }
})

test('soleViewer: exactly one focused claude pane, and any failed read leaves it undefined', () => {
  const claude = proc(1, 'claude')
  const shell = proc(2, '-zsh')
  expect(soleViewer(['session:a', 'session:b'], [{ block: 'block:a', proc: claude }, { block: 'block:b', proc: shell }])).toBe('block:a')
  expect(soleViewer(['session:a', 'session:b'], [{ block: 'block:a', proc: claude }, { block: 'block:b', proc: claude }])).toBe(undefined)
  // A session whose inspect or process read failed is not skipped: the count cannot narrow to one through a gap.
  expect(soleViewer(['session:a', 'session:b'], [{ block: undefined, proc: undefined }, { block: 'block:b', proc: claude }])).toBe(undefined)
  expect(soleViewer(['session:a', 'session:b'], [{ block: 'block:a', proc: undefined }, { block: 'block:b', proc: claude }])).toBe(undefined)
  expect(soleViewer(['session:a', 'session:b'], [{ block: 'block:b', proc: claude }])).toBe(undefined)
  expect(soleViewer(undefined, [])).toBe(undefined)
  expect(soleViewer([], [])).toBe(undefined)
})

test('soleViewer: a focused block whose foreground program cannot be named is unknown, not "not claude"', () => {
  const claude = proc(1, 'claude')
  // Session A's process read has no foreground; session B has a claude pane: B must not be chosen.
  expect(soleViewer(['session:a', 'session:b'], [{ block: 'block:a', proc: { child: { pid: 2 } } }, { block: 'block:b', proc: claude }])).toBe(undefined)
  // Session A's foreground has no argv0.
  expect(soleViewer(['session:a', 'session:b'], [{ block: 'block:a', proc: { foreground: { pid: 2, name: 'x' } } }, { block: 'block:b', proc: claude }])).toBe(undefined)
})

test('takePending: a confirmation row opens only for a live /fork mark, and spends it', () => {
  const t = 1_000_000
  const fg = { mode: 'foreground' as const, until: t + PENDING_MS }
  expect(takePending([fg], t)).toEqual({ mode: 'foreground', queue: [] })
  expect(takePending([{ mode: 'background', until: t + PENDING_MS }], t + PENDING_MS)).toEqual({ mode: 'background', queue: [] })
  expect(takePending([fg], t + PENDING_MS + 1)).toEqual({ mode: undefined, queue: [] })
  expect(takePending([], t)).toEqual({ mode: undefined, queue: [] })
})

test('takePending: with two or more live marks the row is ambiguous and never takes focus', () => {
  const t = 1_000_000
  const fg = { mode: 'foreground' as const, until: t + PENDING_MS }
  const bg = { mode: 'background' as const, until: t + PENDING_MS }
  // The head is a typed /fork, but another /fork's mark is live too: background, the head spent.
  expect(takePending([fg, bg], t)).toEqual({ mode: 'background', queue: [bg] })
  expect(takePending([fg, fg], t)).toEqual({ mode: 'background', queue: [fg] })
  // The one live mark left afterwards is unambiguous.
  expect(takePending([bg, fg], t).queue).toEqual([fg])
  expect(takePending([fg], t).mode).toBe('foreground')
  // An expired mark does not count towards the ambiguity.
  expect(takePending([{ mode: 'background', until: t - 1 }, fg], t)).toEqual({ mode: 'foreground', queue: [] })
})

test('pending marks: matched to confirmation rows in order; an expired head is skipped', () => {
  const t = 1_000_000
  // A background /fork, then a typed one, then their two rows in order: the first row finds two live marks (ambiguous,
  // background); the second finds only its own.
  let q = pushPending([], { mode: 'background', until: t + PENDING_MS })
  q = pushPending(q, { mode: 'foreground', until: t + 5 + PENDING_MS })
  const a = takePending(q, t + 10)
  expect(a.mode).toBe('background')
  const b = takePending(a.queue, t + 20)
  expect(b.mode).toBe('foreground')
  expect(b.queue).toEqual([])
  // A /fork whose row never arrived expires; the next /fork's row takes its own mark.
  let r = pushPending([], { mode: 'foreground', until: t + PENDING_MS })
  r = pushPending(r, { mode: 'background', until: t + 2 * PENDING_MS })
  const c = takePending(r, t + PENDING_MS + 1)
  expect(c.mode).toBe('background')
  expect(c.queue).toEqual([])
  // pushPending leaves the queue it was given unchanged.
  const base = [{ mode: 'foreground' as const, until: t }]
  pushPending(base, { mode: 'background', until: t })
  expect(base.length).toBe(1)
})

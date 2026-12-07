import { expect, test } from 'claude-code/testing'
import {
  appSessionIds,
  focusedBlock,
  frontApp,
  inActiveWindow,
  isRexFront,
  mode,
  NO_LSAPPINFO,
  ownsPane,
  place,
  runsClaude,
  windowOf,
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

test('ownsPane: the pane is this process when its foreground group leader is its pid or its process group', () => {
  expect(ownsPane(proc(5315, 'claude'), [5315, 5315])).toBe(true)
  // A wrapper (caffeinate -i claude) leads the foreground group; this Claude is its child in that group.
  expect(ownsPane(proc(68253, 'caffeinate'), [68306, 68253])).toBe(true)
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

test('windowOf: the window whose layers hold the block', () => {
  expect(windowOf(layout, 'block:a2')).toBe('window:a')
  expect(windowOf(layout, 'block:b2')).toBe('window:b')
  expect(windowOf(layout, 'block:zz')).toBe(undefined)
  expect(windowOf({ windows: [{ window_id: 'window:a' }] }, 'block:a1')).toBe(undefined)
  expect(windowOf(undefined, 'block:a1')).toBe(undefined)
})

test('inActiveWindow: true only when the block is in the active window', () => {
  expect(inActiveWindow(layout, 'block:a2')).toBe(true)
  expect(inActiveWindow(layout, 'block:b1')).toBe(false)
  expect(inActiveWindow(layout, 'block:zz')).toBe(false)
  expect(inActiveWindow({ windows: layout.windows }, 'block:a1')).toBe(false)
  expect(inActiveWindow(undefined, 'block:a1')).toBe(false)
})

test('runsClaude: reads argv0, by basename, not the versioned name', () => {
  expect(runsClaude(proc(1, 'claude'))).toBe(true)
  expect(runsClaude(proc(1, '/Users/u/.local/bin/claude'))).toBe(true)
  expect(runsClaude(proc(1, '-zsh'))).toBe(false)
  expect(runsClaude({ foreground: { pid: 1, name: 'claude' } })).toBe(false)
  expect(runsClaude(null)).toBe(false)
})

test('appSessionIds: sessions of app clients, each once; CLI clients and missing fields are skipped', () => {
  const clients = {
    clients: [
      { client_id: 'client:a', principal: { pid: 1 }, connection_state: 'connected' },
      { client_id: 'client:b', info: { kind: 'app', name: 'Rex' }, session_ids: ['session:1', 'session:2'] },
      { client_id: 'client:c', info: { kind: 'cli', name: 'rex' }, session_ids: ['session:3'] },
      { client_id: 'client:d', info: { kind: 'app' }, session_ids: ['session:2', 7] },
      { client_id: 'client:e', info: { kind: 'app' } },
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

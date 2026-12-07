import { expect, test } from 'claude-code/testing'
import { appSessionIds, focusedBlock, isRexFront, mode, ownsPane, runsClaude } from '../hooks/pane.ts'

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

test('ownsPane: the pane is this process only when its foreground pid matches', () => {
  expect(ownsPane(proc(5315, 'claude'), 5315)).toBe(true)
  expect(ownsPane(proc(5315, 'claude'), 24130)).toBe(false)
  expect(ownsPane({ child: { pid: 5315 } }, 5315)).toBe(false)
  expect(ownsPane(undefined, 5315)).toBe(false)
  expect(ownsPane(proc(5315, 'claude'), NaN)).toBe(false)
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

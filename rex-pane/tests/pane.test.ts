import { expect, test } from 'claude-code/testing'
import {
  appSessionIds,
  focusedBlock,
  frontApp,
  isRexFront,
  jobOwns,
  mode,
  NO_LSAPPINFO,
  ownership,
  place,
  runsClaude,
  socketBlocked,
  soleViewer,
  viewerAllowed,
  withHandled,
} from '../hooks/pane.ts'

test('mode: only a /branch typed at a terminal is foreground', () => {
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

test('ownership: the pane is this session’s only when its foreground process is this Claude (CLAUDE_PID)', () => {
  expect(ownership(proc(5315, 'claude'), 5315)).toBe(true)
  // Another process leads the pane — a parent Claude, or a wrapper (caffeinate -i claude): not this session's pane.
  expect(ownership(proc(68253, 'caffeinate'), 68306)).toBe(false)
  expect(ownership(proc(5315, 'claude'), 7001)).toBe(false)
})

test('ownership: a read that cannot show the pane is this session’s is not its own', () => {
  // No foreground pid in the read (a failed or partial process read).
  expect(ownership({ child: { pid: 5315 } }, 5315)).toBe(false)
  expect(ownership(undefined, 5315)).toBe(false)
  expect(ownership({ foreground: { pid: '5315' } }, 5315)).toBe(false)
  // No usable pid for this Claude (the engine gave none).
  expect(ownership(proc(5315, 'claude'), undefined)).toBe(false)
  expect(ownership(proc(5315, 'claude'), NaN)).toBe(false)
  expect(ownership(proc(5315, 'claude'), 0)).toBe(false)
})

test('jobOwns: a job directory is this session’s only when its path is a job dir and its state names the session', () => {
  const sid = '04afd162-5869-4311-a214-82882d301d42'
  const state = JSON.stringify({ state: 'running', sessionId: sid, cwd: '/w' })
  expect(jobOwns('/Users/u/.claude/jobs/04afd162', state, sid)).toBe(true)
  expect(jobOwns('/Users/u/.claude/jobs/04afd162/', state, sid)).toBe(true)
  // A `claude -p` or tool shell inside the job inherits CLAUDE_JOB_DIR but is another session.
  expect(jobOwns('/Users/u/.claude/jobs/04afd162', state, 'ffffffff-0000-0000-0000-000000000000')).toBe(false)
  // Not a job directory: relative, wrong parent, not 8 lowercase hex.
  expect(jobOwns('jobs/04afd162', state, sid)).toBe(false)
  expect(jobOwns('/Users/u/.claude/tmp/04afd162', state, sid)).toBe(false)
  expect(jobOwns('/Users/u/.claude/jobs/04AFD162', state, sid)).toBe(false)
  expect(jobOwns('/Users/u/.claude/jobs/04afd16', state, sid)).toBe(false)
  // A state that does not parse or names no session.
  expect(jobOwns('/Users/u/.claude/jobs/04afd162', '{', sid)).toBe(false)
  expect(jobOwns('/Users/u/.claude/jobs/04afd162', JSON.stringify({ state: 'running' }), sid)).toBe(false)
  expect(jobOwns('/Users/u/.claude/jobs/04afd162', JSON.stringify({ sessionId: '' }), '')).toBe(false)
})

const layout = {
  session_id: 'session:1',
  active_window_id: 'window:a',
  windows: [
    { window_id: 'window:a', focused_block_id: 'block:a1', layers: [{ blocks: [{ block_id: 'block:a1' }, { block_id: 'block:a2' }] }] },
    { window_id: 'window:b', focused_block_id: 'block:b1', layers: [{ blocks: [{ block_id: 'block:b1' }] }, { blocks: [{ block_id: 'block:b2' }] }] },
  ],
}

test('runsClaude: reads argv0, by basename, not the versioned name; no argv0 or an empty name is unknown', () => {
  expect(runsClaude(proc(1, 'claude'))).toBe(true)
  expect(runsClaude(proc(1, '/Users/u/.local/bin/claude'))).toBe(true)
  expect(runsClaude(proc(1, '-zsh'))).toBe(false)
  expect(runsClaude({ foreground: { pid: 1, name: 'claude' } })).toBe(undefined)
  expect(runsClaude({ child: { pid: 1, argv0: 'claude' } })).toBe(undefined)
  expect(runsClaude(null)).toBe(undefined)
  // An argv0 whose basename is empty names no program.
  expect(runsClaude(proc(1, ''))).toBe(undefined)
  expect(runsClaude(proc(1, '/usr/bin/'))).toBe(undefined)
})

test('appSessionIds: sessions of this Mac’s connected Rex app, each once; CLI, lost, other-device clients and missing fields are skipped', () => {
  const clients = {
    clients: [
      { client_id: 'client:a', principal: { pid: 1 }, connection_state: 'connected' },
      { client_id: 'client:b', info: { kind: 'app', platform: 'macos', name: 'Rex' }, principal: { kind: 'peer', transport: 'unix', pid: 22454 }, connection_state: 'connected', session_ids: ['session:1', 'session:2'] },
      { client_id: 'client:c', info: { kind: 'cli', platform: 'macos', name: 'rex' }, principal: { transport: 'unix' }, connection_state: 'connected', session_ids: ['session:3'] },
      { client_id: 'client:d', info: { kind: 'app', platform: 'macos' }, principal: { transport: 'unix' }, connection_state: 'connected', session_ids: ['session:2', 7] },
      { client_id: 'client:e', info: { kind: 'app', platform: 'macos' }, principal: { transport: 'unix' }, connection_state: 'connected' },
      // Another Mac's Rex app reaching this server over the network: macOS, but not a local peer.
      { client_id: 'client:j', info: { kind: 'app', platform: 'macos', name: 'Rex' }, principal: { kind: 'peer', transport: 'tailscale' }, connection_state: 'connected', session_ids: ['session:8'] },
      // A macOS app whose principal does not say its transport is not known to be local.
      { client_id: 'client:k', info: { kind: 'app', platform: 'macos' }, connection_state: 'connected', session_ids: ['session:9'] },
      // An app Rex keeps for a while after losing its connection is not a destination.
      { client_id: 'client:f', info: { kind: 'app', platform: 'macos' }, principal: { transport: 'unix' }, connection_state: 'lost', session_ids: ['session:4'] },
      { client_id: 'client:g', info: { kind: 'app', platform: 'macos' }, principal: { transport: 'unix' }, session_ids: ['session:5'] },
      // The Rex iPhone app (observed live: platform 'ios', over tailscale): its focus is not this Mac's.
      { client_id: 'client:h', info: { kind: 'app', platform: 'ios', name: 'Rex' }, connection_state: 'connected', session_ids: ['session:6'] },
      // An app that does not say its platform is not known to be this Mac's.
      { client_id: 'client:i', info: { kind: 'app' }, connection_state: 'connected', session_ids: ['session:7'] },
    ],
  }
  expect(appSessionIds(clients)).toEqual(['session:1', 'session:2'])
  expect(appSessionIds({})).toEqual([])
  expect(appSessionIds('oops')).toEqual([])
})

test('focusedBlock: the active window’s focused block', () => {
  expect(focusedBlock(layout)).toBe('block:a1')
  expect(focusedBlock({ ...layout, active_window_id: 'window:b' })).toBe('block:b1')
  expect(focusedBlock({ ...layout, active_window_id: 'window:z' })).toBe(undefined)
  expect(focusedBlock({ windows: layout.windows })).toBe(undefined)
  expect(focusedBlock({ active_window_id: 'window:a', windows: [{ window_id: 'window:a' }] })).toBe(undefined)
  expect(focusedBlock(undefined)).toBe(undefined)
})

test('isRexFront: matches the Rex bundle id in lsappinfo output', () => {
  expect(isRexFront('"Rex" ASN:0x0-0x75e95e2:\n    bundleID="com.superlogical.rex"\n')).toBe(true)
  expect(isRexFront('"Safari" ASN:0x0-0x1:\n    bundleID="com.apple.Safari"\n')).toBe(false)
  expect(isRexFront('')).toBe(false)
})

test('frontApp: tells Rex in front, another app in front, and no lsappinfo apart', () => {
  expect(frontApp('"Rex" ASN:0x0-0x75e95e2:\n    bundleID="com.superlogical.rex"\n')).toBe('rex')
  expect(frontApp('"Google Chrome" ASN:0x0-0x2:\n    bundleID="com.google.Chrome"\n')).toBe('other')
  expect(frontApp('')).toBe('other')
  expect(frontApp(`${NO_LSAPPINFO}\n`)).toBe('unknown')
})

test('place: /fork goes beside the own pane, focused only while the user is there, else beside the viewer, focused', () => {
  const tail = ['-c', '/w', '--', 'claude', 'attach', 'x']
  const fork = { cmd: 'fork' } as const
  expect(place(fork, { own: { block: 'block:o', focus: true } }, tail)).toEqual(['split', '-b', 'block:o', ...tail])
  expect(place(fork, { own: { block: 'block:o', focus: false } }, tail)).toEqual(['split', '-b', 'block:o', '--focus=false', ...tail])
  expect(place(fork, { own: { block: 'block:o', focus: true }, viewer: 'block:v' }, tail)).toEqual(['split', '-b', 'block:o', ...tail])
  expect(place(fork, { viewer: 'block:v' }, tail)).toEqual(['split', '-b', 'block:v', ...tail])
  expect(place(fork, {}, tail)).toBe(undefined)
})

test('place: /branch never takes focus; beside the own pane, else the viewer it is given', () => {
  // Whether a viewer is searched for at all is the caller's (viewerAllowed); place only builds argv from the anchor.
  const tail = ['-c', '/w', '--', 'claude', '--resume', 'x']
  const typed = { cmd: 'branch', mode: 'foreground' } as const
  const other = { cmd: 'branch', mode: 'background' } as const
  expect(place(typed, { own: { block: 'block:o', focus: true } }, tail)).toEqual(['split', '-b', 'block:o', '--focus=false', ...tail])
  expect(place(typed, { viewer: 'block:v' }, tail)).toEqual(['split', '-b', 'block:v', '--focus=false', ...tail])
  expect(place(typed, {}, tail)).toBe(undefined)
  expect(place(other, { own: { block: 'block:o', focus: false } }, tail)).toEqual(['split', '-b', 'block:o', '--focus=false', ...tail])
  expect(place(other, {}, tail)).toBe(undefined)
  // Every /branch argv carries --focus=false, whatever the anchors and mode.
  const anchors = [
    { own: { block: 'block:o', focus: true } },
    { own: { block: 'block:o', focus: false } },
    { own: { block: 'block:o', focus: true }, viewer: 'block:v' },
    { viewer: 'block:v' },
    {},
  ]
  for (const c of [typed, other])
    for (const a of anchors) {
      const argv = place(c, a, tail)
      if (argv !== undefined) expect(argv.includes('--focus=false')).toBe(true)
    }
})

test('withHandled: records a fork id once, leaving the given list unchanged', () => {
  const a = withHandled([], '37473ad2')
  expect(a).toEqual(['37473ad2'])
  expect(withHandled(a, '37473ad2')).toEqual(['37473ad2'])
  expect(withHandled(a, 'deadbeef')).toEqual(['37473ad2', 'deadbeef'])
  expect(a).toEqual(['37473ad2'])
  // No list kept yet (the state was never written).
  expect(withHandled(undefined, '37473ad2')).toEqual(['37473ad2'])
})

test('socketBlocked: names a sandbox refusing the rex socket, and nothing else', () => {
  expect(socketBlocked('Error: dial unix /Users/u/Library/Application Support/rex/server.sock: connect: operation not permitted')).toBe(true)
  expect(socketBlocked('Error: dial unix …: connect: no such file or directory')).toBe(false)
  // An EPERM that is not the socket dial (a cwd the pane cannot enter) is not a sandbox on the socket.
  expect(socketBlocked('Error: chdir /private/x: operation not permitted')).toBe(false)
  expect(socketBlocked('operation not permitted')).toBe(false)
  expect(socketBlocked('')).toBe(false)
})

test('viewerAllowed: only a daemon-run session looks for its viewer, for /fork and a typed /branch', () => {
  const fork = { cmd: 'fork' } as const
  const typed = { cmd: 'branch', mode: 'foreground' } as const
  const other = { cmd: 'branch', mode: 'background' } as const
  expect(viewerAllowed(fork, true)).toBe(true)
  expect(viewerAllowed(typed, true)).toBe(true)
  expect(viewerAllowed(other, true)).toBe(false)
  // A session in another terminal or a `claude -p` run (no job directory naming it) never looks.
  for (const c of [fork, typed, other]) expect(viewerAllowed(c, false)).toBe(false)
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
  // Session A's foreground argv0 is empty: no program named, so B must not be chosen.
  expect(soleViewer(['session:a', 'session:b'], [{ block: 'block:a', proc: proc(2, '') }, { block: 'block:b', proc: claude }])).toBe(undefined)
})

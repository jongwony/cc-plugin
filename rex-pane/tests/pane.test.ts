import { expect, test } from 'claude-code/testing'
import {
  appSessionIds,
  focusedBlock,
  focusFor,
  forkRowCandidate,
  frontApp,
  HOLD,
  isRexFront,
  jobIdOf,
  mode,
  NO_LSAPPINFO,
  ownership,
  paneCommand,
  place,
  registryDaemon,
  runsClaude,
  socketBlocked,
  soleViewer,
  viewerAllowed,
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

test('jobIdOf: the job id of an absolute …/jobs/<8 lowercase hex> path, else undefined', () => {
  expect(jobIdOf('/Users/u/.claude/jobs/04afd162')).toBe('04afd162')
  expect(jobIdOf('/Users/u/.claude/jobs/04afd162/')).toBe('04afd162')
  expect(jobIdOf('jobs/04afd162')).toBe(undefined)
  expect(jobIdOf('/Users/u/.claude/tmp/04afd162')).toBe(undefined)
  expect(jobIdOf('/Users/u/.claude/jobs/04AFD162')).toBe(undefined)
  expect(jobIdOf('/Users/u/.claude/jobs/04afd16')).toBe(undefined)
})

test('registryDaemon: a daemon-run process by its own registry entry (pid, kind bg, the job CLAUDE_JOB_DIR names)', () => {
  // Shape measured on a Stint: ~/.claude/sessions/24130.json.
  const entry = (o: Record<string, unknown>) =>
    JSON.stringify({ pid: 24130, sessionId: '04afd162-5869-4311-a214-82882d301d42', kind: 'bg', jobId: '04afd162', ...o })
  const dir = '/Users/u/.claude/jobs/04afd162'
  expect(registryDaemon(entry({}), 24130, dir)).toBe(true)
  // The conversation id does not enter: a /branch that moved it leaves the verdict unchanged.
  expect(registryDaemon(entry({ sessionId: 'ffffffff-0000-0000-0000-000000000000' }), 24130, dir)).toBe(true)
  // An interactive session's entry, another job, another process, a bad path, a bad entry.
  expect(registryDaemon(entry({ kind: 'interactive' }), 24130, dir)).toBe(false)
  expect(registryDaemon(entry({ jobId: 'deadbeef' }), 24130, dir)).toBe(false)
  expect(registryDaemon(entry({}), 99999, dir)).toBe(false)
  expect(registryDaemon(entry({}), 24130, '/Users/u/.claude/tmp/04afd162')).toBe(false)
  expect(registryDaemon('{', 24130, dir)).toBe(false)
  expect(registryDaemon(JSON.stringify({ kind: 'bg', jobId: '04afd162' }), 24130, dir)).toBe(false)
})

test('paneCommand: claude runs through the fixed HOLD script in an interactive sh, its arguments as positional parameters', () => {
  // A session with CLAUDE_CONFIG_DIR: env sets it after the login shell, as one argument, so an export cannot win.
  expect(paneCommand(['attach', '37473ad2'], '/Users/u/.claude-alt')).toEqual([
    'env', '-u', 'ENV', 'CLAUDE_CONFIG_DIR=/Users/u/.claude-alt', 'sh', '-i', '-c', HOLD, 'sh', 'attach', '37473ad2',
  ])
  expect(paneCommand(['--resume', 'x'], '/a b/c')).toEqual([
    'env', '-u', 'ENV', 'CLAUDE_CONFIG_DIR=/a b/c', 'sh', '-i', '-c', HOLD, 'sh', '--resume', 'x',
  ])
  // A value with spaces stays one argv element.
  expect(paneCommand(['attach', 'x'], '/Library/Application Support/c').filter(a => a.startsWith('CLAUDE_CONFIG_DIR='))).toEqual([
    'CLAUDE_CONFIG_DIR=/Library/Application Support/c',
  ])
  // A session with no CLAUDE_CONFIG_DIR: the pane unsets it, so a login-shell export cannot switch the account.
  expect(paneCommand(['attach', '37473ad2'], undefined)).toEqual([
    'env', '-u', 'ENV', '-u', 'CLAUDE_CONFIG_DIR', 'sh', '-i', '-c', HOLD, 'sh', 'attach', '37473ad2',
  ])
  // An explicitly empty value is a set value, carried as such: only undefined unsets it.
  expect(paneCommand(['attach', '37473ad2'], '')).toEqual([
    'env', '-u', 'ENV', 'CLAUDE_CONFIG_DIR=', 'sh', '-i', '-c', HOLD, 'sh', 'attach', '37473ad2',
  ])
  // The script names no id: every id reaches claude as an argument, never as shell text.
  expect(HOLD.includes('37473ad2')).toBe(false)
  expect(HOLD.includes('claude "$@"')).toBe(true)
  expect(HOLD.startsWith('set -m;')).toBe(true)
  // A stopped claude is resumed outside any `while` loop (bash ends a loop when a job stops inside it), by a recursive
  // function; three instant re-stops in a row hold the pane; the hold message names every claude argument.
  expect(HOLD.includes('jobs')).toBe(false)
  expect(HOLD.includes('while')).toBe(false)
  expect(HOLD.includes('r() {')).toBe(true)
  expect(HOLD.includes('fg >/dev/null 2>&1')).toBe(true)
  expect(HOLD.includes('[ "$n" -ge 3 ]; then h=1')).toBe(true)
  expect(HOLD.includes('[ "$h" -eq 1 ] || [ "$e" -le 3 ]')).toBe(true)
  expect(HOLD.includes('[ "$c" -lt 128 ]')).toBe(true)
  expect(HOLD.includes('"$*" "$c"')).toBe(true)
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

test('place: beside the anchor, focused only when it says so', () => {
  const tail = ['-c', '/w', '--', 'claude', 'attach', 'x']
  expect(place({ block: 'block:o', focus: true }, tail)).toEqual(['split', '-b', 'block:o', ...tail])
  expect(place({ block: 'block:o', focus: false }, tail)).toEqual(['split', '-b', 'block:o', '--focus=false', ...tail])
})

test('focusFor: a /branch pane never takes focus; a /fork pane takes it exactly when the user is at the anchor', () => {
  for (const at of [true, false]) expect(focusFor('branch', at)).toBe(false)
  expect(focusFor('fork', true)).toBe(true)
  expect(focusFor('fork', false)).toBe(false)
  // Whatever the anchor, a /branch argv built from focusFor carries --focus=false.
  const tail = ['-c', '/w', '--', 'claude', '--resume', 'x']
  for (const block of ['block:o', 'block:v'])
    for (const at of [true, false])
      expect(place({ block, focus: focusFor('branch', at) }, tail)).toEqual(['split', '-b', block, '--focus=false', ...tail])
})

test('socketBlocked: names a sandbox refusing the rex socket, and nothing else', () => {
  expect(socketBlocked('Error: dial unix /Users/u/Library/Application Support/rex/server.sock: connect: operation not permitted')).toBe(true)
  expect(socketBlocked('Error: dial unix …: connect: no such file or directory')).toBe(false)
  // An EPERM that is not the socket dial (a cwd the pane cannot enter) is not a sandbox on the socket.
  expect(socketBlocked('Error: chdir /private/x: operation not permitted')).toBe(false)
  expect(socketBlocked('operation not permitted')).toBe(false)
  // A TCP dial (an inherited REX_SERVER) is not the sandboxed rex socket.
  expect(socketBlocked('Error: dial tcp 100.64.0.2:7777: connect: operation not permitted')).toBe(false)
  expect(socketBlocked('Error: connect: operation not permitted')).toBe(false)
  expect(socketBlocked('')).toBe(false)
})

test('forkRowCandidate: only a main-loop system local_command row (the door is the registration matcher)', () => {
  const row = { message: { type: 'system', name: 'local_command' } }
  expect(forkRowCandidate(row)).toBe(true)
  expect(forkRowCandidate({ ...row, agentId: 'a1' })).toBe(false)
  expect(forkRowCandidate({ ...row, message: { type: 'user', name: 'local_command' } })).toBe(false)
  expect(forkRowCandidate({ ...row, message: { type: 'system', name: 'other' } })).toBe(false)
  expect(forkRowCandidate({ ...row, message: { type: 'system' } })).toBe(false)
})

test('viewerAllowed: by the command alone — /fork and a typed /branch', () => {
  // Which sessions search for a viewer at all (daemon-run ones) is the caller's.
  expect(viewerAllowed({ cmd: 'fork' })).toBe(true)
  expect(viewerAllowed({ cmd: 'branch', mode: 'foreground' })).toBe(true)
  expect(viewerAllowed({ cmd: 'branch', mode: 'background' })).toBe(false)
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

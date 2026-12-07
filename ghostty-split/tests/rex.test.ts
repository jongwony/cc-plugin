import { expect, test } from 'claude-code/testing'
import {
  claudePids,
  frontBundle,
  isClaude,
  ownPane,
  type Ran,
  type Rex,
  REX_SH,
  route,
  rexSplit,
  viewerBlock,
} from '../hooks/rex.ts'

const ok = (value: unknown): Ran => ({ exitCode: 0, stdout: JSON.stringify(value), stderr: '' })

// A stub of the rex CLI: answers each call from `answer` and records every argv.
const stub = (answer: (args: readonly string[]) => Ran) => {
  const calls: string[][] = []
  const rex: Rex = async args => {
    calls.push([...args])
    return answer(args)
  }
  return { rex, calls }
}

const app = (sessions: string[], extra: Record<string, unknown> = {}) => ({
  client_id: `client:${sessions.join(',')}`,
  info: { kind: 'app', platform: 'macos', name: 'Rex' },
  principal: { kind: 'peer', transport: 'unix' },
  connection_state: 'connected',
  session_ids: sessions,
  ...extra,
})
const claudeProc = { foreground: { pid: 4242, name: '2.1.336', argv0: 'claude', path: '/Users/x/.local/share/claude/versions/2.1.336' } }
const zshProc = { foreground: { pid: 7, name: 'zsh', argv0: '-zsh', path: '/bin/zsh' } }

// A fleet of sessions on host `h1`, each with an active window whose focused block runs the given process; a block
// named in `other` is not a terminal, and one named in `remote` lives on host `h2`.
const fleet =
  (clients: unknown[], procs: Record<string, unknown>, other: string[] = [], remote: string[] = []) =>
  (args: readonly string[]): Ran => {
    if (args[0] === 'client') return ok({ clients })
    if (args[0] === 'whoami') return ok({ host_id: 'h1' })
    if (args[0] === 'session') {
      const s = args[2]
      return ok({ session_id: s, active_window_id: `w-${s}`, windows: [{ window_id: `w-other`, focused_block_id: 'b-other' }, { window_id: `w-${s}`, focused_block_id: `b-${s}` }] })
    }
    if (args[0] === 'block' && args[1] === 'inspect') {
      const b = args[2] ?? ''
      return ok({ block: { block_id: b, host_id: remote.includes(b) ? 'h2' : 'h1' }, api: { methods: other.includes(b) ? { open: {} } : { process: {}, write: {} } } })
    }
    if (args[0] === 'block' && args[1] === 'call') return ok(procs[args[args.indexOf('-b') + 1] ?? ''] ?? zshProc)
    return { exitCode: 2, stdout: '', stderr: `unexpected ${args.join(' ')}` }
  }

// rexFront stubs that record whether they were asked.
const front = (value: boolean) => {
  const asked = { n: 0 }
  return { asked, read: async () => (asked.n++, value) }
}

test('a Rex pane routes to its own block, and Rex frontmost is not read', async () => {
  const f = front(false)
  expect(await route({ program: 'rex', block: 'b1', term: 'xterm-256color' }, f.read)).toBe('rex-own')
  expect(await route({ program: 'rex', term: 'xterm-256color' }, f.read)).toBe('none')
  expect(f.asked.n).toBe(0)
})

test('a session in another terminal never reaches the Rex viewer rule', async () => {
  const f = front(true)
  for (const program of ['Apple_Terminal', 'iTerm.app', 'vscode', 'tmux'])
    expect(await route({ program, block: 'stale', term: 'xterm-256color' }, f.read)).toBe('none')
  expect(f.asked.n).toBe(0)
})

test('Ghostty candidates route to Ghostty; a Ghostty pane never reads Rex frontmost', async () => {
  const f = front(true)
  expect(await route({ program: 'ghostty', term: 'xterm-ghostty' }, f.read)).toBe('ghostty')
  expect(await route({ program: 'tmux', term: 'xterm-ghostty' }, f.read)).toBe('ghostty')
  expect(f.asked.n).toBe(0)
})

test('a background job takes the Rex viewer while Rex is frontmost, else Ghostty or nothing', async () => {
  const job = '/Users/x/.claude/jobs/abcd1234'
  expect(await route({ term: 'xterm-ghostty', job }, front(true).read)).toBe('rex-viewer')
  expect(await route({ term: 'xterm-256color', job }, front(true).read)).toBe('rex-viewer')
  expect(await route({ term: 'xterm-ghostty', job }, front(false).read)).toBe('ghostty')
  expect(await route({ term: 'xterm-256color', job }, front(false).read)).toBe('none')
  expect(await route({ program: '', term: 'xterm-256color', job }, front(false).read)).toBe('none')
})

test('a session with no TERM_PROGRAM that is not a background job (an SSH login) never reaches the Rex viewer', async () => {
  const f = front(true)
  expect(await route({ term: 'xterm-256color' }, f.read)).toBe('none')
  expect(await route({ term: 'xterm-ghostty' }, f.read)).toBe('ghostty')
  expect(f.asked.n).toBe(0)
})

test('a claude client is recognised by the first of script, argv0 and name', () => {
  expect(isClaude(claudeProc)).toBe(true)
  expect(isClaude({ foreground: { name: 'claude' } })).toBe(true)
  const versioned = '/Users/x/.local/share/claude/versions/2.1.336'
  expect(isClaude({ foreground: { name: '2.1.336', argv0: versioned, path: versioned } })).toBe(true)
  expect(isClaude({ foreground: { name: 'helper', argv0: 'helper', path: '/opt/claude/versions/tools/helper' } })).toBe(false)
  const npm = '/opt/homebrew/lib/node_modules/@anthropic-ai/claude-code/install.cjs'
  expect(isClaude({ foreground: { name: 'node', argv0: 'node', script: npm } })).toBe(false)
  expect(isClaude(zshProc)).toBe(false)
  expect(isClaude(null)).toBe(false)
})

test('the front app bundle id is read from lsappinfo output', () => {
  const out = '[ NULL ]  ASN:0x0-0x75e95e2: (in front) \n    bundleID="com.superlogical.rex"\n    bundle path=[ NULL ] \n'
  expect(frontBundle(out)).toBe('com.superlogical.rex')
  expect(frontBundle('"CFBundleIdentifier"="com.superlogical.rex"')).toBe('com.superlogical.rex')
  expect(frontBundle('')).toBe(undefined)
})

test('the own pane is REX_BLOCK only while its foreground process is this Claude', async () => {
  const { rex, calls } = stub(() => ok(claudeProc))
  expect(await ownPane(rex, 'b1', [4242, 100])).toBe(true)
  expect(await ownPane(rex, 'b1', [9999, 4242])).toBe(true)
  expect(calls[0]).toEqual(['block', 'call', '-b', 'b1', 'process'])
  expect(await ownPane(rex, 'b1', [9999, 100])).toBe(false)
  const gone = stub(() => ({ exitCode: 1, stdout: '', stderr: 'Error: block not found' }))
  await expect(ownPane(gone.rex, 'b1', [4242])).rejects.toThrow('Error: block not found')
})

test("this Claude's candidate pids are read from the shell's parent and grandparent", () => {
  expect(claudePids('85447 25849\n')).toEqual([85447, 25849])
  expect(claudePids('85447   1\n')).toEqual([85447])
  expect(() => claudePids('')).toThrow("could not read this Claude's pid")
})

test('the viewer is the focused block of the active window, named with its session, when it runs claude', async () => {
  const { rex, calls } = stub(fleet([app(['s1'])], { 'b-s1': claudeProc }))
  expect(await viewerBlock(rex)).toEqual({ block: 'b-s1', session: 's1' })
  expect(calls).toEqual([
    ['client', 'ls', '--json'],
    ['session', 'inspect', 's1', '--json'],
    ['block', 'inspect', 'b-s1', '-s', 's1', '--json'],
    ['whoami', '--json'],
    ['block', 'call', '-s', 's1', '-b', 'b-s1', 'process'],
  ])
})

test('a focused block that is not a terminal is no viewer, and its process is not asked', async () => {
  const { rex, calls } = stub(fleet([app(['s1'])], {}, ['b-s1']))
  expect(await viewerBlock(rex)).toBe(undefined)
  expect(calls.some(c => c[1] === 'call')).toBe(false)
})

test('a focused block on another host is no viewer', async () => {
  const { rex, calls } = stub(fleet([app(['s1'])], { 'b-s1': claudeProc }, [], ['b-s1']))
  expect(await viewerBlock(rex)).toBe(undefined)
  expect(calls.some(c => c[1] === 'call')).toBe(false)
})

test('a lost client is not counted; an unfamiliar connection state is', async () => {
  const { rex } = stub(fleet([app(['s0'], { connection_state: 'lost' }), app(['s1'])], { 'b-s1': claudeProc }))
  expect(await viewerBlock(rex)).toEqual({ block: 'b-s1', session: 's1' })
  const odd = stub(fleet([app(['s1'], { connection_state: 'reconnecting' })], { 'b-s1': claudeProc }))
  expect(await viewerBlock(odd.rex)).toEqual({ block: 'b-s1', session: 's1' })
})

test('two Rex app clients on this Mac leave the viewer ambiguous, even if only one is attached', async () => {
  const { rex, calls } = stub(fleet([app([]), app(['s1'])], { 'b-s1': claudeProc }))
  expect(await viewerBlock(rex)).toBe(undefined)
  expect(calls).toEqual([['client', 'ls', '--json']])
})

test('a missing host id or active window id is no viewer', async () => {
  const answer = fleet([app(['s1'])], { 'b-s1': claudeProc })
  const noHost = stub(args => {
    if (args[0] === 'whoami') return ok({})
    if (args[0] === 'block' && args[1] === 'inspect') return ok({ block: {}, api: { methods: { process: {} } } })
    return answer(args)
  })
  expect(await viewerBlock(noHost.rex)).toBe(undefined)
  const noActive = stub(args => (args[0] === 'session' ? ok({ windows: [{ focused_block_id: 'b-s1' }] }) : answer(args)))
  expect(await viewerBlock(noActive.rex)).toBe(undefined)
})

test('a client list that is not an array throws naming rex; a null list is empty', async () => {
  const { rex } = stub(() => ok({ clients: 'x' }))
  await expect(viewerBlock(rex)).rejects.toThrow('rex client ls returned unexpected output')
  const empty = stub(() => ok({ clients: [app([], { session_ids: null })] }))
  expect(await viewerBlock(empty.rex)).toBe(undefined)
})

test('no viewer when the focused block runs something else', async () => {
  const { rex } = stub(fleet([app(['s1'])], { 'b-s1': zshProc }))
  expect(await viewerBlock(rex)).toBe(undefined)
})

test('no viewer when the app is attached to several sessions, even with one claude focused among them', async () => {
  const { rex, calls } = stub(fleet([app(['s1', 's2'])], { 'b-s2': claudeProc }))
  expect(await viewerBlock(rex)).toBe(undefined)
  expect(calls).toEqual([['client', 'ls', '--json']])
})

test('a failed process lookup throws rather than leaving the viewer silently unknown', async () => {
  const answer = fleet([app(['s1'])], {})
  const { rex } = stub(args => (args[0] === 'block' && args[1] === 'call' ? { exitCode: 1, stdout: '', stderr: 'Error: timed out' } : answer(args)))
  await expect(viewerBlock(rex)).rejects.toThrow('Error: timed out')
})

test('only a local macOS app client counts: the CLI, a remote app and an iOS app are left out', async () => {
  const clients = [
    { info: { kind: 'cli', platform: 'macos' }, principal: { transport: 'unix' }, session_ids: ['s1'] },
    app(['s2'], { principal: { kind: 'peer', transport: 'tailscale' } }),
    app(['s3'], { info: { kind: 'app', platform: 'ios' } }),
  ]
  const { rex, calls } = stub(fleet(clients, { 'b-s1': claudeProc, 'b-s2': claudeProc, 'b-s3': claudeProc }))
  expect(await viewerBlock(rex)).toBe(undefined)
  expect(calls).toEqual([['client', 'ls', '--json']])
})

test('output that is not a JSON object throws naming rex', async () => {
  for (const stdout of ['', 'null', '[]']) {
    const { rex } = stub(() => ({ exitCode: 0, stdout, stderr: '' }))
    await expect(viewerBlock(rex)).rejects.toThrow('rex client ls returned unexpected output')
  }
})

test('a failed client listing throws with rex stderr', async () => {
  const { rex } = stub(() => ({ exitCode: 1, stdout: '', stderr: 'Error: connecting to Rex server' }))
  await expect(viewerBlock(rex)).rejects.toThrow('Error: connecting to Rex server')
})

test('/branch: a left split that keeps focus, then the command typed into its shell', async () => {
  const { rex, calls } = stub(args => (args[0] === 'split' ? ok({ anchor_id: 'b-anchor', block_ids: ['b-new'] }) : ok(null)))
  await rexSplit(rex, { block: 'b-anchor' }, '/repo', 'left', 'claude --resume abc', true)
  expect(calls).toEqual([
    ['split', '-b', 'b-anchor', '--split=left', '-c', '/repo', '--json', '--focus=false'],
    ['send', '-b', 'b-new', 'claude --resume abc'],
    ['send-key', '-b', 'b-new', 'enter'],
  ])
})

test('/fork: a right split, unfocused until the command is typed, then focused', async () => {
  const { rex, calls } = stub(args => (args[0] === 'split' ? ok({ anchor_id: 'b-anchor', block_ids: ['b-new'] }) : ok(null)))
  await rexSplit(rex, { block: 'b-anchor' }, '/repo', 'right', 'claude attach 37473ad2', false)
  expect(calls).toEqual([
    ['split', '-b', 'b-anchor', '--split=right', '-c', '/repo', '--json', '--focus=false'],
    ['send', '-b', 'b-new', 'claude attach 37473ad2'],
    ['send-key', '-b', 'b-new', 'enter'],
    ['focus', 'b-new'],
  ])
})

test('a viewer target names its session on every call', async () => {
  const { rex, calls } = stub(args => (args[0] === 'split' ? ok({ block_ids: ['b-new'] }) : ok(null)))
  await rexSplit(rex, { block: 'b-v', session: 's1' }, '/repo', 'right', 'claude attach 37473ad2', false)
  expect(calls).toEqual([
    ['split', '-s', 's1', '-b', 'b-v', '--split=right', '-c', '/repo', '--json', '--focus=false'],
    ['send', '-s', 's1', '-b', 'b-new', 'claude attach 37473ad2'],
    ['send-key', '-s', 's1', '-b', 'b-new', 'enter'],
    ['focus', '-s', 's1', 'b-new'],
  ])
})

test('a split result without a block array types nothing', async () => {
  const { rex, calls } = stub(args => (args[0] === 'split' ? ok({ block_ids: 'block:abc' }) : ok(null)))
  await expect(rexSplit(rex, { block: 'b-anchor' }, '/repo', 'right', 'claude attach x', false)).rejects.toThrow('rex split returned no block')
  expect(calls.length).toBe(1)
})

test('a step that fails, by exit code or by a rejected run, names the step and the pane', async () => {
  const exit = stub(args => (args[0] === 'split' ? ok({ block_ids: ['b-new'] }) : { exitCode: 1, stdout: '', stderr: 'Error: x' }))
  await expect(rexSplit(exit.rex, { block: 'a' }, '/repo', 'right', 'c', false)).rejects.toThrow('Error: x (rex send; new pane b-new left open)')
  const rejecting: Rex = async args => {
    if (args[0] === 'split') return ok({ block_ids: ['b-new'] })
    throw new Error('spawn failed')
  }
  await expect(rexSplit(rejecting, { block: 'a' }, '/repo', 'right', 'c', false)).rejects.toThrow('spawn failed (rex send; new pane b-new left open)')
  const focus = stub(args =>
    args[0] === 'split' ? ok({ block_ids: ['b-new'] }) : args[0] === 'focus' ? { exitCode: 1, stdout: '', stderr: 'Error: y' } : ok(null),
  )
  await expect(rexSplit(focus.rex, { block: 'a' }, '/repo', 'right', 'c', false)).rejects.toThrow('Error: y (rex focus; the command is running in new pane b-new)')
})

test('a failed split throws and types nothing', async () => {
  const { rex, calls } = stub(() => ({ exitCode: 1, stdout: '', stderr: 'Error: block not found' }))
  await expect(rexSplit(rex, { block: 'gone' }, '/repo', 'right', 'claude attach x', false)).rejects.toThrow('Error: block not found')
  expect(calls.length).toBe(1)
})

test('the rex wrapper reaches only the local server and never starts a stopped one', () => {
  expect(REX_SH.startsWith('unset REX_SERVER; ')).toBe(true)
  expect(REX_SH).toContain('exec "$r" --autostart=false "$@"')
})

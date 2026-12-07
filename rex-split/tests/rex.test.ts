import { expect, test } from 'claude-code/testing'
import {
  ancestors,
  frontBundle,
  isClaude,
  ownPane,
  ownSplit,
  type Ran,
  type Rex,
  REX_LOCAL_SH,
  REX_SH,
  route,
  viewerSplit,
} from '../hooks/rex.ts'

const ok = (value: unknown): Ran => ({ exitCode: 0, stdout: JSON.stringify(value), stderr: '' })
const fail = (stderr: string): Ran => ({ exitCode: 1, stdout: '', stderr })

// A stub of the rex CLI: answers each call from `answer` and records every argv.
const stub = (answer: (args: readonly string[]) => Ran) => {
  const calls: string[][] = []
  const rex: Rex = async args => {
    calls.push([...args])
    return answer(args)
  }
  return { rex, calls }
}

// rexFront stubs that record whether they were asked.
const front = (value: boolean) => {
  const asked = { n: 0 }
  return { asked, read: async () => (asked.n++, value) }
}

const claudeProc = { foreground: { pid: 4242, name: '2.1.336', argv0: 'claude' } }

test('a Rex pane routes to its own pane; Rex frontmost is not read', async () => {
  const f = front(true)
  expect(await route({ program: 'rex', block: 'b1' }, f.read)).toBe('own')
  expect(await route({ program: 'rex' }, f.read)).toBe('none')
  expect(f.asked.n).toBe(0)
})

test('a session in another terminal, or a foreground one with no terminal (an SSH login), is untouched', async () => {
  const f = front(true)
  for (const program of ['Apple_Terminal', 'iTerm.app', 'vscode', 'tmux'])
    expect(await route({ program, block: 'stale', job: '/jobs/x' }, f.read)).toBe('none')
  expect(await route({}, f.read)).toBe('none')
  expect(f.asked.n).toBe(0)
})

test('a background job takes the viewer route only while Rex is frontmost', async () => {
  expect(await route({ job: '/jobs/x' }, front(true).read)).toBe('viewer')
  expect(await route({ job: '/jobs/x' }, front(false).read)).toBe('none')
})

test('a claude client is recognised by the first of script, argv0 and name', () => {
  expect(isClaude(claudeProc)).toBe(true)
  expect(isClaude({ foreground: { name: 'claude' } })).toBe(true)
  const versioned = '/Users/x/.local/share/claude/versions/2.1.336'
  expect(isClaude({ foreground: { name: '2.1.336', argv0: versioned } })).toBe(true)
  expect(isClaude({ foreground: { name: 'helper', argv0: 'helper', path: '/opt/claude/versions/tools/helper' } })).toBe(false)
  expect(isClaude({ foreground: { name: 'nvim', argv0: 'nvim' } })).toBe(false)
  expect(isClaude(null)).toBe(false)
})

test('the front app bundle id is read from lsappinfo output', () => {
  expect(frontBundle('[ NULL ]  ASN:0x0-0x1: (in front) \n    bundleID="com.superlogical.rex"\n')).toBe('com.superlogical.rex')
  expect(frontBundle('"CFBundleIdentifier"="com.superlogical.rex"')).toBe('com.superlogical.rex')
  expect(frontBundle('')).toBe(undefined)
})

test("this Claude's ancestry is read one pid per line; a failed lookup throws", () => {
  expect(ancestors({ exitCode: 0, stdout: '33077\n25849\n25838\n', stderr: '' })).toEqual([33077, 25849, 25838])
  expect(() => ancestors({ exitCode: 1, stdout: '33077\n', stderr: 'ps: Operation not permitted' })).toThrow('process ancestry')
  expect(() => ancestors({ exitCode: 0, stdout: '', stderr: '' })).toThrow('process ancestry')
})

test('REX_BLOCK is the own pane only while its foreground is a claude this Claude runs as or under', async () => {
  const { rex, calls } = stub(() => ok(claudeProc))
  expect(await ownPane(rex, 'b1', [9001, 4242, 100])).toBe(true)
  expect(calls[0]).toEqual(['block', 'call', '-b', 'b1', 'process'])
  expect(await ownPane(rex, 'b1', [9001, 100])).toBe(false)
  const wrapper = stub(() => ok({ foreground: { pid: 100, argv0: 'wrapper' } }))
  expect(await ownPane(wrapper.rex, 'b1', [4242, 100])).toBe(false)
  await expect(ownPane(stub(() => fail('Error: block not found')).rex, 'b1', [4242])).rejects.toThrow('Error: block not found')
})

test('own split: unfocused, the command typed, then focused unless focus is kept', async () => {
  const answer = (args: readonly string[]) => (args[0] === 'split' ? ok({ anchor_id: 'b1', block_ids: ['b-new'] }) : ok(null))
  const fork = stub(answer)
  await ownSplit(fork.rex, 'b1', '/repo', 'right', 'claude attach 37473ad2', false)
  expect(fork.calls).toEqual([
    ['split', '-b', 'b1', '--split=right', '-c', '/repo', '--json', '--focus=false'],
    ['send', '-b', 'b-new', 'claude attach 37473ad2'],
    ['send-key', '-b', 'b-new', 'enter'],
    ['focus', 'b-new'],
  ])
  const branch = stub(answer)
  await ownSplit(branch.rex, 'b1', '/repo', 'left', 'claude --resume abc', true)
  expect(branch.calls.map(c => c[0])).toEqual(['split', 'send', 'send-key'])
})

test('own split failures: none typed when the split fails or its result is unreadable; a later step names the pane', async () => {
  const gone = stub(() => fail('Error: block not found'))
  await expect(ownSplit(gone.rex, 'b1', '/r', 'right', 'c', false)).rejects.toThrow('Error: block not found')
  expect(gone.calls.length).toBe(1)
  const odd = stub(() => ok({ block_ids: 'block:abc' }))
  await expect(ownSplit(odd.rex, 'b1', '/r', 'right', 'c', false)).rejects.toThrow('a new pane may be open')
  expect(odd.calls.length).toBe(1)
  const late = stub(args => (args[0] === 'split' ? ok({ block_ids: ['b-new'] }) : fail('Error: x')))
  await expect(ownSplit(late.rex, 'b1', '/r', 'right', 'c', false)).rejects.toThrow('Error: x (rex send; new pane b-new)')
  const rejecting: Rex = async args => {
    if (args[0] === 'split') return ok({ block_ids: ['b-new'] })
    throw new Error('spawn failed')
  }
  await expect(ownSplit(rejecting, 'b1', '/r', 'right', 'c', false)).rejects.toThrow('spawn failed (rex send; new pane b-new)')
})

// A Rex server with this Mac's app client `c1` (plus `extra` clients) showing window w1 of session s1, whose focused
// pane b1 runs `anchor`; a client split adds `newBlocks` and focuses the first, and pane.focus returns focus to b1
// unless `stuck`.
const server = (o: { extra?: unknown[]; newBlocks?: string[]; anchor?: unknown; stuck?: boolean } = {}) => {
  const { extra = [], newBlocks = ['b-new'], anchor = claudeProc, stuck = false } = o
  let focused = 'b1'
  let split = false
  return (args: readonly string[]): Ran => {
    const a = args[0] === '-C' ? args.slice(2) : args
    if (a[0] === 'client')
      return ok({ clients: [{ client_id: 'c1', info: { kind: 'app', platform: 'macos' }, principal: { transport: 'unix' }, connection_state: 'connected' }, ...extra] })
    if (a[0] === 'block' && a[1] === 'ls') return { exitCode: 0, stdout: ['b1', ...(split ? newBlocks : [])].join('\n') + '\n', stderr: '' }
    if (a[0] === 'do' && a[1] === 'pane.split') return (split = true), (focused = newBlocks[0] ?? 'b1'), { exitCode: 0, stdout: 'null', stderr: '' }
    if (a[0] === 'do' && a[1] === 'pane.focus') return stuck || (focused = 'b1'), { exitCode: 0, stdout: 'null', stderr: '' }
    if (a[0] === 'block' && a[1] === 'inspect') return ok({ session_id: 's1', block: { block_id: a[2], window_id: 'w1' } })
    if (a[0] === 'session') return ok({ active_window_id: 'w1', windows: [{ window_id: 'w1', focused_block_id: focused }] })
    if (a[0] === 'block' && a[1] === 'call') return ok(anchor)
    return ok(null)
  }
}

test('viewer split: the app splits its focused claude pane, focus returns, the command is typed with a cd, then focus moves', async () => {
  const { rex, calls } = stub(server())
  await viewerSplit(rex, "/re po's", 'right', 'claude attach 37473ad2', false)
  expect(calls).toEqual([
    ['client', 'ls', '--json'],
    ['block', 'ls', '-A', '-q'],
    ['-C', 'c1', 'do', 'pane.split', 'direction=right'],
    ['block', 'ls', '-A', '-q'],
    ['block', 'inspect', 'b-new', '--json'],
    ['session', 'inspect', 's1', '--json'],
    ['-C', 'c1', 'do', 'pane.focus', 'direction=left'],
    ['session', 'inspect', 's1', '--json'],
    ['block', 'call', '-s', 's1', '-b', 'b1', 'process'],
    ['send', '-s', 's1', '-b', 'b-new', `cd '/re po'\\''s' && claude attach 37473ad2`],
    ['send-key', '-s', 's1', '-b', 'b-new', 'enter'],
    ['focus', '-s', 's1', 'b-new'],
  ])
})

test('viewer split for /branch goes left and keeps focus on the original pane', async () => {
  const { rex, calls } = stub(server())
  await viewerSplit(rex, '/repo', 'left', 'claude --resume abc', true)
  expect(calls[2]).toEqual(['-C', 'c1', 'do', 'pane.split', 'direction=left'])
  expect(calls[6]).toEqual(['-C', 'c1', 'do', 'pane.focus', 'direction=right'])
  expect(calls.some(c => c[0] === 'focus')).toBe(false)
})

test('a viewer split beside a pane that is not running claude closes the new pane and types nothing', async () => {
  const { rex, calls } = stub(server({ anchor: { foreground: { pid: 7, argv0: 'nvim' } } }))
  await viewerSplit(rex, '/r', 'right', 'c', false)
  expect(calls.at(-1)).toEqual(['block', 'close', '-s', 's1', 'b-new'])
  expect(calls.some(c => c[0] === 'send')).toBe(false)
})

test('a new block that is not the focused one, or a focus that does not return, types nothing and names the pane', async () => {
  const answer = server()
  const elsewhere = stub(args => (args[0] === 'session' && !args.includes('stop') ? ok({ windows: [{ window_id: 'w1', focused_block_id: 'b1' }] }) : answer(args)))
  await expect(viewerSplit(elsewhere.rex, '/r', 'right', 'c', false)).rejects.toThrow('the new pane is not the one focused (new pane b-new)')
  const stuck = stub(server({ stuck: true }))
  await expect(viewerSplit(stuck.rex, '/r', 'right', 'c', false)).rejects.toThrow('focus did not return')
  for (const s of [elsewhere, stuck]) expect(s.calls.some(c => c[0] === 'send')).toBe(false)
  const answer2 = server()
  const lost = stub(args => (args[0] === 'block' && args[1] === 'inspect' ? fail('Error: timed out') : answer2(args)))
  await expect(viewerSplit(lost.rex, '/r', 'right', 'c', false)).rejects.toThrow('Error: timed out (new pane b-new)')
})

test('no viewer split unless exactly one Rex app on this Mac is connected', async () => {
  const phone = { client_id: 'c2', info: { kind: 'app', platform: 'ios' }, principal: { transport: 'tailscale' } }
  const lost = { client_id: 'c3', info: { kind: 'app', platform: 'macos' }, principal: { transport: 'unix' }, connection_state: 'lost' }
  const counted = stub(server({ extra: [phone, lost] }))
  await viewerSplit(counted.rex, '/r', 'right', 'c', false)
  expect(counted.calls.some(c => c[3] === 'pane.split')).toBe(true)
  const second = { client_id: 'c4', info: { kind: 'app', platform: 'macos' }, principal: { transport: 'unix' } }
  const two = stub(server({ extra: [second] }))
  await viewerSplit(two.rex, '/r', 'right', 'c', false)
  expect(two.calls).toEqual([['client', 'ls', '--json']])
})

test('a viewer split whose new pane cannot be told apart, or that the app refuses, types nothing', async () => {
  const none = stub(server({ newBlocks: [] }))
  await expect(viewerSplit(none.rex, '/r', 'right', 'c', false)).rejects.toThrow('could not be told apart')
  const twoNew = stub(server({ newBlocks: ['b-x', 'b-y'] }))
  await expect(viewerSplit(twoNew.rex, '/r', 'right', 'c', false)).rejects.toThrow('could not be told apart')
  const answer = server()
  const refused = stub(args => (args[2] === 'do' ? fail('Error: remote control is off') : answer(args)))
  await expect(viewerSplit(refused.rex, '/r', 'right', 'c', false)).rejects.toThrow('remote control is off')
  for (const s of [none, twoNew, refused]) expect(s.calls.some(c => c[0] === 'send')).toBe(false)
})

test('rex output that is not a JSON object, or truncated, throws naming rex', async () => {
  for (const stdout of ['', 'null', '[]']) {
    await expect(viewerSplit(stub(() => ({ exitCode: 0, stdout, stderr: '' })).rex, '/r', 'right', 'c', false)).rejects.toThrow(
      'rex client ls returned unexpected output',
    )
  }
  const cut = stub(() => ({ ...ok({ clients: [] }), isStdoutTruncated: true }))
  await expect(viewerSplit(cut.rex, '/r', 'right', 'c', false)).rejects.toThrow('rex client ls output was truncated')
})

test('the rex wrapper never starts a stopped server; the local one ignores REX_SERVER', () => {
  expect(REX_SH).toContain('exec "$r" --autostart=false "$@"')
  expect(REX_SH).not.toContain('REX_SERVER')
  expect(REX_LOCAL_SH.startsWith('unset REX_SERVER; ')).toBe(true)
})

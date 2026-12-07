import { expect, test } from 'claude-code/testing'
import {
  ancestors,
  isClaude,
  namesSession,
  onAccount,
  ownPane,
  type Ran,
  type Rex,
  REX_LOCAL_SH,
  REX_SH,
  rexSplit,
  route,
  viewerBlock,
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

const claudeProc = { foreground: { pid: 4242, name: '2.1.336', argv0: 'claude' } }

test('a Rex pane routes to its own pane, a background job to its viewer, anything else nowhere', () => {
  expect(route({ program: 'rex', block: 'b1' })).toBe('own')
  expect(route({ program: 'rex' })).toBe('none')
  expect(route({ job: '/jobs/x' })).toBe('viewer')
  for (const program of ['Apple_Terminal', 'iTerm.app', 'vscode', 'tmux']) expect(route({ program, block: 'b', job: '/jobs/x' })).toBe('none')
  expect(route({})).toBe('none')
})

test('a claude client is recognised by the first of script, argv0 and name', () => {
  expect(isClaude(claudeProc)).toBe(true)
  expect(isClaude({ foreground: { name: 'claude' } })).toBe(true)
  expect(isClaude({ foreground: { argv0: '/Users/x/.local/share/claude/versions/2.1.336' } })).toBe(true)
  expect(isClaude({ foreground: { name: 'helper', argv0: 'helper', path: '/opt/claude/versions/tools/helper' } })).toBe(false)
  expect(isClaude({ foreground: { argv0: 'nvim' } })).toBe(false)
  expect(isClaude(null)).toBe(false)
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
  expect(await ownPane(stub(() => ok({ foreground: { pid: 100, argv0: 'wrapper' } })).rex, 'b1', [4242, 100])).toBe(false)
  await expect(ownPane(stub(() => fail('Error: block not found')).rex, 'b1', [4242])).rejects.toThrow('Error: block not found')
})

// A Rex server on host h1 with blocks `blocks`: each [id, host, terminal, foreground, command line].
type Block = [string, string, boolean, unknown, string]
const server = (blocks: Block[]) => {
  const args = new Map<number, string>()
  blocks.forEach(([, , , fg, line]) => args.set((fg as { foreground?: { pid?: number } })?.foreground?.pid ?? -1, line))
  const answer = (a: readonly string[]): Ran => {
    if (a[0] === 'whoami') return ok({ host_id: 'h1' })
    if (a[0] === 'block' && a[1] === 'ls') return { exitCode: 0, stdout: blocks.map(b => b[0]).join('\n') + '\n', stderr: '' }
    const b = blocks.find(x => x[0] === (a[1] === 'inspect' ? a[2] : a[a.indexOf('-b') + 1]))
    if (a[0] === 'block' && a[1] === 'inspect') return ok({ session_id: 's1', block: { host_id: b?.[1] }, api: { methods: b?.[2] ? { process: {} } : {} } })
    if (a[0] === 'block' && a[1] === 'call') return ok(b?.[3])
    return ok(null)
  }
  return { answer, argsOf: async (pid: number) => args.get(pid) ?? '' }
}
const fg = (pid: number, argv0 = 'claude') => ({ foreground: { pid, argv0 } })

test('the viewer is the one local terminal block whose claude names this session', async () => {
  const s = server([
    ['b-shell', 'h1', true, fg(1, '-zsh'), '-zsh'],
    ['b-agents', 'h1', true, fg(2), 'claude agents'],
    ['b-other', 'h1', true, fg(3), 'claude attach 11111111'],
    ['b-view', 'h1', true, fg(4), 'claude attach abcd1234'],
    ['b-remote', 'h2', true, fg(5), 'claude attach abcd1234'],
    ['b-panel', 'h1', false, fg(6), 'claude attach abcd1234'],
  ])
  const { rex, calls } = stub(s.answer)
  expect(await viewerBlock(rex, s.argsOf, ['abcd1234'])).toEqual({ block: 'b-view', session: 's1' })
  // b-view is asked twice: once in the scan, once more right before it is returned.
  expect(calls.filter(c => c[1] === 'call').map(c => c[c.length - 2])).toEqual(['b-shell', 'b-agents', 'b-other', 'b-view', 'b-view'])
})

test('only the operand of attach or --resume names the session', () => {
  expect(namesSession('claude attach abcd1234', ['abcd1234'])).toBe(true)
  expect(namesSession('claude --resume abcd1234-0000', ['abcd1234-0000'])).toBe(true)
  expect(namesSession('claude -r abcd1234', ['abcd1234'])).toBe(true)
  expect(namesSession('claude --resume=abcd1234', ['abcd1234'])).toBe(true)
  expect(namesSession('claude --name abcd1234', ['abcd1234'])).toBe(false)
  expect(namesSession('claude attach abcd12345', ['abcd1234'])).toBe(false)
  expect(namesSession('claude agents', ['abcd1234'])).toBe(false)
})

test('a block that fails a lookup is passed over; a viewer that stops naming the session is not returned', async () => {
  const s = server([
    ['b-gone', 'h1', true, fg(9), 'claude attach abcd1234'],
    ['b-view', 'h1', true, fg(4), 'claude attach abcd1234'],
  ])
  const flaky = stub(a => (a[1] === 'inspect' && a[2] === 'b-gone' ? fail('Error: block not found') : s.answer(a)))
  expect(await viewerBlock(flaky.rex, s.argsOf, ['abcd1234'])).toEqual({ block: 'b-view', session: 's1' })
  let asked = 0
  const exits = async (pid: number) => (pid === 4 && ++asked > 1 ? '-zsh' : await s.argsOf(pid))
  const one = server([['b-view', 'h1', true, fg(4), 'claude attach abcd1234']])
  expect(await viewerBlock(stub(one.answer).rex, exits, ['abcd1234'])).toBe(undefined)
})

test('no viewer when none, or more than one, names this session', async () => {
  const none = server([['b-agents', 'h1', true, fg(2), 'claude agents']])
  expect(await viewerBlock(stub(none.answer).rex, none.argsOf, ['abcd1234'])).toBe(undefined)
  const two = server([
    ['b-a', 'h1', true, fg(4), 'claude attach abcd1234'],
    ['b-b', 'h1', true, fg(7), 'claude --resume abcd1234'],
  ])
  expect(await viewerBlock(stub(two.answer).rex, two.argsOf, ['abcd1234'])).toBe(undefined)
  const partial = server([['b-a', 'h1', true, fg(4), 'claude attach abcd12345']])
  expect(await viewerBlock(stub(partial.answer).rex, partial.argsOf, ['abcd1234'])).toBe(undefined)
})

test('a viewer lookup that cannot be sure finds nothing, without an error', async () => {
  expect(await viewerBlock(stub(a => (a[0] === 'whoami' ? ok({}) : ok(null))).rex, async () => '', ['x'])).toBe(undefined)
  const cut: Rex = async a => (a[0] === 'whoami' ? ok({ host_id: 'h1' }) : { exitCode: 0, stdout: 'b1\n', stderr: '', isStdoutTruncated: true })
  expect(await viewerBlock(cut, async () => '', ['x'])).toBe(undefined)
  for (const stdout of ['', 'null', '[]'])
    expect(await viewerBlock(stub(() => ({ exitCode: 0, stdout, stderr: '' })).rex, async () => '', ['x'])).toBe(undefined)
  expect(await viewerBlock(stub(() => fail('Error: connecting to Rex server')).rex, async () => '', ['x'])).toBe(undefined)
  // A live terminal block whose process cannot be read could be a second viewer: no answer.
  const s = server([
    ['b-view', 'h1', true, fg(4), 'claude attach abcd1234'],
    ['b-unread', 'h1', true, fg(8), 'claude attach abcd1234'],
  ])
  const slow = stub(a => (a[1] === 'call' && a.includes('b-unread') ? fail('Error: timed out') : s.answer(a)))
  expect(await viewerBlock(slow.rex, s.argsOf, ['abcd1234'])).toBe(undefined)
})

test('only the exact forms this mod types name the session', () => {
  expect(namesSession('claude please attach abcd1234 for me', ['abcd1234'])).toBe(false)
  expect(namesSession('claude "x --resume abcd1234"', ['abcd1234'])).toBe(false)
  expect(namesSession('claude --resume abcd1234 --fork-session', ['abcd1234'])).toBe(false)
  expect(namesSession('claude -p --resume abcd1234', ['abcd1234'])).toBe(false)
  expect(namesSession('claude -- --resume abcd1234', ['abcd1234'])).toBe(false)
  expect(namesSession('vim attach abcd1234', ['abcd1234'])).toBe(false)
  expect(namesSession('claude --model opus --resume abcd1234', ['abcd1234'])).toBe(false)
  expect(namesSession('/Users/x/.local/share/claude/versions/2.1.336 attach abcd1234', ['abcd1234'])).toBe(true)
})

test('the command runs in a subshell on this session account, whatever the new shell sets', () => {
  expect(onAccount(undefined, 'claude attach x')).toBe('(unset CLAUDE_CONFIG_DIR; claude attach x)')
  expect(onAccount("/Users/x/.claude-alt's", 'claude attach x')).toBe(`(export CLAUDE_CONFIG_DIR='/Users/x/.claude-alt'\\''s'; claude attach x)`)
})

test('a block whose inspection fails other than "not found" ends the search', async () => {
  const s = server([
    ['b-view', 'h1', true, fg(4), 'claude attach abcd1234'],
    ['b-slow', 'h1', true, fg(8), 'claude attach abcd1234'],
  ])
  const slow = stub(a => (a[1] === 'inspect' && a[2] === 'b-slow' ? fail('Error: timed out') : s.answer(a)))
  expect(await viewerBlock(slow.rex, s.argsOf, ['abcd1234'])).toBe(undefined)
})

test('split: unfocused, the command typed into the pane split returned, then focused unless focus is kept', async () => {
  const answer = (args: readonly string[]) => (args[0] === 'split' ? ok({ anchor_id: 'b1', block_ids: ['b-new'] }) : ok(null))
  const fork = stub(answer)
  await rexSplit(fork.rex, { block: 'b1' }, '/repo', 'right', 'claude attach 37473ad2', false)
  expect(fork.calls).toEqual([
    ['split', '-b', 'b1', '--split=right', '-c', '/repo', '--json', '--focus=false'],
    ['send', '-b', 'b-new', 'claude attach 37473ad2'],
    ['send-key', '-b', 'b-new', 'enter'],
    ['focus', 'b-new'],
  ])
  const branch = stub(answer)
  await rexSplit(branch.rex, { block: 'b1', session: 's1' }, '/repo', 'left', 'claude --resume abc', true)
  expect(branch.calls).toEqual([
    ['split', '-s', 's1', '-b', 'b1', '--split=left', '-c', '/repo', '--json', '--focus=false'],
    ['send', '-s', 's1', '-b', 'b-new', 'claude --resume abc'],
    ['send-key', '-s', 's1', '-b', 'b-new', 'enter'],
  ])
})

test('split failures: nothing typed when the split fails or its result is unreadable; a later step names the pane', async () => {
  const gone = stub(() => fail('Error: block not found'))
  await expect(rexSplit(gone.rex, { block: 'b1' }, '/r', 'right', 'c', false)).rejects.toThrow('Error: block not found')
  expect(gone.calls.length).toBe(1)
  const odd = stub(() => ok({ block_ids: 'block:abc' }))
  await expect(rexSplit(odd.rex, { block: 'b1' }, '/r', 'right', 'c', false)).rejects.toThrow('a new pane may be open')
  expect(odd.calls.length).toBe(1)
  const late = stub(args => (args[0] === 'split' ? ok({ block_ids: ['b-new'] }) : fail('Error: x')))
  await expect(rexSplit(late.rex, { block: 'b1' }, '/r', 'right', 'c', false)).rejects.toThrow('Error: x (rex send; new pane b-new)')
  const rejecting: Rex = async args => {
    if (args[0] === 'split') return ok({ block_ids: ['b-new'] })
    throw new Error('spawn failed')
  }
  await expect(rexSplit(rejecting, { block: 'b1' }, '/r', 'right', 'c', false)).rejects.toThrow('spawn failed (rex send; new pane b-new)')
})

test('the rex wrapper never starts a stopped server; the local one ignores REX_SERVER', () => {
  expect(REX_SH).toContain('exec "$r" --autostart=false "$@"')
  expect(REX_SH).not.toContain('REX_SERVER')
  expect(REX_LOCAL_SH.startsWith('unset REX_SERVER; ')).toBe(true)
})

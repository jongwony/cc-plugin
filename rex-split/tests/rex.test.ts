import { expect, test } from 'claude-code/testing'
import { ancestors, isClaude, onAccount, ownPane, paneOf, type Ran, type Rex, REX_SH, rexSplit } from '../hooks/rex.ts'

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

test('only a session in a Rex pane, not a background job, has a pane: REX_BLOCK', () => {
  expect(paneOf({ program: 'rex', block: 'b1' })).toBe('b1')
  expect(paneOf({ program: 'rex' })).toBe(undefined)
  expect(paneOf({ program: 'rex', block: 'b1', job: '/jobs/x' })).toBe(undefined)
  expect(paneOf({ job: '/jobs/x' })).toBe(undefined)
  for (const program of ['Apple_Terminal', 'iTerm.app', 'vscode', 'tmux']) expect(paneOf({ program, block: 'b1' })).toBe(undefined)
})

test('a claude client is recognised by the first of script, argv0 and name', () => {
  expect(isClaude(claudeProc)).toBe(true)
  expect(isClaude({ foreground: { name: 'claude' } })).toBe(true)
  expect(isClaude({ foreground: { argv0: '/Users/x/.local/share/claude/versions/2.1.336' } })).toBe(true)
  expect(isClaude({ foreground: { name: 'helper', argv0: 'helper', path: '/opt/claude/versions/tools/helper' } })).toBe(false)
  expect(isClaude({ foreground: { argv0: 'nvim' } })).toBe(false)
  expect(isClaude(null)).toBe(false)
})

test("this Claude's first two ancestors are read with their commands; a failed lookup throws", () => {
  expect(ancestors({ exitCode: 0, stdout: '29075 /bin/bash\n25849 claude bg-spare\n', stderr: '' })).toEqual([
    { pid: 29075, claude: false },
    { pid: 25849, claude: true },
  ])
  expect(ancestors({ exitCode: 0, stdout: '4242 /Users/x/.local/share/claude/versions/2.1.336\n', stderr: '' })).toEqual([
    { pid: 4242, claude: true },
  ])
  expect(ancestors({ exitCode: 0, stdout: '7 /opt/claude-tools/run\n', stderr: '' })).toEqual([{ pid: 7, claude: false }])
  expect(() => ancestors({ exitCode: 1, stdout: '33077 sh\n', stderr: 'ps: Operation not permitted' })).toThrow('process ancestry')
  expect(() => ancestors({ exitCode: 0, stdout: '', stderr: '' })).toThrow('process ancestry')
})

test('REX_BLOCK is the own pane only while its foreground is this Claude: the shell parent, or a helper parent', async () => {
  const { rex, calls } = stub(() => ok(claudeProc))
  expect(await ownPane(rex, 'b1', [{ pid: 4242, claude: true }, { pid: 100, claude: false }])).toBe(true)
  expect(await ownPane(rex, 'b1', [{ pid: 9001, claude: false }, { pid: 4242, claude: true }])).toBe(true)
  expect(calls[0]).toEqual(['block', 'call', '-b', 'b1', 'process'])
  // A claude started directly by the pane's claude: its parent is a claude, so the grandparent is not this Claude.
  expect(await ownPane(rex, 'b1', [{ pid: 5000, claude: true }, { pid: 4242, claude: true }])).toBe(false)
  expect(await ownPane(rex, 'b1', [{ pid: 9001, claude: false }, { pid: 9000, claude: false }])).toBe(false)
  const wrapper = stub(() => ok({ foreground: { pid: 100, argv0: 'wrapper' } }))
  expect(await ownPane(wrapper.rex, 'b1', [{ pid: 100, claude: false }])).toBe(false)
  await expect(ownPane(stub(() => fail('Error: block not found')).rex, 'b1', [{ pid: 4242, claude: true }])).rejects.toThrow(
    'Error: block not found',
  )
})

test('the command runs through env on this session account; the account value is never typed', () => {
  expect(onAccount(undefined, 'claude attach x')).toBe('env -u CLAUDE_CONFIG_DIR claude attach x')
  expect(onAccount('/tmp/alt!acc', 'claude attach x')).toBe('env CLAUDE_CONFIG_DIR="$REX_SPLIT_CONFIG" claude attach x')
})

test('split carries the account value to the new pane as an argument, not as typed text', async () => {
  const { rex, calls } = stub(args => (args[0] === 'split' ? ok({ block_ids: ['b-new'] }) : ok(null)))
  await rexSplit(rex, 'b1', '/repo', 'right', 'c', false, "/tmp/alt!it's")
  expect(calls[0]).toEqual(['split', '-b', 'b1', '--split=right', '-c', '/repo', '--env', "REX_SPLIT_CONFIG=/tmp/alt!it's", '--json', '--focus=false'])
})

test('split: unfocused, the command typed into the pane split returned, then focused unless focus is kept', async () => {
  const answer = (args: readonly string[]) => (args[0] === 'split' ? ok({ anchor_id: 'b1', block_ids: ['b-new'] }) : ok(null))
  const fork = stub(answer)
  await rexSplit(fork.rex, 'b1', '/repo', 'right', 'claude attach 37473ad2', false)
  expect(fork.calls).toEqual([
    ['split', '-b', 'b1', '--split=right', '-c', '/repo', '--json', '--focus=false'],
    ['send', '-b', 'b-new', 'claude attach 37473ad2'],
    ['send-key', '-b', 'b-new', 'enter'],
    ['focus', 'b-new'],
  ])
  const branch = stub(answer)
  await rexSplit(branch.rex, 'b1', '/repo', 'left', 'claude --resume abc', true)
  expect(branch.calls.map(c => c[0])).toEqual(['split', 'send', 'send-key'])
})

test('split failures: nothing typed when the split fails or its result is unreadable; a later step names the pane', async () => {
  const gone = stub(() => fail('Error: block not found'))
  await expect(rexSplit(gone.rex, 'b1', '/r', 'right', 'c', false)).rejects.toThrow('Error: block not found')
  expect(gone.calls.length).toBe(1)
  for (const result of [{ block_ids: 'block:abc' }, { block_ids: [] }]) {
    const odd = stub(() => ok(result))
    await expect(rexSplit(odd.rex, 'b1', '/r', 'right', 'c', false)).rejects.toThrow('a new pane may be open')
    expect(odd.calls.length).toBe(1)
  }
  const cut = stub(() => ({ ...ok({ block_ids: ['b-new'] }), isStdoutTruncated: true }))
  await expect(rexSplit(cut.rex, 'b1', '/r', 'right', 'c', false)).rejects.toThrow('rex split output was truncated')
  const late = stub(args => (args[0] === 'split' ? ok({ block_ids: ['b-new'] }) : fail('Error: x')))
  await expect(rexSplit(late.rex, 'b1', '/r', 'right', 'c', false)).rejects.toThrow('Error: x (rex send; new pane b-new)')
  const rejecting: Rex = async args => {
    if (args[0] === 'split') return ok({ block_ids: ['b-new'] })
    throw new Error('spawn failed')
  }
  await expect(rexSplit(rejecting, 'b1', '/r', 'right', 'c', false)).rejects.toThrow('spawn failed (rex send; new pane b-new)')
})

test('the rex wrapper never starts a stopped server', () => {
  expect(REX_SH).toContain('exec "$r" --autostart=false "$@"')
})

import { expect, test } from 'claude-code/testing'
import { frontBundle, isClaude, type Ran, type Rex, rexSplit, viewerBlock } from '../hooks/rex.ts'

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
  session_ids: sessions,
  ...extra,
})
const claudeProc = { foreground: { name: '2.1.336', argv0: 'claude', path: '/Users/x/.local/share/claude/versions/2.1.336' } }
const zshProc = { foreground: { name: 'zsh', argv0: '-zsh', path: '/bin/zsh' } }

// A fleet of sessions, each with an active window whose focused block runs the given process.
const fleet = (clients: unknown[], procs: Record<string, unknown>) => (args: readonly string[]): Ran => {
  if (args[0] === 'client') return ok({ clients })
  if (args[0] === 'session') {
    const s = args[2]
    return ok({ session_id: s, active_window_id: `w-${s}`, windows: [{ window_id: `w-other`, focused_block_id: 'b-other' }, { window_id: `w-${s}`, focused_block_id: `b-${s}` }] })
  }
  if (args[0] === 'block') return ok(procs[args[3] ?? ''] ?? zshProc)
  return { exitCode: 2, stdout: '', stderr: `unexpected ${args.join(' ')}` }
}

test('a claude client is read from argv0 first, so a versioned native binary counts', () => {
  expect(isClaude(claudeProc)).toBe(true)
  expect(isClaude({ foreground: { name: 'claude' } })).toBe(true)
  expect(isClaude(zshProc)).toBe(false)
  expect(isClaude(null)).toBe(false)
})

test('the front app bundle id is read from lsappinfo output', () => {
  const out = '[ NULL ]  ASN:0x0-0x75e95e2: (in front) \n    bundleID="com.superlogical.rex"\n    bundle path=[ NULL ] \n'
  expect(frontBundle(out)).toBe('com.superlogical.rex')
  expect(frontBundle('')).toBe(undefined)
})

test('the viewer is the focused block of the active window, when it runs claude', async () => {
  const { rex, calls } = stub(fleet([app(['s1'])], { 'b-s1': claudeProc }))
  expect(await viewerBlock(rex)).toBe('b-s1')
  expect(calls).toEqual([['client', 'ls', '--json'], ['session', 'inspect', 's1', '--json'], ['block', 'call', '-b', 'b-s1', 'process']])
})

test('no viewer when the focused block runs something else', async () => {
  const { rex } = stub(fleet([app(['s1'])], { 'b-s1': zshProc }))
  expect(await viewerBlock(rex)).toBe(undefined)
})

test('no viewer when more than one attached session shows claude focused', async () => {
  const { rex } = stub(fleet([app(['s1', 's2'])], { 'b-s1': claudeProc, 'b-s2': claudeProc }))
  expect(await viewerBlock(rex)).toBe(undefined)
})

test('one claude among several attached sessions is the viewer', async () => {
  const { rex } = stub(fleet([app(['s1', 's2'])], { 'b-s2': claudeProc }))
  expect(await viewerBlock(rex)).toBe('b-s2')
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

test('a failed client listing throws with rex stderr', async () => {
  const { rex } = stub(() => ({ exitCode: 1, stdout: '', stderr: 'Error: connecting to Rex server' }))
  await expect(viewerBlock(rex)).rejects.toThrow('Error: connecting to Rex server')
})

test('/branch: a left split that keeps focus, then the command typed into its shell', async () => {
  const { rex, calls } = stub(args => (args[0] === 'split' ? ok({ block_ids: ['b-new', 'b-anchor'] }) : ok(null)))
  await rexSplit(rex, 'b-anchor', '/repo', 'left', 'claude --resume abc', true)
  expect(calls).toEqual([
    ['split', '-b', 'b-anchor', '--split=left', '-c', '/repo', '--json', '--focus=false'],
    ['send', '-b', 'b-new', 'claude --resume abc'],
    ['send-key', '-b', 'b-new', 'enter'],
  ])
})

test('/fork: a right split that takes focus', async () => {
  const { rex, calls } = stub(args => (args[0] === 'split' ? ok({ block_ids: ['b-new', 'b-anchor'] }) : ok(null)))
  await rexSplit(rex, 'b-anchor', '/repo', 'right', 'claude attach 37473ad2', false)
  expect(calls[0]).toEqual(['split', '-b', 'b-anchor', '--split=right', '-c', '/repo', '--json'])
  expect(calls[1]).toEqual(['send', '-b', 'b-new', 'claude attach 37473ad2'])
})

test('a failed split throws and types nothing', async () => {
  const { rex, calls } = stub(() => ({ exitCode: 1, stdout: '', stderr: 'Error: block not found' }))
  await expect(rexSplit(rex, 'gone', '/repo', 'right', 'claude attach x', false)).rejects.toThrow('Error: block not found')
  expect(calls.length).toBe(1)
})

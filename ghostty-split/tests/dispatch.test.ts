import { expect, test } from 'claude-code/testing'
import { SPLIT } from '../hooks/fork.ts'

const FORK_ROW = '<local-command-stdout>session running · 37473ad2</local-command-stdout>'

// The row /fork stores, as session.append receives it.
const forkRow = (text = FORK_ROW) =>
  ({ message: { type: 'system', name: 'local_command', content: [{ type: 'text', text }] }, uuid: 'u1' }) as any

// The test runner provides it; the mod's types do not declare it.
declare const setTimeout: (run: () => void, ms: number) => unknown

// Lets the detached split run to its end.
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise<void>(resolve => setTimeout(resolve, 0))
}

type Answer = string | { exitCode: number; stderr: string }

// Stands for the engine beneath the mod: env values, the session root, every process run recorded and answered
// exit 0 with the text `stdout` gives (or the failure it gives), toasts recorded, and each stored row counted.
const engine = (on: any, env: Record<string, string | undefined>, stdout: (argv: readonly string[]) => Answer = () => '') => {
  const runs: string[][] = []
  const stdins: unknown[] = []
  const toasts: unknown[] = []
  const stored = { n: 0 }
  on('env.get', (_: unknown, e: { name: string }) => ({ value: env[e.name] }))
  on('session.root', () => ({ value: '/repo' }))
  on('process.run', (_: unknown, e: { argv: readonly string[]; init?: { stdin?: unknown } }) => {
    runs.push([...e.argv])
    stdins.push(e.init?.stdin)
    const a = stdout(e.argv)
    const ran = typeof a === 'string' ? { exitCode: 0, stdout: a, stderr: '' } : { ...a, stdout: '' }
    return { value: { ...ran, isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('ui.toast', (_: unknown, e: unknown) => {
    toasts.push(e)
    return { value: undefined }
  })
  on('session.append', (_: unknown, e: unknown, next: (e: unknown) => unknown) => {
    stored.n++
    return next(e)
  })
  return { runs, stdins, toasts, stored }
}

// The rex arguments of a run made through REX_SH (`/bin/sh -c REX_SH sh ARGS...`).
const rexArgs = (runs: string[][]) => runs.filter(r => r[0] === '/bin/sh' && r[3] === 'sh').map(r => r.slice(4))

// Raises /branch; the command moves the session to a new id when `moves`.
const branch = async ($: any, on: any, moves: boolean) => {
  let id = 'orig-id'
  on('session.id', () => ({ value: id }))
  on('command.run', () => {
    if (moves) id = 'branch-id'
    return { text: '' }
  })
  await $.command.run({ command: 'branch', args: '' } as any)
  await settle()
}

// A Rex server whose pane b1 runs the process with pid `fg`, as seen from a shell whose parent and grandparent are
// `pids`.
const rexPane = (fg: number, pids = '4242 100') => (argv: readonly string[]) => {
  if (argv[2]?.includes('PPID')) return `${pids}\n`
  if (argv.includes('call')) return JSON.stringify({ foreground: { pid: fg, argv0: 'claude' } })
  if (argv.includes('split')) return JSON.stringify({ anchor_id: 'b1', block_ids: ['b-new'] })
  return ''
}

test('/fork in a Rex pane splits that pane to the right and types the attach command', async ($, on) => {
  const { runs, toasts, stored } = engine(on, { TERM_PROGRAM: 'rex', REX_BLOCK: 'b1', TERM: 'xterm-256color' }, rexPane(4242))
  await $.session.append(forkRow())
  await settle()
  expect(stored.n).toBe(1)
  expect(rexArgs(runs)).toEqual([
    ['block', 'call', '-b', 'b1', 'process'],
    ['split', '-b', 'b1', '--split=right', '-c', '/repo', '--json', '--focus=false'],
    ['send', '-b', 'b-new', 'claude attach 37473ad2'],
    ['send-key', '-b', 'b-new', 'enter'],
    ['focus', 'b-new'],
  ])
  expect(toasts).toEqual([])
})

test('/branch in a Rex pane resumes the original session on the left and keeps focus', async ($, on) => {
  const { runs, toasts } = engine(on, { TERM_PROGRAM: 'rex', REX_BLOCK: 'b1' }, rexPane(4242))
  await branch($, on, true)
  expect(rexArgs(runs)).toEqual([
    ['block', 'call', '-b', 'b1', 'process'],
    ['split', '-b', 'b1', '--split=left', '-c', '/repo', '--json', '--focus=false'],
    ['send', '-b', 'b-new', 'claude --resume orig-id'],
    ['send-key', '-b', 'b-new', 'enter'],
  ])
  expect(toasts).toEqual([])
})

test('/fork whose REX_BLOCK pane runs another process (an inherited REX_BLOCK) splits nothing', async ($, on) => {
  const { runs, toasts } = engine(on, { TERM_PROGRAM: 'rex', REX_BLOCK: 'b1' }, rexPane(777))
  await $.session.append(forkRow())
  await settle()
  expect(rexArgs(runs)).toEqual([['block', 'call', '-b', 'b1', 'process']])
  expect(toasts).toEqual([])
})

test('/fork whose shell parent is a helper of this Claude still finds its Rex pane', async ($, on) => {
  const { runs } = engine(on, { TERM_PROGRAM: 'rex', REX_BLOCK: 'b1' }, rexPane(4242, '9001 4242'))
  await $.session.append(forkRow())
  await settle()
  expect(rexArgs(runs)[1]?.[0]).toBe('split')
})

test('/branch in a Ghostty pane hands the split script the left side and focus', async ($, on) => {
  const { runs, stdins } = engine(on, { TERM_PROGRAM: 'ghostty', TERM: 'xterm-ghostty' })
  await branch($, on, true)
  expect(runs.length).toBe(1)
  expect(runs[0]?.slice(3)).toEqual(['sh', '/repo', 'claude --resume orig-id', 'left', 'focus'])
  expect(stdins[0]).toBe(SPLIT)
})

test('/branch that leaves the session id unchanged opens nothing', async ($, on) => {
  const { runs } = engine(on, { TERM_PROGRAM: 'ghostty', TERM: 'xterm-ghostty' })
  await branch($, on, false)
  expect(runs).toEqual([])
})

test('a background job with TERM=xterm-ghostty and Rex not frontmost reaches the Ghostty script', async ($, on) => {
  const { runs, stdins } = engine(on, { TERM: 'xterm-ghostty', CLAUDE_JOB_DIR: '/jobs/x' }, argv =>
    argv[2]?.includes('lsappinfo') ? 'bundleID="com.mitchellh.ghostty"' : '',
  )
  await $.session.append(forkRow())
  await settle()
  expect(runs.length).toBe(2)
  expect(runs[1]?.slice(3)).toEqual(['sh', '/repo', 'claude attach 37473ad2', 'right', ''])
  expect(stdins[1]).toBe(SPLIT)
})

test('/fork in a Ghostty pane hands the split script its arguments, Rex untouched', async ($, on) => {
  const { runs, stdins } = engine(on, { TERM_PROGRAM: 'ghostty', TERM: 'xterm-ghostty', REX_BLOCK: 'stale' })
  await $.session.append(forkRow())
  await settle()
  expect(runs.length).toBe(1)
  expect(runs[0]?.slice(3)).toEqual(['sh', '/repo', 'claude attach 37473ad2', 'right', ''])
  expect(runs[0]?.[2]).toContain('osascript')
  expect(stdins[0]).toBe(SPLIT)
})

test('/fork in another terminal runs nothing and stores the row once', async ($, on) => {
  const { runs, toasts, stored } = engine(on, { TERM_PROGRAM: 'iTerm.app', TERM: 'xterm-256color' })
  await $.session.append(forkRow())
  await settle()
  expect(stored.n).toBe(1)
  expect(runs).toEqual([])
  expect(toasts).toEqual([])
})

test('a row outside /fork grammar is stored once and starts nothing', async ($, on) => {
  const { runs, stored } = engine(on, { TERM_PROGRAM: 'rex', REX_BLOCK: 'b1' })
  await $.session.append(forkRow('<local-command-stdout>Compacted</local-command-stdout>'))
  await settle()
  expect(stored.n).toBe(1)
  expect(runs).toEqual([])
})

// A Rex app attached to session s1, whose active window w1 focuses block v1, a local terminal running claude.
const viewerRex = (failSend = false) => (argv: readonly string[]): Answer => {
  if (argv[2]?.includes('lsappinfo')) return 'bundleID="com.superlogical.rex"'
  const a = argv.slice(4)
  if (a[0] === 'client') return JSON.stringify({ clients: [{ info: { kind: 'app', platform: 'macos' }, principal: { transport: 'unix' }, connection_state: 'connected', session_ids: ['s1'] }] })
  if (a[0] === 'session') return JSON.stringify({ active_window_id: 'w1', windows: [{ window_id: 'w1', focused_block_id: 'v1' }] })
  if (a[0] === 'block' && a[1] === 'inspect') return JSON.stringify({ block: { host_id: 'h1' }, api: { methods: { process: {} } } })
  if (a[0] === 'whoami') return JSON.stringify({ host_id: 'h1' })
  if (a[0] === 'block' && a[1] === 'call') return JSON.stringify({ foreground: { pid: 1, argv0: 'claude' } })
  if (a[0] === 'split') return JSON.stringify({ block_ids: ['b-new'] })
  if (a[0] === 'send' && failSend) return { exitCode: 1, stderr: 'Error: timed out' }
  return ''
}

test('/fork from a background job viewed in Rex splits the viewer, naming its session on every write', async ($, on) => {
  const { runs, toasts } = engine(on, { TERM: 'xterm-256color', CLAUDE_JOB_DIR: '/jobs/x' }, viewerRex())
  await $.session.append(forkRow())
  await settle()
  expect(rexArgs(runs).slice(-4)).toEqual([
    ['split', '-s', 's1', '-b', 'v1', '--split=right', '-c', '/repo', '--json', '--focus=false'],
    ['send', '-s', 's1', '-b', 'b-new', 'claude attach 37473ad2'],
    ['send-key', '-s', 's1', '-b', 'b-new', 'enter'],
    ['focus', '-s', 's1', 'b-new'],
  ])
  expect(toasts).toEqual([])
})

test('a failed rex call on a chosen route shows one toast naming the pane left open', async ($, on) => {
  const { toasts } = engine(on, { TERM: 'xterm-256color', CLAUDE_JOB_DIR: '/jobs/x' }, viewerRex(true))
  await $.session.append(forkRow())
  await settle()
  expect(toasts.length).toBe(1)
  expect(JSON.stringify(toasts[0])).toContain('Error: timed out (rex send; new pane b-new left open)')
})

test('a background job with Rex not frontmost and no Ghostty TERM runs only the front check', async ($, on) => {
  const { runs, toasts } = engine(on, { TERM: 'xterm-256color', CLAUDE_JOB_DIR: '/jobs/x' }, () => 'bundleID="com.google.Chrome"')
  await $.session.append(forkRow())
  await settle()
  expect(runs.length).toBe(1)
  expect(runs[0]?.[2]).toContain('lsappinfo')
  expect(toasts).toEqual([])
})

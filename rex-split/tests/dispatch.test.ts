import { expect, test } from 'claude-code/testing'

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

// Stands for the engine beneath the mod: env values, the session root, every process run recorded and answered exit 0
// with the text `answer` gives (or the failure it gives), toasts recorded, and each stored row counted.
const engine = (on: any, env: Record<string, string | undefined>, answer: (argv: readonly string[]) => Answer = () => '') => {
  const runs: string[][] = []
  const toasts: unknown[] = []
  const stored = { n: 0 }
  on('env.get', (_: unknown, e: { name: string }) => ({ value: env[e.name] }))
  on('session.root', () => ({ value: '/repo' }))
  on('process.run', (_: unknown, e: { argv: readonly string[] }) => {
    runs.push([...e.argv])
    const a = answer(e.argv)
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
  return { runs, toasts, stored }
}

// The rex arguments of runs made through a rex wrapper (`/bin/sh -c <script> sh ARGS...`).
const rexArgs = (runs: string[][]) => runs.filter(r => r[0] === '/bin/sh' && r[3] === 'sh' && r.length > 4).map(r => r.slice(4))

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

// A Rex pane b1 whose foreground is a claude with pid `fg`, seen by a Claude whose ancestry is 4242, 100.
const rexPane = (fg: number) => (argv: readonly string[]): Answer => {
  if (argv[2]?.includes('PPID')) return '4242\n100\n'
  if (argv.includes('call')) return JSON.stringify({ foreground: { pid: fg, argv0: 'claude' } })
  if (argv.includes('split')) return JSON.stringify({ anchor_id: 'b1', block_ids: ['b-new'] })
  return ''
}

test('/fork in a Rex pane splits that pane to the right and types the attach command', async ($, on) => {
  const { runs, toasts, stored } = engine(on, { TERM_PROGRAM: 'rex', REX_BLOCK: 'b1' }, rexPane(4242))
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
  const { runs } = engine(on, { TERM_PROGRAM: 'rex', REX_BLOCK: 'b1' }, rexPane(4242))
  await branch($, on, true)
  expect(rexArgs(runs).slice(1)).toEqual([
    ['split', '-b', 'b1', '--split=left', '-c', '/repo', '--json', '--focus=false'],
    ['send', '-b', 'b-new', 'claude --resume orig-id'],
    ['send-key', '-b', 'b-new', 'enter'],
  ])
})

test('/branch that leaves the session id unchanged opens nothing', async ($, on) => {
  const { runs } = engine(on, { TERM_PROGRAM: 'rex', REX_BLOCK: 'b1' }, rexPane(4242))
  await branch($, on, false)
  expect(runs).toEqual([])
})

test('/fork whose REX_BLOCK pane runs another process (an inherited REX_BLOCK) splits nothing', async ($, on) => {
  const { runs, toasts } = engine(on, { TERM_PROGRAM: 'rex', REX_BLOCK: 'b1' }, rexPane(777))
  await $.session.append(forkRow())
  await settle()
  expect(rexArgs(runs)).toEqual([['block', 'call', '-b', 'b1', 'process']])
  expect(toasts).toEqual([])
})

test('/fork in another terminal runs nothing and stores the row once', async ($, on) => {
  const { runs, toasts, stored } = engine(on, { TERM_PROGRAM: 'iTerm.app' })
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

// A Rex server seen from a background job: Rex frontmost, this Mac's app client c1, a client split that adds b-new.
const viewer = (failSend = false) => {
  let split = false
  let focused = 'b1'
  return (argv: readonly string[]): Answer => {
    if (argv[2]?.includes('lsappinfo')) return 'bundleID="com.superlogical.rex"'
    const a = argv[4] === '-C' ? argv.slice(6) : argv.slice(4)
    if (a[0] === 'client')
      return JSON.stringify({ clients: [{ client_id: 'c1', info: { kind: 'app', platform: 'macos' }, principal: { transport: 'unix' } }] })
    if (a[0] === 'block' && a[1] === 'ls') return split ? 'b1\nb-new\n' : 'b1\n'
    if (a[0] === 'do' && a[1] === 'pane.split') return (split = true), (focused = 'b-new'), 'null'
    if (a[0] === 'do' && a[1] === 'pane.focus') return (focused = 'b1'), 'null'
    if (a[0] === 'block' && a[1] === 'inspect') return JSON.stringify({ session_id: 's1', block: { window_id: 'w1' } })
    if (a[0] === 'session') return JSON.stringify({ windows: [{ window_id: 'w1', focused_block_id: focused }] })
    if (a[0] === 'block' && a[1] === 'call') return JSON.stringify({ foreground: { pid: 1, argv0: 'claude' } })
    if (a[0] === 'send' && failSend) return { exitCode: 1, stderr: 'Error: timed out' }
    return ''
  }
}

test('/fork from a background job viewed in Rex splits the shown pane through the local server', async ($, on) => {
  const { runs, toasts } = engine(on, { CLAUDE_JOB_DIR: '/jobs/x' }, viewer())
  await $.session.append(forkRow())
  await settle()
  const rex = runs.filter(r => r[3] === 'sh' && r.length > 4)
  expect(rex.every(r => r[2]?.startsWith('unset REX_SERVER; '))).toBe(true)
  expect(rexArgs(runs)).toContainEqual(['-C', 'c1', 'do', 'pane.split', 'direction=right'])
  expect(rexArgs(runs)).toContainEqual(['send', '-s', 's1', '-b', 'b-new', "cd '/repo' && claude attach 37473ad2"])
  expect(toasts).toEqual([])
})

test('a background job with Rex not frontmost runs only the front check', async ($, on) => {
  const { runs, toasts } = engine(on, { CLAUDE_JOB_DIR: '/jobs/x' }, () => 'bundleID="com.google.Chrome"')
  await $.session.append(forkRow())
  await settle()
  expect(runs.length).toBe(1)
  expect(runs[0]?.[2]).toContain('lsappinfo')
  expect(toasts).toEqual([])
})

test('a failed rex call on a chosen route shows one toast naming the step and the pane', async ($, on) => {
  const { toasts } = engine(on, { CLAUDE_JOB_DIR: '/jobs/x' }, viewer(true))
  await $.session.append(forkRow())
  await settle()
  expect(toasts.length).toBe(1)
  expect(JSON.stringify(toasts[0])).toContain('Error: timed out (rex send; new pane b-new)')
})

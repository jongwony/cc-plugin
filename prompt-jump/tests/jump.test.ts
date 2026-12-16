import { expect, test } from 'claude-code/testing'
import { direction, firstLine, isPerson, jumpFor, KEYS, keeps, span, step, within } from '../hooks/jump.ts'

test('direction: opt+{ and opt+} as Rex sends them, and as meta+{ / }', () => {
  expect(direction({ key: '[', meta: true, shift: true })).toBe('up')
  expect(direction({ key: ']', meta: true, shift: true })).toBe('down')
  expect(direction({ key: '{', meta: true })).toBe('up')
  expect(direction({ key: '}', meta: true })).toBe('down')
})

test('direction: any other key is not a jump', () => {
  expect(direction({ key: '[' })).toBe(null)
  expect(direction({ key: '[', meta: true })).toBe(null)
  expect(direction({ key: '{' })).toBe(null)
  expect(direction({ key: '[', meta: true, shift: true, ctrl: true })).toBe(null)
  expect(direction({ key: 'a', meta: true })).toBe(null)
})

test('step: up from live lands on the newest prompt, then clamps at the oldest', () => {
  expect(step(null, 3, 'up')).toEqual({ kind: 'row', cursor: 2 })
  expect(step(2, 3, 'up')).toEqual({ kind: 'row', cursor: 1 })
  expect(step(0, 3, 'up')).toEqual({ kind: 'row', cursor: 0 })
})

test('step: down moves forward, and past the newest returns to the bottom', () => {
  expect(step(0, 3, 'down')).toEqual({ kind: 'row', cursor: 1 })
  expect(step(2, 3, 'down')).toEqual({ kind: 'bottom' })
  expect(step(null, 3, 'down')).toEqual({ kind: 'none' })
})

test('step: no prompts, no move', () => {
  expect(step(null, 0, 'up')).toEqual({ kind: 'none' })
})

test('keeps: the person’s own prompts only, never the transient placeholder row', () => {
  for (const kind of ['composer', 'bridge', 'sdk']) expect(keeps('u-1', kind)).toBe(true)
  for (const kind of ['task-notification', 'scheduled-trigger', 'peer', 'peer-send-message', 'channel', 'plugin', 'unclassified'])
    expect(keeps('u-1', kind)).toBe(false)
  expect(keeps('placeholder', 'composer')).toBe(false)
})

test('firstLine: first non-empty line, truncated', () => {
  expect(firstLine('\n  hello\nworld')).toBe('hello')
  expect(firstLine('x'.repeat(10), 5)).toBe('xxxx…')
})

test('span: newest eight, or a window that holds the cursor', () => {
  expect(span(3, null)).toEqual({ start: 0, end: 3 })
  expect(span(20, null)).toEqual({ start: 12, end: 20 })
  expect(span(20, 15)).toEqual({ start: 12, end: 20 })
  expect(span(20, 2)).toEqual({ start: 0, end: 8 })
})

test('span: a short band shows fewer rows, the cursor row among them', () => {
  expect(span(12, null, 4)).toEqual({ start: 8, end: 12 })
  expect(span(12, 3, 4)).toEqual({ start: 1, end: 5 })
  expect(span(12, 11, 1)).toEqual({ start: 11, end: 12 })
})

test('jumpFor: off the fullscreen layout, or not a jump key, the key goes on', () => {
  const up = { key: '[', meta: true, shift: true } as const
  expect(jumpFor(up, false, null, 3)).toBe(null)
  expect(jumpFor({ key: 'a', meta: true }, true, null, 3)).toBe(null)
  expect(jumpFor({ key: ']', meta: true, shift: true }, true, null, 3)).toBe(null)
  expect(jumpFor(up, true, null, 0)).toBe(null)
})

test('jumpFor: in fullscreen it steps from the cursor; a stale cursor reads as live', () => {
  const up = { key: '[', meta: true, shift: true } as const
  const down = { key: ']', meta: true, shift: true } as const
  expect(jumpFor(up, true, undefined, 3)).toEqual({ kind: 'row', cursor: 2 })
  expect(jumpFor(up, true, 7, 3)).toEqual({ kind: 'row', cursor: 2 })
  expect(jumpFor({ ...down, component: 'Prompt' }, true, 2, 3)).toEqual({ kind: 'bottom' })
})

test('jumpFor: from the focused band, opt+} stops at the newest prompt and the key goes on', () => {
  const down = { key: ']', meta: true, shift: true } as const
  // `scroll:bottom` is an action `ui.key` takes at the prompt alone.
  expect(jumpFor({ ...down, component: 'AbovePrompt' }, true, 2, 3)).toBe(null)
  expect(jumpFor({ ...down, component: 'AbovePrompt' }, true, 0, 3)).toEqual({ kind: 'row', cursor: 1 })
  expect(jumpFor({ key: '[', meta: true, shift: true, component: 'AbovePrompt' }, true, 2, 3)).toEqual({ kind: 'row', cursor: 1 })
})

test('KEYS: every spelling direction() reads is registered', () => {
  for (const key of ['[', ']']) expect(KEYS).toContain(key)
  for (const key of ['{', '}']) expect(KEYS).toContain(key)
  expect(KEYS.every(key => direction({ key, meta: true, shift: true }) !== null)).toBe(true)
})

test('isPerson and within', () => {
  expect(isPerson('composer')).toBe(true)
  expect(isPerson('task-notification')).toBe(false)
  expect(isPerson(undefined)).toBe(false)
  expect(within(2, 3)).toBe(2)
  expect(within(3, 3)).toBe(null)
  expect(within(undefined, 3)).toBe(null)
})

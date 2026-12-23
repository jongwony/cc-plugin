import { expect, test } from 'claude-code/testing'
import { Transcript } from '../hooks/transcript.ts'
import { age, cells, chosen, entries, excerpt, fit, isMatch, stretch } from '../hooks/switcher.ts'

const id = (n: number) => `${String(n).padStart(8, '0')}-2a38-4f21-b01d-87a0b4a134bf`
const holding = (...texts: string[]) => {
  const t = new Transcript()
  t.restart(texts.map((text, i) => ({ uuid: id(i + 1), role: 'user', text })))
  return t
}

test('isMatch: every word, anywhere, in any case', () => {
  expect(isMatch('Add the --JSON flag', 'json add')).toBe(true)
  expect(isMatch('Add the --JSON flag', 'json remove')).toBe(false)
  expect(isMatch('캐시를 붙입시다', ' 캐시 ')).toBe(true)
  expect(isMatch('anything', '')).toBe(true)
})

test('excerpt: the first line, or the one that holds the word the first lacks', () => {
  const text = 'fix this\n\n  KeyError: daily\nthanks'
  expect(excerpt('fix this', text, 'fix')).toBe('fix this')
  expect(excerpt('fix this', text, 'fix daily')).toBe('KeyError: daily')
})

test('excerpt: of a very long line, a stretch that holds the word', () => {
  const line = `${'x'.repeat(100_000)} daily ${'y'.repeat(100_000)}`
  const shown = excerpt('fix this', `fix this\n${line}`, 'DAILY')
  expect(shown.length <= 301).toBe(true)
  expect(shown.startsWith('…x')).toBe(true)
  expect(shown).toContain(' daily y')
  expect(excerpt('daily', line, 'daily')).toBe('daily')
})

test('entries: what the filter lets through keeps its number in the whole list', () => {
  const list = entries(holding('one', 'two\nwith a tail', 'three'), 'tail')
  expect(list.map(x => [x.number, x.line])).toEqual([[2, 'with a tail']])
})

test('chosen: the moved one, else the nearest match at or above the prompt pointed at, else the first', () => {
  const list = entries(holding('a1', 'b', 'a2', 'b', 'a3'), 'a')
  expect(chosen(list, 4, undefined)).toBe(2)
  expect(chosen(list, 3, undefined)).toBe(1)
  expect(chosen(list, 4, id(1))).toBe(0)
  expect(chosen(list, 4, id(2))).toBe(2)
  expect(chosen(entries(holding('b', 'a'), 'a'), 0, undefined)).toBe(0)
  expect(chosen([], 0, undefined)).toBe(-1)
})

test('stretch: as many as there is room for, around the one chosen', () => {
  expect(stretch(3, 2, 10)).toEqual({ start: 0, end: 3 })
  expect(stretch(20, 19, 8)).toEqual({ start: 12, end: 20 })
  expect(stretch(20, 10, 8)).toEqual({ start: 6, end: 14 })
  expect(stretch(20, 0, 8)).toEqual({ start: 0, end: 8 })
  expect(stretch(0, -1, 8)).toEqual({ start: 0, end: 0 })
})

test('fit: counts a wide character as two cells and cuts with an ellipsis', () => {
  expect(cells('서울 7°')).toBe(7)
  expect(fit('서울 날씨', 9)).toBe('서울 날씨')
  expect(fit('서울 날씨', 8)).toBe('서울 날…')
  expect(cells(fit('서울 날씨를 한 줄로', 10)) <= 10).toBe(true)
})

test('age: in one short word', () => {
  const minute = 60_000
  expect([0, 5 * minute, 90 * minute, 50 * 60 * minute].map(age)).toEqual(['now', '5m ago', '1h ago', '2d ago'])
})

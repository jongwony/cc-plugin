import { expect, test } from 'claude-code/testing'
import { Transcript } from '../hooks/transcript.ts'
import { age, cells, chosen, entries, excerpt, fit, stretch } from '../hooks/switcher.ts'

const id = (n: number) => `${String(n).padStart(8, '0')}-2a38-4f21-b01d-87a0b4a134bf`
const holding = (...texts: string[]) => {
  const t = new Transcript()
  t.restart(texts.map((text, i) => ({ uuid: id(i + 1), role: 'user', text })))
  return t
}

test('entries: every word, anywhere, in any case, and the number in the whole list', () => {
  const t = holding('Add the --JSON flag', '캐시를 붙입시다', 'three')
  const numbers = (filter: string) => entries(t, filter).map(x => x.number)
  expect(numbers('json add')).toEqual([1])
  expect(numbers('json remove')).toEqual([])
  expect(numbers(' 캐시 ')).toEqual([2])
  expect(numbers('')).toEqual([1, 2, 3])
})

test('entries: the first line, or the one that holds the word the first lacks', () => {
  const t = holding('fix this\n\n  KeyError: daily fix\nthanks')
  const shown = (filter: string) => entries(t, filter).map(x => [x.line, x.line.slice(x.found.from, x.found.to)])
  expect(shown('')).toEqual([['fix this', '']])
  expect(shown('this FIX')).toEqual([['fix this', 'fix']])
  expect(shown('fix daily')).toEqual([['KeyError: daily fix', 'daily']])
})

test('excerpt: a word the room does not reach is shown with a little before it, one in view changes nothing', () => {
  const line = '우리 배포 파이프라인에서 스테이징이 계속 실패하는데 원인을 찾아 주세요 terraform 상태도 봐 주세요'
  const [far] = entries(holding(line), 'TERRAFORM')
  expect(excerpt(far!, 50)).toBe('…찾아 주세요 terraform 상태도 봐 주세요')
  expect(excerpt(far!, 200)).toBe(line)
  expect(excerpt(entries(holding(line), '파이프라인')[0]!, 50)).toBe(line)
  expect(excerpt(entries(holding(line), '')[0]!, 50)).toBe(line)
})

test('excerpt: of a very long line, fitted, the row stays short', () => {
  const [x] = entries(holding(`${'x'.repeat(100_000)} daily ${'y'.repeat(100_000)}`), 'daily')
  expect(fit(excerpt(x!, 50), 50)).toBe(`…${'x'.repeat(7)} daily ${'y'.repeat(34)}…`)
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

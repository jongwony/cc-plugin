import { expect, test } from 'claude-code/testing'
import { climb, CLIMB_TRIES } from '../hooks/jumps.ts'

// A transcript that has drawn its rows from `from` on, and draws `page` more each time the first
// of them is scrolled to.
const paged = (count: number, from: number, page: number) => {
  const seen = { scrolls: [] as number[], at: -1 }
  const rows = Array.from({ length: count }, (_, i) => `${i}`)
  const scrollTo = async (row: string) => {
    if (Number(row) < from) return false
    seen.scrolls.push(Number(row))
    seen.at = Number(row)
    return true
  }
  const rest = async () => {
    if (seen.at === from) from = Math.max(0, from - page)
  }
  return { rows, scrollTo, rest, seen }
}

test('climb: to a row many pages above what is drawn, one drawn row being enough to start from', async () => {
  for (const [count, from, page] of [[60, 59, 1], [900, 899, 40], [5, 0, 1]] as const) {
    const t = paged(count, from, page)
    expect(await climb(t.rows, t.scrollTo, t.rest)).toBe(true)
    expect(t.seen.at).toBe(0)
  }
})

test('climb: a page that comes late is waited for, one that never comes is not', async () => {
  const late = paged(60, 50, 50)
  let rests = 0
  expect(await climb(late.rows, late.scrollTo, async () => { if (++rests >= CLIMB_TRIES) await late.rest() })).toBe(true)
  const none = paged(60, 50, 0)
  rests = 0
  expect(await climb(none.rows, none.scrollTo, async () => { rests += 1 })).toBe(false)
  expect(rests).toBe(1 + CLIMB_TRIES)
  expect(none.seen.at).toBe(50)
})

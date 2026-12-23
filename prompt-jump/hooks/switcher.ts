// Pure logic of the prompts window: no `$`, so tests call it directly.

import type { Transcript } from './transcript.ts'

// One row of the window: a prompt's id and its number in the whole list, the line of it to show,
// and where in that line the word stands that the filter found.
export type Entry = { id: string; number: number; line: string; found: { from: number; to: number } }

// The prompts the filter lets through, those that hold its every word, in the session's order.
// The line of one is its first, or where that lacks a word, the first line that holds one.
export const entries = (transcript: Transcript, filter: string): Entry[] => {
  const words = filter.toLowerCase().split(/\s+/).filter(w => w !== '')
  return transcript.prompts.flatMap((prompt, i) => {
    const lines = transcript.whole(prompt).split('\n').map(l => l.trim())
    const lower = lines.map(l => l.toLowerCase())
    if (!words.every(w => lower.some(l => l.includes(w)))) return []
    const lacking = words.filter(w => !lower[0]!.includes(w))
    const at = Math.max(0, lower.findIndex(l => lacking.some(w => l.includes(w))))
    const [found] = (lacking.length > 0 ? lacking : words)
      .map(w => ({ from: lower[at]!.indexOf(w), to: lower[at]!.indexOf(w) + w.length }))
      .filter(f => f.from >= 0)
      .sort((a, b) => a.from - b.from)
    return [{ id: prompt.id, number: i + 1, line: lines[at]!, found: found ?? { from: 0, to: 0 } }]
  })
}

// The chosen entry, as an index: the one the person moved to, else the nearest at or above the
// prompt the band points at, else the first; -1 where there is none.
export const chosen = (list: readonly Entry[], index: number, moved: string | undefined): number => {
  const at = list.findIndex(x => x.id === moved)
  if (at >= 0) return at
  return list.length === 0 ? -1 : Math.max(0, list.findLastIndex(x => x.number <= index + 1))
}

// The stretch of `count` items that `room` places hold, around the one at `at`.
export const stretch = (count: number, at: number, room: number): { start: number; end: number } => {
  const size = Math.max(1, Math.min(count, room))
  const start = Math.max(0, Math.min(at - Math.floor(size / 2), count - size))
  return { start, end: Math.min(count, start + size) }
}

const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation}/u

// The cells a line takes on the terminal.
export const cells = (line: string): number => {
  let n = 0
  for (const c of line) n += /\p{Mark}/u.test(c) ? 0 : WIDE.test(c) ? 2 : 1
  return n
}

// A line cut to `room` cells, with an ellipsis where something was left out.
export const fit = (line: string, room: number): string => {
  let [left, end, kept] = [room, 0, 0]
  for (const c of line) {
    left -= cells(c)
    if (left < 0) return `${line.slice(0, kept).trimEnd()}…`
    end += c.length
    if (left > 0) kept = end
  }
  return line
}

// How many characters stand before a word that the room alone would not show.
const LEAD = 8

// An entry's line, from a little before the word found where `room` cells would not reach it.
export const excerpt = ({ line, found }: Pick<Entry, 'line' | 'found'>, room: number): string => {
  if (fit(line, room).startsWith(line.slice(0, found.to))) return line
  const lead = line.slice(Math.max(0, found.from - LEAD), found.from).replace(/^[\udc00-\udfff]/, '').trimStart()
  return `…${lead}${line.slice(found.from)}`
}

// How long ago, in one short word.
export const age = (ms: number): string => {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m ago`
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h ago`
  return `${Math.floor(minutes / 60 / 24)}d ago`
}

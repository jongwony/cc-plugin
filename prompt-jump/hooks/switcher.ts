// Pure logic of the prompts window: no `$`, so tests call it directly.

import type { Prompt } from '../types'
import type { Transcript } from './transcript.ts'

// One row of the window: a prompt, its number in the whole list, and the line of it to show.
export type Entry = { prompt: Prompt; number: number; line: string }

const parts = (filter: string): string[] => filter.toLowerCase().split(/\s+/).filter(w => w !== '')

export const isMatch = (text: string, filter: string): boolean => {
  const lower = text.toLowerCase()
  return parts(filter).every(w => lower.includes(w))
}

// How much of a line a row holds, and how much of that stands before a word found further on.
const LINE_CAP = 300
const LEAD = 20

// The line of a prompt that shows why it matches: its first, or where that lacks a word of the
// filter, the first line that holds one, from a little before the word where it is a long one.
export const excerpt = (first: string, text: string, filter: string): string => {
  const missing = parts(filter).filter(w => !first.toLowerCase().includes(w))
  for (const line of missing.length > 0 ? text.split('\n').map(l => l.trim()) : []) {
    const at = missing.map(w => line.toLowerCase().indexOf(w)).find(i => i >= 0)
    if (at === undefined) continue
    const from = line.length > LINE_CAP ? Math.max(0, at - LEAD) : 0
    return `${from > 0 ? '…' : ''}${line.slice(from, from + LINE_CAP)}`
  }
  return first
}

// The prompts the filter lets through, in the session's order.
export const entries = (transcript: Transcript, filter: string): Entry[] =>
  transcript.prompts.flatMap((prompt, i) => {
    const text = transcript.whole(prompt)
    return isMatch(text, filter) ? [{ prompt, number: i + 1, line: excerpt(prompt.text, text, filter) }] : []
  })

// The chosen entry, as an index: the one the person moved to, else the nearest at or above the
// prompt the band points at, else the first; -1 where there is none.
export const chosen = (list: readonly Entry[], index: number, moved: string | undefined): number => {
  const at = list.findIndex(x => x.prompt.id === moved)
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
  if (cells(line) <= room) return line
  let kept = ''
  let left = room - 1
  for (const c of line) {
    left -= cells(c)
    if (left < 0) break
    kept += c
  }
  return `${kept.trimEnd()}…`
}

// How long ago, in one short word.
export const age = (ms: number): string => {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m ago`
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h ago`
  return `${Math.floor(minutes / 60 / 24)}d ago`
}

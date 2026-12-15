// Pure logic of the prompt-jump band: no `$`, so tests call it directly.

export type Direction = 'up' | 'down'

export type KeyLike = { key: string; meta?: true; shift?: true; ctrl?: true; component?: string }

// opt+{ and opt+}: Rex sends them as meta+shift+[ / ]; other terminals as meta+{ / }.
// The hooks register on these keys alone, so `direction` and the registration read one list.
export const KEYS = ['[', ']', '{', '}'] as const

export const direction = (e: KeyLike): Direction | null => {
  if (!e.meta || e.ctrl) return null
  if ((e.key === '[' && e.shift) || e.key === '{') return 'up'
  if ((e.key === ']' && e.shift) || e.key === '}') return 'down'
  return null
}

export type Step =
  | { kind: 'row'; cursor: number }
  | { kind: 'bottom' }
  | { kind: 'none' }

export const step = (cursor: number | null, count: number, dir: Direction): Step => {
  if (count === 0) return { kind: 'none' }
  if (dir === 'up') {
    if (cursor === null) return { kind: 'row', cursor: count - 1 }
    return { kind: 'row', cursor: Math.max(0, Math.min(count - 1, cursor - 1)) }
  }
  if (cursor === null) return { kind: 'none' }
  if (cursor + 1 >= count) return { kind: 'bottom' }
  return { kind: 'row', cursor: cursor + 1 }
}

// A stored cursor that no longer indexes the list (a reload or a swap emptied it) reads as live.
export const within = (at: number | null | undefined, count: number): number | null =>
  at !== null && at !== undefined && at >= 0 && at < count ? at : null

// What a key does: null lets it go on (not a jump key, or the band is off the fullscreen
// layout, where Claude Code does not scroll the transcript). The bottom step rewrites the
// key's action to `scroll:bottom`, which `ui.key` allows at the prompt alone: from the
// focused band, opt+} stops at the newest prompt and the key goes on.
export type Jump = Exclude<Step, { kind: 'none' }>

export const jumpFor = (e: KeyLike, isFullscreen: boolean, cursor: number | null | undefined, count: number): Jump | null => {
  const dir = direction(e)
  if (!dir || !isFullscreen) return null
  const s = step(within(cursor, count), count, dir)
  if (s.kind === 'none') return null
  if (s.kind === 'bottom' && e.component !== 'Prompt') return null
  return s
}

const PERSON = new Set(['composer', 'bridge', 'sdk'])

// The person's own origins: the prompts the band counts, and the submissions that return it to live.
export const isPerson = (originKind: string | undefined): boolean =>
  originKind !== undefined && PERSON.has(originKind)

export const keeps = (requestId: string, originKind: string): boolean =>
  requestId !== 'placeholder' && requestId !== '' && isPerson(originKind)

export const firstLine = (text: string, max = 120): string => {
  const line = (text.split('\n').find(l => l.trim() !== '') ?? '').trim()
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

export const LIST_CAP = 8

// The slice of prompts the expanded band lists: the newest LIST_CAP, or a window holding the cursor.
export const span = (count: number, cursor: number | null, cap = LIST_CAP): { start: number; end: number } => {
  const end = count
  const start = Math.max(0, end - cap)
  if (cursor === null || cursor >= start) return { start, end }
  const s = Math.max(0, cursor - Math.floor(cap / 2))
  return { start: s, end: Math.min(count, s + cap) }
}

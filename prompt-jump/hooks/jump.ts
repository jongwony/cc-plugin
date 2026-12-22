// Pure logic of the prompt-jump band: no `$`, so tests call it directly.

import type { Prompt } from '../types'

export type Direction = 'up' | 'down'

// Whether a key held with Meta is opt+{ or opt+}: a terminal that names it by its bracket says
// Shift was held, and opt+[ is another key.
export const isJumpKey = (e: { key: string; shift?: true; ctrl?: true }): boolean =>
  !e.ctrl && (e.key === '{' || e.key === '}' || ((e.key === '[' || e.key === ']') && e.shift === true))

const PERSON = new Set(['composer', 'bridge', 'sdk'])

// Whether the person sent a row, by its origin's kind; undefined where the engine cannot name it.
export const isPerson = (kind: string): boolean | undefined =>
  kind === 'unclassified' ? undefined : PERSON.has(kind)

// `$.session.messages` rows carry no origin. Of its user rows, these are the ones the engine
// wrote; what the person typed carries no such opening (a skill's command opens on
// `<command-message>`, a command that never reached the model on `<command-name>`).
const ENGINE_ROW =
  /^\s*(<(task-notification|command-name|local-command-\w+|bash-(input|stdout|stderr)|teammate-message|cross-session-message|channel|artifact-content-authored-by-others)\b|\[Request interrupted by user|This session is being continued from a previous conversation)/

export const isEngineRow = (text: string): boolean => ENGINE_ROW.test(text)

const tag = (text: string, name: string): string | undefined =>
  text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]?.trim()

// A prompt's one-line label: its first line, `/name args` for a skill's command, and the
// person's own words for a prompt delivered into a running turn.
export const label = (text: string, max = 120): string => {
  const command = /^\s*<command-message>/.test(text) ? tag(text, 'command-name') : undefined
  const own = command !== undefined
    ? `${command} ${tag(text, 'command-args') ?? ''}`
    : text.replace(/^<system-reminder>\nThe user sent a new message while you were working:\n/, '')
  const line = (own.split('\n').find(l => l.trim() !== '') ?? '').trim()
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

// One id per message: a drawn row's id ends in a block's index where the message holds
// several blocks, and a tool group's opens on `collapsed-`.
export const messageKey = (id: string): string => {
  const bare = id.replace(/^collapsed-/, '')
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(bare) ? bare.slice(0, 23) : bare
}

export type Message = {
  uuid?: string | undefined
  role: string
  text: string
  toolUses?: readonly { tool_use_id: string }[] | undefined
  toolResults?: readonly unknown[] | undefined
}

export type OnScreen = { first: number; last: number; of: number }

export type Step = { kind: 'prompt'; prompt: Prompt } | { kind: 'bottom' }

// The transcript the band points into. Order and membership come from the session's messages
// (a snapshot, then each row as it is appended); where the person is comes from the rows the
// terminal reports on screen; the one thing kept besides is the prompt a jump chose.
export class Transcript {
  prompts: Prompt[] = []
  // At the foot, by the band's view.
  isLive = true
  #places = new Map<string, number>()
  #next = 0
  // The drawn rows on screen, by drawn id.
  #shown = new Map<string, { at: number; first: number }>()
  // The topmost row last known on screen, for a screen that holds none the session lists.
  #top: { at: number; first: number } | undefined
  #chosen: { prompt: Prompt; wasShown: boolean } | undefined

  restart(messages: readonly Message[]): void {
    this.prompts = []
    this.#places.clear()
    this.#next = 0
    this.#chosen = undefined
    this.#top = undefined
    this.#shown.clear()
    for (const m of messages) {
      if (m.uuid === undefined) continue
      const isPrompt = m.role === 'user' && !m.toolResults?.length && !isEngineRow(m.text)
      this.add(m.uuid, isPrompt ? m.text : undefined, m.toolUses?.map(t => t.tool_use_id))
    }
  }

  // Takes the next row of the conversation; `text` is given for a prompt of the person's.
  add(uuid: string, text?: string, toolUses: readonly string[] = []): void {
    const key = messageKey(uuid)
    if (this.#places.has(key)) return
    const at = this.#next++
    this.#places.set(key, at)
    for (const id of toolUses) this.#places.set(id, at)
    if (text !== undefined && label(text) !== '') this.prompts.push({ id: uuid, text: label(text), at })
  }

  // The choice is over: the person sent something new, or went to the bottom.
  release(): void {
    this.#chosen = undefined
  }

  // A drawn user row names its sender, which a snapshot's row does not, and its text as shown.
  drawn(id: string, kind: string, text: string): void {
    const at = this.#places.get(messageKey(id))
    const person = isPerson(kind)
    if (at === undefined || person === undefined) return
    const i = this.prompts.findIndex(p => p.at === at)
    if (!person) {
      if (i >= 0) this.prompts.splice(i, 1)
      if (this.#chosen?.prompt.at === at) this.#chosen = undefined
    } else if (label(text) !== '') {
      if (i >= 0) this.prompts[i]!.text = label(text)
      else {
        const before = this.prompts.findIndex(p => p.at > at)
        this.prompts.splice(before < 0 ? this.prompts.length : before, 0, { id, text: label(text), at })
      }
    }
  }

  // Which part of a drawn row is on screen: null for none, undefined for not known yet.
  // Rows that leave by a far move say nothing. A row cut at its top is the topmost on
  // screen, and one cut at its bottom the last, so either drops whatever it rules out.
  report(id: string, onScreen: OnScreen | null | undefined): void {
    const at = this.#places.get(messageKey(id))
    if (at === undefined) return
    const chosen = this.#chosen
    if (!onScreen) {
      this.#shown.delete(id)
      if (onScreen === null && chosen?.prompt.at === at && chosen.wasShown) this.#chosen = undefined
    } else {
      this.#shown.set(id, { at, first: onScreen.first })
      if (chosen?.prompt.at === at) chosen.wasShown = true
      if (onScreen.first > 0) this.#leave(row => row < at)
      if (onScreen.last < onScreen.of - 1) this.#leave(row => row > at)
    }
    this.#settle()
  }

  #leave(isGone: (at: number) => boolean): void {
    for (const [id, row] of this.#shown) if (isGone(row.at)) this.#shown.delete(id)
    if (this.#chosen && isGone(this.#chosen.prompt.at)) this.#chosen = undefined
  }

  #settle(): void {
    let top: { at: number; first: number } | undefined
    for (const row of this.#shown.values()) if (!top || row.at < top.at) top = row
    if (top) this.#top = top
  }

  // The band's view. Reaching the foot ends a jump's choice, whoever moved there; true when it
  // did, and the rows on screen are to be reported afresh.
  look(isScrolledBack: boolean): boolean {
    const isArriving = !isScrolledBack && !this.isLive
    this.isLive = !isScrolledBack
    if (isArriving) {
      this.#chosen = undefined
      this.#shown.clear()
      this.#top = undefined
    }
    return isArriving
  }

  // A jump to a prompt, chosen before the scroll is asked: a second key steps on from it.
  choose(prompt: Prompt): void {
    this.#chosen = { prompt, wasShown: false }
  }

  // The scroll moved the view there: what was on screen before says nothing any more.
  land(prompt: Prompt): void {
    this.#shown.clear()
    this.#top = { at: prompt.at, first: 0 }
  }

  // The prompt the band points at, as an index: the jump's choice; at the foot the newest;
  // scrolled back, the prompt whose exchange stands at the top of the screen.
  get index(): number {
    if (this.#chosen) return this.prompts.indexOf(this.#chosen.prompt)
    const top = this.#top
    if (this.isLive || !top) return this.prompts.length - 1
    return Math.max(0, this.prompts.findLastIndex(p => p.at <= top.at))
  }

  get isAtPrompt(): boolean {
    return this.#chosen !== undefined || !this.isLive
  }

  // Where a key goes: null where there is nowhere to go.
  step(direction: Direction): Step | null {
    const { prompts } = this
    if (prompts.length === 0) return null
    const to = (i: number): Step => (i < prompts.length ? { kind: 'prompt', prompt: prompts[Math.max(0, i)]! } : { kind: 'bottom' })
    if (this.#chosen) return to(this.index + (direction === 'up' ? -1 : 1))
    const top = this.#top
    if (this.isLive || !top) return direction === 'up' ? to(prompts.length - 1) : null
    if (direction === 'up') return to(prompts.findLastIndex(p => p.at < top.at || (p.at === top.at && top.first > 0)))
    const below = prompts.findIndex(p => p.at > top.at)
    return to(below < 0 ? prompts.length : below)
  }
}

export const LIST_CAP = 8

// The slice of prompts the expanded band lists: the newest `cap`, or a window holding `index`.
export const span = (count: number, index: number, cap = LIST_CAP): { start: number; end: number } => {
  const start = Math.max(0, count - cap)
  if (index >= start) return { start, end: count }
  const from = Math.max(0, index - Math.floor(cap / 2))
  return { start: from, end: Math.min(count, from + cap) }
}

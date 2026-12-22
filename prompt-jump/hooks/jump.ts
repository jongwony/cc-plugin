// Pure logic of the prompt-jump band: no `$`, so tests call it directly.

import type { Prompt } from '../types'

export type Direction = 'up' | 'down'

// Whether a key the hooks matched, held with Meta, is opt+{ or opt+}: a terminal that names it
// by its bracket says Shift was held, and opt+[ is another key.
export const isJumpKey = (e: { key: string; shift?: true; ctrl?: true }): boolean =>
  !e.ctrl && (e.shift === true || !'[]'.includes(e.key))

const PERSON = new Set(['composer', 'bridge', 'sdk'])

// Whether the person sent a row, by its origin's kind; undefined where the engine cannot name it.
export const isPerson = (kind: string): boolean | undefined =>
  kind === 'unclassified' ? undefined : PERSON.has(kind)

// `$.session.messages` rows carry no origin. Of its user rows, these are the ones the engine
// wrote; what the person typed carries no such opening (a skill's command opens on
// `<command-message>`, a command that never reached the model on `<command-name>`).
const ENGINE_ROW =
  /^\s*(<(task-notification|command-name|local-command-\w+|bash-(input|stdout|stderr)|teammate-message|cross-session-message|channel|artifact-content-authored-by-others)\b|\[Request interrupted by user|Another Claude session sent a message:|This session is being continued from a previous conversation)/

export const isEngineRow = (text: string): boolean => ENGINE_ROW.test(text)

const tag = (text: string, name: string): string | undefined =>
  text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]?.trim()

// What opens a conversation that was compacted: the rows before it are drawn and not listed.
const SUMMARY = /^\s*(<artifact-content-authored-by-others\s*\/>\s*)?This session is being continued from a previous conversation/

// The most rows one read of the session's messages gives.
export const READ_CAP = 4096

const isSkillCommand = (text: string): boolean => /^\s*<command-message>/.test(text)

// A prompt's one-line label: its first line, `/name args` for a skill's command, and the
// person's own words for a prompt delivered into a running turn, without the tags of a paste.
export const label = (text: string, max = 120): string => {
  const command = isSkillCommand(text) ? tag(text, 'command-name') : undefined
  const own = command !== undefined
    ? `${command} ${tag(text, 'command-args') ?? ''}`
    : text.replace(/^<system-reminder>\nThe user sent a new message while you were working:\n/, '').replace(/<\/?pasted_content\b[^>]*>/g, '')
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

// One row of the conversation; `text` is given for a prompt of the person's.
export type Row = { uuid: string; text?: string | undefined; toolUses: readonly string[] }

// One drawn row on screen: its message's place, and the part of it that shows.
type Shown = { at: number } & OnScreen

// The transcript the band points into. Order and membership come from the session's messages
// (a snapshot, then each row as it is appended); where the person is comes from the rows the
// terminal reports on screen; the one thing kept besides is the prompt a jump chose.
export class Transcript {
  prompts: Prompt[] = []
  // Moves with every change to `prompts`.
  revision = 0
  // At the foot, by the band's view.
  isLive = true
  #rows: Row[] = []
  #places = new Map<string, number>()
  // Whether rows the session does not list are drawn above the first it does.
  #hasEarlier = false
  // Whether the person sent a row, by its message, as its arrival or its drawing told: a
  // snapshot does not say, so this outlives one.
  #senders = new Map<string, boolean>()
  // The last report of each row with text on screen, by component and drawn id, and the
  // place of the latest.
  #shown = new Map<string, Shown>()
  #latest = 0
  // The topmost row last known on screen, for a screen that shows none the session lists.
  #top: { at: number; first: number } | undefined
  // The jump's choice. `isLanding` until its row has reported on screen; `move` until the band
  // has been drawn after the scroll, since the scroll itself may reach the foot.
  #choice: { prompt: Prompt; isLanding: boolean; move: 'asked' | 'landed' | 'over' } | undefined

  // Takes the conversation as the session now holds it, and the rows that arrived while it was
  // read. A snapshot lists no prompt sent into a running turn and none from before a
  // compaction, so what was known up to a row it still lists stays in its place.
  restart(messages: readonly Message[], arrived: readonly Row[] = []): void {
    for (const row of arrived) this.#senders.set(messageKey(row.uuid), row.text !== undefined)
    const known = this.#rows
    const rows: Row[] = []
    let taken = 0
    for (const m of messages) {
      if (m.uuid === undefined) continue
      const at = this.#places.get(messageKey(m.uuid))
      if (at === undefined) {
        const isPrompt = m.role === 'user' && !m.toolResults?.length &&
          (this.#senders.get(messageKey(m.uuid)) ?? !isEngineRow(m.text))
        rows.push({ uuid: m.uuid, text: isPrompt ? m.text : undefined, toolUses: m.toolUses?.map(t => t.tool_use_id) ?? [] })
      } else if (at >= taken) {
        rows.push(...known.slice(taken, at + 1))
        taken = at + 1
      }
    }
    const isSameStart = rows[0] !== undefined && rows[0] === known[0]
    this.#hasEarlier = isSameStart ? this.#hasEarlier : messages.length >= READ_CAP || SUMMARY.test(messages[0]?.text ?? '')
    this.prompts = []
    this.revision += 1
    this.#rows = []
    this.#places.clear()
    this.#leaveScreen()
    this.#choice = undefined
    for (const row of [...rows, ...arrived]) this.#place(row)
  }

  // Takes the next row of the conversation as it arrives. At the foot the view goes to a new
  // prompt, so a jump's choice is over there.
  add(row: Row): void {
    this.#senders.set(messageKey(row.uuid), row.text !== undefined)
    this.#place(row)
    if (row.text !== undefined && this.isLive) this.#choice = undefined
  }

  #place(row: Row): void {
    const key = messageKey(row.uuid)
    if (this.#places.has(key)) return
    const at = this.#rows.push(row) - 1
    this.#places.set(key, at)
    for (const id of row.toolUses) this.#places.set(id, at)
    if (row.text !== undefined) this.#list(at, row.text)
  }

  // The engine draws a skill's command itself: no row of it reports.
  #list(at: number, text: string): void {
    const line = label(text)
    if (line === '' || this.prompts.some(p => p.at === at)) return
    const after = this.prompts.findIndex(p => p.at > at)
    const prompt = { id: this.#rows[at]!.uuid, text: line, at, isReporting: !isSkillCommand(text) }
    this.prompts.splice(after < 0 ? this.prompts.length : after, 0, prompt)
    this.revision += 1
  }

  // A drawn user row names its sender, which a snapshot's row does not, and shows a prompt
  // without the frame the model reads it in.
  drawn(id: string, kind: string, text: string): void {
    const key = messageKey(id)
    const at = this.#places.get(key)
    const person = isPerson(kind)
    if (at === undefined || person === undefined) return
    this.#senders.set(key, person)
    this.#rows[at] = { ...this.#rows[at]!, text: person ? text : undefined }
    const i = this.prompts.findIndex(p => p.at === at)
    if (person && i < 0) this.#list(at, text)
    if (person && this.prompts[i]?.text.startsWith('<system-reminder>') && label(text) !== '') {
      this.prompts[i]!.text = label(text)
      this.revision += 1
    }
    if (person || i < 0) return
    this.prompts.splice(i, 1)
    this.revision += 1
    if (this.#choice?.prompt.at === at) this.#choice = undefined
  }

  #leaveScreen(): void {
    this.#shown.clear()
    this.#top = undefined
  }

  // Which part of a drawn row is on screen: null for none, undefined for not known yet. Row 0
  // is the blank one the engine draws above a message, so a message showing that alone shows
  // nothing. A row cut at its top is the topmost on screen, and one cut at its bottom the last:
  // either drops whatever it rules out. A call's row and its result's share an id, so the
  // component tells them apart. The session lists every reply, so one it does not list stands
  // above the first row it does.
  report(component: string, id: string, onScreen: OnScreen | null | undefined): void {
    const at = this.#places.get(messageKey(id)) ?? (this.#hasEarlier && component === 'AssistantMessage' ? -1 : undefined)
    if (at === undefined) return
    const row = `${component} ${id}`
    if (onScreen && (onScreen.last > 0 || onScreen.of === 1)) {
      this.#shown.set(row, { at, ...onScreen })
      this.#latest = at
      if (this.#choice?.prompt.at === at) this.#choice.isLanding = false
    } else this.#shown.delete(row)
    if (!onScreen) return
    const { first, last, of } = onScreen
    for (const [other, { at: place }] of this.#shown) {
      if ((first > 0 && place < at) || (last < of - 1 && place > at)) this.#shown.delete(other)
    }
  }

  // The rows on screen, top to bottom. Rows that leave by a far move say nothing, so a row
  // counts only where no prompt that would have reported stands unseen between it and the latest.
  get #screen(): Shown[] {
    const rows = [...this.#shown.values()].sort((a, b) => a.at - b.at)
    const seen = new Set(rows.map(r => r.at))
    const gaps = this.prompts.filter(p => p.isReporting && !seen.has(p.at)).map(p => p.at)
    const isBeside = (at: number) => !gaps.some(g => (g > at && g < this.#latest) || (g < at && g > this.#latest))
    const screen = rows.filter(r => isBeside(r.at))
    if (screen[0]) this.#top = screen[0]
    return screen
  }

  // The prompt a jump chose, while nothing on screen says it has left.
  get #chosen(): Prompt | undefined {
    if (!this.#choice) return undefined
    const { prompt, isLanding } = this.#choice
    const screen = this.#screen
    const [top, foot] = [screen[0], screen.at(-1)]
    if (!top || !foot) return isLanding ? prompt : undefined
    if (prompt.isReporting && !isLanding) return screen.some(r => r.at === prompt.at) ? prompt : undefined
    const isAbove = top.at > prompt.at && top.first > 0
    const isBelow = foot.at < prompt.at && foot.last < foot.of - 1
    return isAbove || isBelow ? undefined : prompt
  }

  // The band is drawn on its view. A choice that has left the screen is over, and so is one
  // the person leaves by reaching the foot; the jump's own scroll may end there and keep it.
  // True on reaching the foot: the rows on screen are to be reported afresh.
  look(isScrolledBack: boolean): boolean {
    const isArriving = !isScrolledBack && !this.isLive
    this.isLive = !isScrolledBack
    if (this.#choice && (isArriving ? this.#choice.move === 'over' : !this.#chosen)) this.#choice = undefined
    if (isArriving) {
      this.#leaveScreen()
      if (this.#choice) this.#choice.isLanding = true
    }
    if (this.#choice?.move === 'landed') this.#choice.move = 'over'
    return isArriving
  }

  // A jump to a prompt, chosen before the scroll is asked: a second key steps on from it.
  choose(prompt: Prompt): void {
    this.#choice = { prompt, isLanding: true, move: 'asked' }
  }

  // The scroll moved the view there: what was on screen before says nothing any more.
  land(prompt: Prompt): void {
    this.#shown.clear()
    this.#top = { at: prompt.at, first: 0 }
    if (this.#choice?.prompt === prompt) this.#choice.move = 'landed'
  }

  // The choice is over: its scroll was refused, or the person went on to the bottom.
  release(): void {
    this.#choice = undefined
  }

  // The prompt the band points at, as an index: the jump's choice; at the foot the newest;
  // scrolled back, the prompt whose exchange stands at the top of the screen.
  get index(): number {
    const chosen = this.#chosen
    if (chosen) return this.prompts.indexOf(chosen)
    const top = this.#standing
    return top ? Math.max(0, this.prompts.findLastIndex(p => p.at <= top.at)) : this.prompts.length - 1
  }

  get isAtPrompt(): boolean {
    return !this.isLive || this.#chosen !== undefined
  }

  // The top of the screen, scrolled back.
  get #standing(): { at: number; first: number } | undefined {
    return this.isLive ? undefined : (this.#screen[0] ?? this.#top)
  }

  // Where a key goes: null where there is nowhere to go.
  step(direction: Direction): Step | null {
    const { prompts } = this
    if (prompts.length === 0) return null
    const to = (i: number): Step => (i < prompts.length ? { kind: 'prompt', prompt: prompts[Math.max(0, i)]! } : { kind: 'bottom' })
    if (this.#chosen) return to(this.index + (direction === 'up' ? -1 : 1))
    const top = this.#standing
    if (!top) return direction === 'up' ? to(prompts.length - 1) : null
    // A prompt whose text is cut at the top of the screen is returned to before the one above it.
    if (direction === 'up') {
      const above = prompts.findLastIndex(p => p.at < top.at || (p.at === top.at && top.first > 1))
      return above < 0 ? null : to(above)
    }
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
  return { start: from, end: from + cap }
}

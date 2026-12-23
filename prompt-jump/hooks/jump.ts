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
// wrote, the first of them where a turn of someone else's opens or the person's ends; what the
// person typed carries no such opening (a skill's command opens on `<command-message>`, a
// command that never reached the model on `<command-name>`).
const TURN_ROW =
  /^\s*(<(task-notification|teammate-message|cross-session-message|channel)\b|\[Request interrupted by user|Another Claude session sent a message:)/
const NOTE_ROW =
  /^\s*(<(command-name|local-command-\w+|bash-(input|stdout|stderr)|artifact-content-authored-by-others)\b|This session is being continued from a previous conversation)/

export const isEngineRow = (text: string): boolean => TURN_ROW.test(text) || NOTE_ROW.test(text)

const tag = (text: string, name: string): string | undefined =>
  text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]?.trim()

// What opens a conversation that was compacted: the rows before it are drawn and not listed.
const SUMMARY = /^\s*(<artifact-content-authored-by-others\s*\/>\s*)?This session is being continued from a previous conversation/

// The most rows one read of the session's messages gives.
export const READ_CAP = 4096

// What the model reads around a prompt sent into a running turn, whose own words stand inside
// it, or ahead of one that waited until the turn was stopped.
const FRAME_OPEN = /^<system-reminder>\nThe user sent [^\n]*\n(<\/system-reminder>\s*)?/
const FRAME_CLOSE = /\n\n[^\n]*\n<\/system-reminder>\s*$/

const isSkillCommand = (text: string): boolean => /^\s*<command-message>/.test(text)

// The person's own words in a prompt: `/name args` for a skill's command, and a prompt
// delivered into a running turn without the frame the model reads it in, both without the tags
// of a paste. A Text refuses control characters, a tab included.
export const words = (text: string): string => {
  const command = isSkillCommand(text) ? tag(text, 'command-name') : undefined
  const own = command !== undefined
    ? `${command} ${tag(text, 'command-args') ?? ''}`
    : (FRAME_OPEN.test(text) ? text.replace(FRAME_OPEN, '').replace(FRAME_CLOSE, '') : text).replace(/<\/?pasted_content\b[^>]*>/g, '')
  return own.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]+/g, ' ').trim()
}

const clip = (line: string, max: number): string => (line.length > max ? `${line.slice(0, max - 1)}…` : line)

// A prompt's one-line label: the first line of its words.
export const label = (text: string, max = 120): string =>
  clip(words(text).split('\n')[0]!.trim(), max)

// A reply's first paragraph, on one line, without the marks Markdown draws nothing for.
const opening = (text: string, max = 300): string =>
  clip(words(text.trimStart().slice(0, 4 * max)).split(/\n\s*\n/)[0]!.replace(/^#+\s|\*\*|`+/gm, '').replace(/\s+/g, ' '), max)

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

// One row of the conversation; `text` is given for a prompt of the person's, and `isDelivery`
// for one sent into a running turn, which no snapshot lists; `isTurn` where anyone else's turn
// opens, or the one before is known to have ended; `reply` for one of Claude's that
// holds text; `time` where it is known when the row came, in milliseconds since the epoch.
export type Row = {
  uuid: string
  text?: string | undefined
  toolUses: readonly string[]
  isDelivery?: boolean
  isTurn?: boolean
  reply?: string | undefined
  time?: number | undefined
}

// One jump: the prompt it chose, as it is listed while the jump's choice stands. `move` until
// the band has been drawn after the scroll, since the scroll itself may reach the foot; `isSeen`
// once the prompt's row has reported on screen.
export type Jump = { prompt: Prompt; move: 'asked' | 'landed' | 'over'; isSeen: boolean }

// A drawn row's last report: its message's place, how much of its top is cut, whether its
// bottom is, and when it came among the reports.
type Shown = { at: number; first: number; isCutBelow: boolean; order: number }

// The transcript the band points into. Order and membership come from the session's messages
// (a snapshot, then each row as it is appended); where the person is comes from the rows the
// terminal reports on screen; the one thing kept besides is the prompt a jump chose.
export class Transcript {
  prompts: Prompt[] = []
  // Moves with every change to `prompts`, and when the newest one gets its reply.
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
  // The last report of each row with text on screen, by component and drawn id.
  #shown = new Map<string, Shown>()
  #reports = 0
  // The first report that answers the last question to every row, and what was last heard.
  #asked = 0
  #heard = ''
  // Where the top of the screen was last known to stand.
  #top: { at: number; first: number } | undefined
  // An agent's transcript is in view: the rows that report are its own.
  #isAway = false
  // The jump whose choice stands.
  #choice: Jump | undefined
  // The prompts still in the frame the model reads them in, until their row is drawn.
  #framed = new Set<number>()

  // Takes the conversation as the session now holds it, and the rows that arrived while it was
  // read. A snapshot lists no prompt sent into a running turn and none from before a
  // compaction, so what was known up to a row it still lists stays in its place. After a turn
  // was stopped, so do the prompts sent into it: only a row the snapshot would list is gone.
  restart(messages: readonly Message[], arrived: readonly Row[] = [], isStopped = false): void {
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
        rows.push({
          uuid: m.uuid,
          text: isPrompt ? m.text : undefined,
          toolUses: m.toolUses?.map(t => t.tool_use_id) ?? [],
          isTurn: m.role === 'user' && !m.toolResults?.length && TURN_ROW.test(m.text),
          reply: m.role === 'assistant' ? m.text : undefined,
        })
      } else if (at >= taken) {
        rows.push(...known.slice(taken, at + 1))
        taken = at + 1
      }
    }
    if (isStopped && taken > 0) rows.push(...known.slice(taken).filter(r => r.isDelivery))
    const isSameStart = rows[0] !== undefined && rows[0] === known[0]
    this.#hasEarlier = isSameStart ? this.#hasEarlier : messages.length >= READ_CAP || SUMMARY.test(messages[0]?.text ?? '')
    this.#take([...rows, ...arrived])
  }

  // Takes the conversation as the transcript file records it: a row the session does not list
  // goes right before the next one it does, and those it does get their time.
  restore(recorded: readonly Row[]): void {
    const known = this.#rows
    const rows: Row[] = []
    let unlisted: Row[] = []
    let taken = 0
    for (const row of recorded) {
      const at = this.#places.get(messageKey(row.uuid))
      if (at === undefined) unlisted.push(row)
      else {
        known[at]!.time ??= row.time
        if (at < taken) continue
        rows.push(...known.slice(taken, at), ...unlisted, known[at]!)
        unlisted = []
        taken = at + 1
      }
    }
    if (taken > 0) this.#take([...rows, ...unlisted, ...known.slice(taken)])
  }

  get ids(): string[] {
    return this.#rows.map(r => r.uuid)
  }

  #take(rows: readonly Row[]): void {
    this.prompts = []
    this.revision += 1
    this.#rows = []
    this.#places.clear()
    this.#framed.clear()
    for (const row of rows) this.#place(row)
    this.#leaveScreen()
    const chosen = this.prompts.find(p => p.id === this.#choice?.prompt.id)
    if (this.#choice && chosen) this.#choice.prompt = chosen
    else this.#choice = undefined
  }

  // Takes the next row of the conversation as it arrives. At the foot the view goes to a new
  // prompt, so a jump's choice is over there.
  add(row: Row): void {
    this.#senders.set(messageKey(row.uuid), row.text !== undefined)
    const newest = this.prompts.at(-1)
    const reply = newest && this.reply(newest)
    this.#place(row)
    if (newest && this.reply(newest) !== reply) this.revision += 1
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

  #list(at: number, text: string): void {
    const line = label(text)
    if (line === '' || this.prompts.some(p => p.at === at)) return
    const after = this.prompts.findIndex(p => p.at > at)
    this.prompts.splice(after < 0 ? this.prompts.length : after, 0, { id: this.#rows[at]!.uuid, text: line, at })
    this.revision += 1
    if (text.startsWith('<system-reminder>')) this.#framed.add(at)
  }

  // The person's whole words in a listed prompt.
  whole(prompt: Prompt): string {
    return words(this.#rows[prompt.at]?.text ?? '')
  }

  // The start of the first text Claude answered a listed prompt with in its turn, empty where
  // there is none.
  reply(prompt: Prompt): string {
    for (let at = prompt.at + 1; at < this.#rows.length; at += 1) {
      const row = this.#rows[at]!
      if (row.text !== undefined || row.isTurn) return ''
      if (row.reply?.trim()) return opening(row.reply)
    }
    return ''
  }

  // The rows from a prompt down that are sure to be drawn under their own id: each prompt, and
  // the last text of the reply to it. A text that a tool call follows can be drawn inside a group.
  climbable(prompt: Prompt): string[] {
    const ids: string[] = []
    let last: string | undefined
    for (const row of this.#rows.slice(prompt.at)) {
      if (row.text !== undefined) {
        if (last !== undefined) ids.push(last)
        ids.push(row.uuid)
        last = undefined
      } else if (row.toolUses.length > 0) last = undefined
      else if (row.reply?.trim()) last = row.uuid
    }
    return last === undefined ? ids : [...ids, last]
  }

  time(prompt: Prompt): number | undefined {
    return this.#rows[prompt.at]?.time
  }

  // A drawn user row names its sender, which a snapshot's row does not, and shows a prompt
  // without the frame the model reads it in. Several blocks draw several rows: the first one
  // to settle something settles it.
  drawn(id: string, kind: string, text: string): void {
    const key = messageKey(id)
    const at = this.#places.get(key)
    const person = isPerson(kind)
    if (at === undefined || person === undefined) return
    this.#senders.set(key, person)
    const row = this.#rows[at]!
    const i = this.prompts.findIndex(p => p.at === at)
    if (!person) {
      this.#rows[at] = { ...row, text: undefined }
      if (i < 0) return
      this.prompts.splice(i, 1)
      this.revision += 1
      if (this.#choice?.prompt.at === at) this.#choice = undefined
    } else if (i < 0) {
      this.#rows[at] = { ...row, text }
      this.#list(at, text)
    } else if (this.#framed.delete(at) && label(text) !== '') {
      this.#rows[at] = { ...row, text }
      this.prompts[i]!.text = label(text)
      this.revision += 1
    }
  }

  // What was on screen says nothing any more.
  #leaveScreen(): void {
    this.#shown.clear()
    this.#heard = ''
    this.#top = undefined
    if (this.#choice) this.#choice.isSeen = false
  }

  // Which part of a drawn row is on screen: null for none, undefined for not known yet. Row 0
  // is the blank one the engine draws above a message, so a message showing that alone shows
  // nothing. A call's row and its result's share an id, so the component tells them apart. The
  // session lists every reply, so one it does not list stands above the first row it does.
  report(component: string, id: string, onScreen: OnScreen | null | undefined): void {
    const at = this.#places.get(messageKey(id)) ?? (this.#hasEarlier && component === 'AssistantMessage' ? -1 : undefined)
    if (at === undefined || this.#isAway) return
    const row = `${component} ${id}`
    if (!onScreen || (onScreen.last === 0 && onScreen.of > 1)) this.#shown.delete(row)
    else this.#shown.set(row, { at, first: onScreen.first, isCutBelow: onScreen.last < onScreen.of - 1, order: this.#reports++ })
  }

  // The messages on screen, top to bottom. A row that leaves by a far move says nothing, so its
  // last report stands beside the new ones: the screen is what the latest report reaches
  // without passing a cut edge, a message cut at its top having nothing above it and one cut at
  // its bottom nothing below.
  get #screen(): Shown[] {
    const messages = new Map<number, Shown>()
    for (const row of this.#shown.values()) {
      const m = messages.get(row.at)
      messages.set(row.at, m ? {
        at: row.at,
        first: Math.max(m.first, row.first),
        isCutBelow: m.isCutBelow || row.isCutBelow,
        order: Math.max(m.order, row.order),
      } : row)
    }
    const rows = [...messages.values()].sort((a, b) => a.at - b.at)
    const latest = rows.reduce((l, r, i) => (r.order > rows[l]!.order ? i : l), 0)
    const isEdge = (above: Shown, below: Shown) => above.isCutBelow || below.first > 0
    let [from, to] = [latest, latest]
    while (from > 0 && !isEdge(rows[from - 1]!, rows[from]!)) from -= 1
    while (to < rows.length - 1 && !isEdge(rows[to]!, rows[to + 1]!)) to += 1
    return rows.slice(from, to + 1)
  }

  // The rows have reported what a move changed. Whatever the screen leaves out has left it for
  // good, and with it a jump's choice: one whose row reports is on screen while that row is; a
  // skill's command, which the engine draws itself, until an edge of the screen rules it out.
  settle(): void {
    const screen = this.#screen
    const [top, foot] = [screen[0], screen.at(-1)]
    if (!top || !foot) return
    this.#top = top
    const places = new Set(screen.map(m => m.at))
    for (const [id, row] of this.#shown) if (!places.has(row.at)) this.#shown.delete(id)
    const choice = this.#choice
    if (!choice || choice.move === 'asked') return
    const { at } = choice.prompt
    if (places.has(at)) choice.isSeen = true
    else if (choice.isSeen || (at < top.at && top.first > 0) || (at > foot.at && foot.isCutBelow)) this.#choice = undefined
  }

  // Every row on screen is about to report again: from here on, one that does not has left.
  ask(): void {
    this.#asked = this.#reports
  }

  // The rows are quiet. Where every one was asked, only those that answered are on screen. True
  // where they say what they said last: the view has not moved, or no longer moves.
  hear(isAnswer: boolean): boolean {
    if (isAnswer) for (const [id, row] of this.#shown) if (row.order < this.#asked) this.#shown.delete(id)
    const last = this.#heard
    this.#heard = [...this.#shown].map(([id, r]) => `${id} ${r.first} ${r.isCutBelow}`).sort().join()
    this.settle()
    return this.#heard === last
  }

  // The band is drawn on its view. Reaching the foot ends a jump's choice, except where the
  // jump's own scroll ends there. True where the rows on screen are to be reported afresh.
  look(isScrolledBack: boolean, isAway = false): boolean {
    const isBack = this.#isAway && !isAway
    this.#isAway = isAway
    if (isAway) return false
    const isArriving = !isScrolledBack && !this.isLive
    this.isLive = !isScrolledBack
    if (isArriving && this.#choice?.move === 'over') this.#choice = undefined
    if (isArriving || isBack) this.#leaveScreen()
    if (this.#choice?.move === 'landed') this.#choice.move = 'over'
    return isArriving || isBack
  }

  // A jump to the prompt now listed under an id, chosen before the scroll is asked: a second key
  // steps on from it. None where the prompt is gone.
  choose(id: string): Jump | undefined {
    const prompt = this.prompts.find(p => p.id === id)
    if (!prompt) return undefined
    this.#choice = { prompt, move: 'asked', isSeen: false }
    return this.#choice
  }

  // The jump's scroll moved the view. A later jump's choice stands over an earlier one's end.
  land(jump: Jump): void {
    if (this.#choice !== jump) return
    this.#leaveScreen()
    this.#top = { at: jump.prompt.at, first: 0 }
    jump.move = 'landed'
  }

  isChosen(jump: Jump): boolean {
    return this.#choice === jump
  }

  // The choice is over: its scroll was refused, or the person went on to the bottom. False
  // where a later jump has replaced it.
  release(jump = this.#choice): boolean {
    if (this.#choice !== jump) return false
    this.#choice = undefined
    return true
  }

  // The prompt the band points at, as an index: the jump's choice; at the foot the newest;
  // scrolled back, the prompt whose exchange stands at the top of the screen.
  get index(): number {
    if (this.#choice) return this.prompts.indexOf(this.#choice.prompt)
    const top = this.#standing
    return top ? Math.max(0, this.prompts.findLastIndex(p => p.at <= top.at)) : this.prompts.length - 1
  }

  get isAtPrompt(): boolean {
    return !this.isLive || this.#choice !== undefined
  }

  // The top of the screen, scrolled back.
  get #standing(): { at: number; first: number } | undefined {
    return this.isLive ? undefined : (this.#screen[0] ?? this.#top)
  }

  // Where a key goes: null where there is nowhere to go. It goes from the screen as the rows
  // have reported it by now, though they may not be quiet yet.
  step(direction: Direction): Step | null {
    this.settle()
    const { prompts } = this
    if (prompts.length === 0) return null
    const to = (i: number): Step => (i < prompts.length ? { kind: 'prompt', prompt: prompts[Math.max(0, i)]! } : { kind: 'bottom' })
    if (this.#choice) return to(this.index + (direction === 'up' ? -1 : 1))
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

// How many times in a row no page may come.
export const CLIMB_TRIES = 4

// Scrolls to the first of `rows` where Claude Code has not drawn it, and says whether it got
// there. It draws the rows before a compaction a page at a time, as the top of those it has
// comes on screen: so to the first row it has drawn, again, while that is another one each
// time. `scrollTo` says whether the row is drawn; `rest` waits for a page.
export const climb = async (
  rows: readonly string[],
  scrollTo: (id: string) => Promise<boolean>,
  rest: () => Promise<void>,
): Promise<boolean> => {
  let first = rows.length
  for (let still = 0; still < CLIMB_TRIES; ) {
    let [low, high] = [0, first]
    while (low < high) {
      const middle = Math.floor((low + high) / 2)
      if (await scrollTo(rows[middle]!)) high = middle
      else low = middle + 1
    }
    still = high < first ? 0 : still + 1
    first = high
    if (first < rows.length && (await scrollTo(rows[first]!)) && first === 0) return true
    await rest()
  }
  return false
}

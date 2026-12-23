// The prompts window: whether it is open, its filter, its field and the prompt chosen in it. This
// alone writes that state, and opens, closes and focuses the pane. It opens by the person's
// `/prompts`, opt+j and press on the band, and by nothing else: they alone call `open` and `toggle`.

import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Switcher } from '../types'
import { fill } from './feed.ts'
import { goTo, letGo } from './jumps.ts'
import { chosen, entries } from './switcher.ts'
import type { Entry } from './switcher.ts'
import { transcript } from './transcript.ts'

export const PANE = 'prompt-jump'

// The room it asks for: columns beside the transcript, rows above the prompt.
const COLUMNS = 56
const ROWS = 16

const EMPTY: Switcher = { filter: '', field: { turn: 0, text: '' } }

const state = atom({ plugin: 'prompt-jump', key: 'switcher' } as const, null)

const fieldKey = ({ field }: Switcher): string => `filter:${field.turn}`

// The prompts the filter lets through and which is chosen, as an index, -1 where there is none.
const choice = ({ filter, moved }: Switcher): { list: Entry[]; at: number } => {
  const list = entries(transcript, filter)
  return { list, at: chosen(list, transcript.index, moved) }
}

export async function isOpen($: EngineInterface): Promise<boolean> {
  return (await read($, state)) !== null
}

// What the pane shows: the field, the prompts listed of how many, and which is chosen, with its
// reply and its time.
export async function look($: EngineInterface) {
  const w = (await read($, state)) ?? EMPTY
  const { list, at } = choice(w)
  const prompt = transcript.prompts[(list[at]?.number ?? 0) - 1]
  return {
    field: { key: fieldKey(w), text: w.field.text },
    list,
    at,
    total: transcript.prompts.length,
    reply: prompt ? transcript.reply(prompt) : '',
    time: prompt && transcript.time(prompt),
  }
}

export async function open($: EngineInterface): Promise<void> {
  await update($, state, w => w ?? EMPTY)
  try {
    const answer = await $.ui.open({ id: PANE, title: 'Prompts', focus: true, closeOnEscape: true, rows: ROWS, columns: COLUMNS })
    if (!answer.isPlaced) throw answer.reason
    void fill($)
  } catch (error) {
    await closed($)
    $.ui.toast(`prompt-jump: the window could not open (${String(error)})`)
  }
}

// The plugin was loaded: a window open across it still wants the file's rows.
export async function loaded($: EngineInterface): Promise<void> {
  if (await isOpen($)) void fill($)
}

// The session went over to another conversation: `/clear` empties the state and leaves the pane,
// which goes too.
export async function swapped($: EngineInterface): Promise<void> {
  if (!(await isOpen($))) await $.ui.close({ id: PANE })
}

export async function toggle($: EngineInterface): Promise<void> {
  if (!(await isOpen($))) return open($)
  await closed($)
  await $.ui.close({ id: PANE })
}

// The person closes the pane.
export async function closed($: EngineInterface): Promise<void> {
  await update($, state, () => null)
}

// Puts the cursor in the field, where the window has the keys.
export async function type($: EngineInterface): Promise<void> {
  const w = await read($, state)
  if (w) await $.ui.focus({ requestId: PANE, key: fieldKey(w) })
}

export async function filterBy($: EngineInterface, filter: string): Promise<void> {
  await update($, state, w => w && { ...w, filter, moved: undefined })
}

// Moves the choice, which leaves the transcript where it is.
export async function move($: EngineInterface, by: number): Promise<void> {
  await update($, state, w => {
    if (!w) return w
    const { list, at } = choice(w)
    const to = list[Math.max(0, Math.min(list.length - 1, at + by))]
    return to ? { ...w, moved: to.id } : w
  })
}

// Enter in the field: draws it anew with its text, and jumps to the prompt chosen.
export async function submit($: EngineInterface, filter: string): Promise<void> {
  await update($, state, w => w && { ...w, filter, field: { turn: w.field.turn + 1, text: filter } })
  const w = await read($, state)
  if (!w) return
  const { list, at } = choice(w)
  if (list[at]) await jump($, list[at].id)
}

// A jump ends the person's move of the choice, which follows the band again; one that is refused
// leaves the choice on its prompt. A move made meanwhile stands. The scroll is asked first.
export async function jump($: EngineInterface, id: string): Promise<void> {
  const refusal = goTo($, id)
  await update($, state, w => w && { ...w, moved: undefined })
  if (await refusal) await update($, state, w => w && { ...w, moved: w.moved ?? id })
}

// opt+} past the newest prompt goes back to the bottom: a jump too, which ends the person's move
// of the choice.
export async function toBottom($: EngineInterface): Promise<void> {
  letGo($)
  await update($, state, w => w && { ...w, moved: undefined })
}

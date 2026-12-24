// What the transcript is told of the conversation: the session's own list at `start`, after a
// `swap` and once a turn has `stopped`, each row as it is appended, and, once a `fill` has asked
// for it, what the transcript file holds besides. This alone knows which reading stands and what is
// held back for it.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, EventOf } from 'claude-code'

import { changed } from './painter.ts'
import { recorded } from './record.ts'
import { isPerson, READ_CAP, transcript } from './transcript.ts'
import type { Row } from './transcript.ts'

// The rows that arrive while a conversation is swapped in or read: which one they belong to is
// known only after. The latest reading stands.
let arriving: Row[] | undefined
// Whether the file is wanted: from a `fill` until the session goes over to another conversation,
// which empties the plugin's state. A reload of the plugin and `/rewind` keep it.
const isWanted = atom({ plugin: 'prompt-jump', key: 'isFileWanted' } as const, false)
// The filling asked for the reading that stands.
let filling: object | undefined

const hold = (): Row[] => (arriving = [...(arriving ?? [])])

export async function start<R>($: EngineInterface, next: () => Promise<R>): Promise<R> {
  arriving ??= []
  const r = await next()
  await readSession($)
  return r
}

// A swap can stand though `next` rejects (a note beneath it was denied), so then too the
// conversation is read again; a skipped one changed nothing, unless it broke into a reading.
export async function swap<R extends { skip?: unknown }>($: EngineInterface, next: () => Promise<R>): Promise<R> {
  const isReading = arriving !== undefined
  const held = hold()
  try {
    const r = await next()
    if (r.skip === undefined || isReading) await readSession($)
    else if (arriving === held) {
      arriving = undefined
      for (const row of held) transcript.add(row)
      changed($)
    }
    return r
  } catch (error) {
    await readSession($)
    throw error
  }
}

// A prompt taken back with Esc leaves the conversation, and nothing else says so. A swap or a
// reading under way reads it anyway.
export async function stopped($: EngineInterface): Promise<void> {
  if (!arriving) await readSession($, true)
}

export function append($: EngineInterface, { door, message, origin, uuid }: EventOf['session.append']): void {
  const text = message.content.map(b => (b.type === 'text' ? b.text : '')).join('\n')
  const row: Row = {
    uuid,
    text: isPerson(origin.kind) === true && message.isMeta !== true ? text : undefined,
    toolUses: message.content.flatMap(b => (b.type === 'tool_use' && typeof b.id === 'string' ? [b.id] : [])),
    isTurn: door === 'prompt',
    isDelivery: door === 'delivery',
    reply: door === 'response' ? text : undefined,
    time: Date.now(),
  }
  if (arriving) arriving.push(row)
  else {
    transcript.add(row)
    changed($)
  }
}

// Adds what the transcript file holds of this conversation and the session does not list, now and
// after each reading of the session.
export async function fill($: EngineInterface): Promise<void> {
  await update($, isWanted, () => true)
  await fillOnce($)
}

// Once for a reading of the session.
async function fillOnce($: EngineInterface): Promise<void> {
  if (filling) return
  const mine = (filling = {})
  const rows = await recorded($, transcript.ids)
  if (filling !== mine) return
  transcript.restore(rows)
  changed($)
}

// Reads the conversation the session holds now, the newest rows one read gives, and takes the
// rows held back meanwhile. One that cannot be read counts as empty, so no prompt of another one
// stays.
async function readSession($: EngineInterface, isStopped = false): Promise<void> {
  const held = hold()
  const messages = await $.session.messages({ last: READ_CAP }).catch(error => ({ deny: String(error) }))
  if (arriving !== held) return
  arriving = undefined
  if (!Array.isArray(messages)) $.ui.log(`the session's messages could not be read: ${messages.deny}`, { to: 'debug' })
  transcript.restart(Array.isArray(messages) ? messages : [], held, isStopped)
  changed($)
  if (isStopped) return
  filling = undefined
  if (await read($, isWanted)) void fillOnce($)
}

// The transcript file: `recorded` gives the rows it holds of a conversation. Where the file is, how
// much of it is read and what form it has is known here alone.

import type { EngineInterface } from 'claude-code'

import { isEngineRow } from './transcript.ts'
import type { Row } from './transcript.ts'

// How much of the file's end is read, and how much of it at once (the most one read gives is
// 4 MiB).
const RECORD_BYTES = 256 * 1024 * 1024
const PIECE_BYTES = 4 * 1024 * 1024

// A row of the conversation as the file holds it, linked to the one before it: the first of
// `parents` that is there.
type Recorded = Row & { parents: string[] }

type Block = { type?: string; text?: string; id?: string }

const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? (content as Block[]).map(b => (b.type === 'text' && typeof b.text === 'string' ? b.text : '')).join('\n')
      : ''

// One line of the file, or undefined where it is no row of the main conversation. The file is
// Claude Code's own and promises no shape, so whatever does not read as expected is left out.
const parse = (line: string): Recorded | undefined => {
  if (!line.startsWith('{"parentUuid"')) return undefined
  try {
    const d = JSON.parse(line)
    if (typeof d.uuid !== 'string' || d.isSidechain === true) return undefined
    const content = d.message?.content
    const row: Recorded = {
      uuid: d.uuid,
      // A compaction that kept rows goes on from the last of them.
      parents: [d.parentUuid, d.compactMetadata?.preservedSegment?.tailUuid, d.logicalParentUuid].filter(p => typeof p === 'string'),
      toolUses: [],
      time: Date.parse(d.timestamp) || undefined,
    }
    // A row that opens a turn, whoever sent it, says where it came from.
    if (d.type === 'user' && typeof d.promptSource === 'string') row.isTurn = true
    if (d.type === 'assistant' && Array.isArray(content)) {
      row.reply = textOf(content)
      row.toolUses = (content as Block[]).flatMap(b => (b.type === 'tool_use' && b.id ? [b.id] : []))
    } else if (d.type === 'user' && !d.isMeta && !d.isCompactSummary && !(Array.isArray(content) && (content as Block[]).some(b => b.type === 'tool_result'))) {
      const text = textOf(content)
      if (d.origin?.kind === 'human' || (d.origin === undefined && !isEngineRow(text))) row.text = text
    } else if (d.type === 'attachment' && d.attachment?.type === 'queued_command' && d.attachment.origin?.kind === 'human') {
      row.text = textOf(d.attachment.prompt)
      row.isDelivery = true
    }
    return row
  } catch {
    return undefined
  }
}

// The conversation that ends at the newest of `ends` the file holds, first row first: what a
// rewind or a fork left behind is on no path to it.
const branch = (rows: ReadonlyMap<string, Recorded>, ends: readonly string[]): Recorded[] => {
  const path: Recorded[] = []
  const seen = new Set<string>()
  let at = rows.get(ends.findLast(id => rows.has(id)) ?? '')
  while (at && !seen.has(at.uuid)) {
    seen.add(at.uuid)
    path.push(at)
    at = at.parents.filter(p => !seen.has(p)).map(p => rows.get(p)).find(r => r !== undefined)
  }
  return path.reverse()
}

// The rows of the conversation that ends at the newest of `ids`, first row first; none where the
// file cannot be read.
export async function recorded($: EngineInterface, ids: readonly string[]): Promise<Row[]> {
  const rows = new Map<string, Recorded>()
  try {
    const { transcriptPath } = await $.session.info()
    const { size } = await $.fs.stat(transcriptPath)
    let rest = ''
    for (let offset = Math.max(0, size - RECORD_BYTES); offset < size; offset += PIECE_BYTES) {
      const lines = (rest + (await $.fs.read(transcriptPath, { offset, length: PIECE_BYTES }))).split('\n')
      rest = lines.pop() ?? ''
      for (const line of lines) {
        const row = parse(line)
        if (row) rows.set(row.uuid, row)
      }
    }
  } catch (error) {
    $.ui.log(`the transcript file could not be read: ${String(error)}`, { to: 'debug' })
    return []
  }
  return branch(rows, ids)
}

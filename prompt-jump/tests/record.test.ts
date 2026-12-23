import { expect, test } from 'claude-code/testing'
import { Transcript } from '../hooks/transcript.ts'
import { recorded } from '../hooks/record.ts'

const id = (n: number) => `${String(n).padStart(8, '0')}-2a38-4f21-b01d-87a0b4a134bf`
const at = '2026-01-02T03:04:05.000Z'
const line = (n: number, parent: number | null, extra: object) =>
  JSON.stringify({ parentUuid: parent === null ? null : id(parent), isSidechain: false, uuid: id(n), timestamp: at, ...extra })
const typed = (text: unknown, extra: object = {}) => ({ type: 'user', message: { role: 'user', content: text }, origin: { kind: 'human' }, ...extra })
const said = (text: string) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } })
const queued = (prompt: unknown, kind = 'human') => ({ type: 'attachment', attachment: { type: 'queued_command', prompt, origin: { kind } } })
const compacted = (n: number, last: number) => line(n, null, { type: 'system', subtype: 'compact_boundary', logicalParentUuid: id(last) })

// The rows a file of these lines gives of the conversation that ends at the newest of `ids`.
const read = (lines: string[], ids: string[]) => {
  const file = new TextEncoder().encode(lines.map(l => `${l}\n`).join(''))
  return recorded({
    session: { info: async () => ({ transcriptPath: '/t.jsonl' }) },
    fs: {
      stat: async () => ({ size: file.length }),
      read: async (_: string, { offset, length }: { offset: number; length: number }) => new TextDecoder().decode(file.subarray(offset, offset + length)),
    },
    ui: { log: () => undefined },
  } as never, ids)
}
// What one line gives, as the only row of its conversation.
const row = async (l: string) => (await read([l], [id(1)]))[0]

test('recorded: what the person sent, what Claude answered, and nothing else as either', async () => {
  const rows = await read([
    line(1, null, typed('typed')),
    line(2, 1, typed([{ type: 'text', text: 'with a picture' }, { type: 'image' }])),
    line(3, 2, queued('sent meanwhile')),
    line(4, 3, queued('from a peer', 'peer')),
    line(5, 4, typed('done', { origin: { kind: 'task-notification' } })),
    line(6, 5, typed('a summary', { origin: undefined, isCompactSummary: true })),
    line(7, 6, typed([{ type: 'tool_result', tool_use_id: 't', content: 'x' }], { origin: undefined })),
    line(8, 7, typed('<command-name>/cost</command-name>', { origin: undefined })),
    line(9, 8, typed('a note', { isMeta: true })),
  ], [id(9)])
  expect(rows.map(r => r.text)).toEqual(['typed', 'with a picture\n', 'sent meanwhile', undefined, undefined, undefined, undefined, undefined, undefined])
  expect(await row(line(1, null, said('answer')))).toMatchObject({ uuid: id(1), toolUses: [], time: Date.parse(at), reply: 'answer' })
  for (const l of [line(1, null, { ...said('an agent’s'), isSidechain: true }), '', '{"type":"mode"}', line(1, null, said('cut')).slice(0, 80)])
    expect(await row(l)).toBeUndefined()
})

test('recorded: a text that is no string is none', async () => {
  const odd = [{ type: 'text', text: { unexpected: 'x' } }]
  for (const x of [typed(odd), queued(odd)]) expect((await row(line(1, null, x)))?.text).toBe('')
})

const uuids = async (lines: string[], ids: string[]) => (await read(lines, ids)).map(r => r.uuid)

test('recorded: back from the newest row given, across a compaction, past what a rewind left behind', async () => {
  const lines = [
    line(1, null, typed('one')),
    line(2, 1, said('first')),
    line(3, 2, typed('rewound')),
    compacted(4, 2),
    line(5, 4, typed('two')),
    line(6, 5, said('second')),
  ]
  expect(await uuids(lines, [id(5), id(6), id(99)])).toEqual([1, 2, 4, 5, 6].map(id))
  expect(await uuids(lines, [id(99)])).toEqual([])
  expect(await uuids([line(1, 2, said('a')), line(2, 1, said('b'))], [id(1)])).toHaveLength(2)
})

test('recorded: a compaction that kept rows goes on from the last of them, where the file holds it', async () => {
  const kept = (n: number, tail: number, last: number) =>
    line(n, null, { type: 'system', subtype: 'compact_boundary', logicalParentUuid: id(last), compactMetadata: { preservedSegment: { headUuid: id(3), tailUuid: id(tail) } } })
  const before = [line(1, null, typed('one')), line(2, 1, said('first')), line(3, 2, typed('kept')), line(4, 3, said('second'))]
  const after = line(6, 5, typed('two'))
  expect(await uuids([...before, kept(5, 4, 2), after], [id(6)])).toEqual([1, 2, 3, 4, 5, 6].map(id))
  expect(await uuids([...before, kept(5, 99, 2), after], [id(6)])).toEqual([1, 2, 5, 6].map(id))
  // Kept rows written again after the compaction are on the path before it.
  expect(await uuids([line(1, null, typed('one')), line(2, 1, said('first')), kept(5, 6, 2), after], [id(6)])).toEqual([1, 2, 5, 6].map(id))
})

test('restore: prompts the session does not list go in their places, the ones it does keep theirs', async () => {
  const t = new Transcript()
  t.restart([
    { uuid: id(5), role: 'user', text: 'two' },
    { uuid: id(7), role: 'assistant', text: 'second' },
  ])
  t.add({ uuid: id(8), text: 'three', toolUses: [], time: 7 })
  const jump = t.choose(t.prompts[0]!.id)!
  t.restore(await read([
    line(1, null, typed('one')),
    line(2, 1, said('first')),
    compacted(4, 2),
    line(5, 4, typed('two')),
    line(6, 5, queued('meanwhile')),
    line(7, 6, said('second')),
  ], t.ids))
  expect(t.prompts.map(p => p.text)).toEqual(['one', 'two', 'meanwhile', 'three'])
  expect(t.prompts.map(p => t.reply(p))).toEqual(['first', '', 'second', ''])
  expect(t.prompts.map(p => t.time(p))).toEqual([Date.parse(at), Date.parse(at), Date.parse(at), 7])
  expect(t.index).toBe(1)
  expect(jump.prompt).toBe(t.prompts[1]!)
})

test('restore: a record that starts in the middle, or breaks there, puts its rows by the next one listed', async () => {
  const t = new Transcript()
  t.restart([{ uuid: id(1), role: 'user', text: 'one' }, { uuid: id(2), role: 'user', text: 'two' }, { uuid: id(5), role: 'user', text: 'three' }])
  t.restore(await read([line(4, 3, queued('meanwhile')), line(5, 4, typed('three'))], t.ids))
  expect(t.prompts.map(p => p.text)).toEqual(['one', 'two', 'meanwhile', 'three'])
})

test('recorded: a row that opens a turn, whoever sent it', async () => {
  const source = { promptSource: 'system', origin: { kind: 'peer' }, isMeta: true }
  expect(await row(line(1, null, typed('from a peer', source)))).toMatchObject({ isTurn: true, uuid: id(1) })
  for (const x of [queued('x', 'peer'), typed('a skill’s body', { isMeta: true }), said('a')]) expect((await row(line(1, null, x)))?.isTurn).toBeUndefined()
})

test('restore: a record that shares no row with the session changes nothing', () => {
  const t = new Transcript()
  t.restart([{ uuid: id(5), role: 'user', text: 'two' }])
  const { revision } = t
  t.restore([{ uuid: id(1), text: 'other', toolUses: [] }])
  expect([t.prompts.length, t.revision]).toEqual([1, revision])
})

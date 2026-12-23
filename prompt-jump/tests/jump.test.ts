import { expect, test } from 'claude-code/testing'
import { climb, CLIMB_TRIES, isEngineRow, isJumpKey, label, messageKey, Transcript, words } from '../hooks/jump.ts'
import type { Message } from '../hooks/jump.ts'

const uuid = (n: number, tail = '87a0b4a134bf') => `${String(n).padStart(8, '0')}-2a38-4f21-b01d-${tail}`
const user = (n: number, text: string): Message => ({ uuid: uuid(n), role: 'user', text })
const reply = (n: number, ...tools: string[]): Message => ({
  uuid: uuid(n), role: 'assistant', text: 'reply', toolUses: tools.map(tool_use_id => ({ tool_use_id })),
})

const row = (n: number, text?: string) => ({ uuid: uuid(n), text, toolUses: [] })

// Prompts 1, 3 and 5, each followed by its reply.
const three = () => {
  const t = new Transcript()
  t.restart([user(1, 'one'), reply(2, 'toolu_a'), user(3, 'two'), reply(4), user(5, 'three'), reply(6)])
  return t
}
const scrolled = () => {
  const t = three()
  t.look(true)
  return t
}
const all = { first: 0, last: 4, of: 5 }
const cutAbove = { first: 2, last: 4, of: 5 }
const cutBelow = { first: 0, last: 2, of: 5 }
const target = (t: Transcript, dir: 'up' | 'down') => {
  const s = t.step(dir)
  return s?.kind === 'prompt' ? s.prompt.text : s?.kind
}
const pointed = (t: Transcript) => t.prompts[t.index]?.text

test('restart: the person’s prompts in the session’s order, the engine’s rows and tool results left out', () => {
  const t = new Transcript()
  t.restart([
    user(1, 'This session is being continued from a previous conversation that ran out of context.'),
    user(2, 'typed'),
    { ...user(3, ''), toolResults: [{}] },
    user(4, '<task-notification>\n<task-id>x</task-id>'),
    user(5, '<command-name>/cost</command-name>'),
    user(6, '<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>12 high</command-args>'),
    user(7, '[Request interrupted by user]'),
    user(9, 'Another Claude session sent a message:\n<cross-session-message from="x">hi'),
    user(8, '<div> pasted markup is still a prompt'),
  ])
  expect(t.prompts.map(p => p.text)).toEqual(['typed', '/review 12 high', '<div> pasted markup is still a prompt'])
})

test('label: the first line, and the person’s own words of a prompt sent into a running turn', () => {
  expect(label('\n  first \nsecond')).toBe('first')
  expect(label('<system-reminder>\nThe user sent a new message while you were working:\nstop there\n\nmore')).toBe('stop there')
  expect(label('x'.repeat(200)).length).toBe(120)
  expect(label('\tif (a)\t\x1b[31mred')).toBe('if (a) [31mred')
  expect(label('<pasted_content id="3f2a">\nTypeError: x\n</pasted_content id="3f2a">\nwhy?')).toBe('TypeError: x')
  expect(isEngineRow('<channel source="x">')).toBe(true)
  expect(isEngineRow('<channels> are a topic')).toBe(false)
})

test('isJumpKey: opt+{ by either spelling, not opt+[ nor a key held with Ctrl', () => {
  expect([{ key: '{' }, { key: '}', shift: true as const }, { key: '[', shift: true as const }].map(isJumpKey)).toEqual([true, true, true])
  expect([{ key: '[' }, { key: ']' }, { key: '{', ctrl: true as const }].map(isJumpKey)).toEqual([false, false, false])
})

test('messageKey: a block’s row and a tool group’s row are their message’s', () => {
  expect(messageKey(uuid(1, '000000000002'))).toBe(messageKey(uuid(1)))
  expect(messageKey(`collapsed-${uuid(1, '000000000000')}`)).toBe(messageKey(uuid(1)))
  expect(messageKey('toolu_01')).toBe('toolu_01')
})

test('at the foot: up goes to the newest prompt, down goes nowhere', () => {
  const t = three()
  expect(t.isAtPrompt).toBe(false)
  expect(pointed(t)).toBe('three')
  expect(target(t, 'up')).toBe('three')
  expect(t.step('down')).toBe(null)
  expect(new Transcript().step('up')).toBe(null)
})

test('jumps step from the prompt chosen before any row has reported', () => {
  const t = three()
  for (const text of ['three', 'two', 'one', 'one']) {
    const s = t.step('up')
    if (s?.kind !== 'prompt') throw new Error('no prompt')
    expect(s.prompt.text).toBe(text)
    t.choose(s.prompt.id)
    expect(pointed(t)).toBe(text)
  }
  t.choose(t.prompts[2]!.id)
  expect(target(t, 'down')).toBe('bottom')
})

test('scrolled back with no jump: the exchange at the top of the screen decides', () => {
  const t = scrolled()
  t.report('AssistantMessage', uuid(4), cutAbove)
  t.report('UserMessage', uuid(5), cutBelow)
  expect(pointed(t)).toBe('two')
  expect(target(t, 'up')).toBe('two')
  expect(target(t, 'down')).toBe('three')
})

test('a prompt standing whole at the top is passed over by up, one cut at its top is returned to', () => {
  const t = scrolled()
  t.report('UserMessage', uuid(3), all)
  expect(target(t, 'up')).toBe('one')
  t.report('UserMessage', uuid(3), cutAbove)
  expect(target(t, 'up')).toBe('two')
})

test('a tool’s row stands at the reply that called it', () => {
  const t = scrolled()
  t.report('ToolResult', 'toolu_a', cutAbove)
  expect(pointed(t)).toBe('one')
  expect(target(t, 'down')).toBe('two')
})

test('rows left on screen by a far move are ruled out by a row cut at the screen’s edge', () => {
  const t = scrolled()
  t.report('UserMessage', uuid(1), all)
  t.report('AssistantMessage', uuid(2), all)
  t.report('AssistantMessage', uuid(6), cutAbove)
  expect(pointed(t)).toBe('three')
  t.report('UserMessage', uuid(1), cutBelow)
  expect(pointed(t)).toBe('one')
})

test('a jump’s choice holds while its prompt is on screen and ends when it leaves', () => {
  const t = scrolled()
  t.land(t.choose(t.prompts[1]!.id)!)
  // Mounting: not known, outside, then on screen.
  t.report('UserMessage', uuid(3), undefined)
  t.report('UserMessage', uuid(3), null)
  t.report('UserMessage', uuid(3), all)
  t.report('AssistantMessage', uuid(2), cutAbove)
  t.settle()
  expect(pointed(t)).toBe('two')
  t.report('UserMessage', uuid(3), null)
  t.settle()
  expect(pointed(t)).toBe('one')
})

test('a prompt shows by its text: the blank row above it alone does not count', () => {
  const t = scrolled()
  t.land(t.choose(t.prompts[1]!.id)!)
  t.report('UserMessage', uuid(3), all)
  t.report('AssistantMessage', uuid(2), all)
  t.settle()
  t.report('UserMessage', uuid(3), { first: 0, last: 0, of: 2 })
  t.settle()
  expect(pointed(t)).toBe('one')
})

test('rows a far move left behind do not count past the edge that cut them', () => {
  const t = scrolled()
  t.report('UserMessage', uuid(1), all)
  t.report('AssistantMessage', uuid(2), cutBelow)
  t.report('UserMessage', uuid(3), all)
  t.report('AssistantMessage', uuid(4), cutBelow)
  expect(pointed(t)).toBe('two')
  t.report('AssistantMessage', uuid(2), all)
  expect(pointed(t)).toBe('one')
})

test('the screen reads the same whichever of its rows reported last', () => {
  const t = scrolled()
  const rows = [['AssistantMessage', 2, cutAbove], ['AssistantMessage', 4, all], ['UserMessage', 5, cutBelow]] as const
  for (const [component, n, on] of rows) t.report(component, uuid(n), on)
  for (const [component, n, on] of rows) {
    t.report(component, uuid(n), on)
    expect(pointed(t)).toBe('one')
  }
})

test('a call’s row leaving the screen leaves its result’s row on it', () => {
  const t = scrolled()
  t.report('ToolResult', 'toolu_a', all)
  t.report('UserMessage', uuid(3), all)
  t.report('ToolUse', 'toolu_a', null)
  expect(pointed(t)).toBe('one')
})

test('up goes nowhere above the first prompt', () => {
  const t = new Transcript()
  t.restart([reply(1), reply(2), user(3, 'one'), reply(4)])
  t.look(true)
  t.report('AssistantMessage', uuid(1), cutAbove)
  expect(t.step('up')).toBe(null)
  expect(target(t, 'down')).toBe('one')
})

test('a new prompt ends the choice at the foot, not where the person reads back', () => {
  const t = three()
  t.choose(t.prompts[0]!.id)
  t.add(row(7, 'four'))
  expect(pointed(t)).toBe('four')
  t.look(true)
  t.choose(t.prompts[0]!.id)
  t.add(row(8, 'five'))
  expect(pointed(t)).toBe('one')
})

test('a rewind keeps what is known up to the last row it kept, and a swap what is known of senders', () => {
  const t = three()
  t.add(row(7, 'sent mid-turn'))
  t.add(row(8))
  t.add(row(9, 'four'))
  t.add(row(10, undefined))
  t.restart([user(5, 'three'), reply(6), user(8, 'a scheduled prompt')])
  expect(t.prompts.map(p => p.text)).toEqual(['one', 'two', 'three', 'sent mid-turn'])
  t.restart([])
  expect(t.prompts).toEqual([])
  t.restart([user(8, 'a scheduled prompt'), user(9, '<channel> is what I typed')])
  expect(t.prompts.map(p => p.text)).toEqual(['<channel> is what I typed'])
})

test('a swap that shares one late row keeps nothing of the last conversation', () => {
  const t = three()
  t.restart([user(20, 'other'), user(21, 'late')], [row(21, 'late')])
  expect(t.prompts.map(p => p.text)).toEqual(['other', 'late'])
})

test('a rewind that makes older rows readable lists them ahead of what was known', () => {
  const t = three()
  t.restart([user(30, 'older'), user(1, 'one'), reply(2)])
  expect(t.prompts.map(p => p.text)).toEqual(['older', 'one'])
})

test('above a compaction the band stands before the first listed prompt', () => {
  const t = new Transcript()
  t.restart([user(1, 'This session is being continued from a previous conversation that ran out.'), user(2, 'one'), reply(3), user(4, 'two')])
  t.look(true)
  t.report('AssistantMessage', uuid(90), all)
  expect(pointed(t)).toBe('one')
  expect(t.step('up')).toBe(null)
  expect(target(t, 'down')).toBe('one')
})

test('a choice that left the screen stays over when its prompt comes back', () => {
  const t = scrolled()
  t.land(t.choose(t.prompts[1]!.id)!)
  t.report('UserMessage', uuid(3), all)
  t.report('AssistantMessage', uuid(4), cutBelow)
  t.settle()
  t.report('UserMessage', uuid(3), null)
  t.settle()
  t.report('AssistantMessage', uuid(2), cutAbove)
  t.report('UserMessage', uuid(3), all)
  t.settle()
  expect(pointed(t)).toBe('one')
  expect(target(t, 'down')).toBe('two')
})

test('a key goes from the rows as reported, before the screen has settled', () => {
  const t = scrolled()
  t.land(t.choose(t.prompts[0]!.id)!)
  t.look(true)
  t.report('UserMessage', uuid(1), all)
  t.settle()
  t.report('UserMessage', uuid(1), null)
  t.report('AssistantMessage', uuid(4), cutAbove)
  expect(target(t, 'down')).toBe('three')
})

test('a choice holds until its own scroll has landed, and only its own refusal ends it', () => {
  const t = three()
  t.report('AssistantMessage', uuid(6), cutAbove)
  const first = t.choose(t.prompts[1]!.id)!
  t.settle()
  expect(target(t, 'up')).toBe('one')
  const second = t.choose(t.prompts[0]!.id)!
  const third = t.choose(t.prompts[0]!.id)!
  expect(t.release(first) || t.release(second)).toBe(false)
  t.land(first)
  expect(pointed(t)).toBe('one')
  expect(t.release(third)).toBe(true)
  expect(pointed(t)).toBe('three')
})

test('a jump lands though the conversation was read again under its scroll', () => {
  const t = scrolled()
  const jump = t.choose(t.prompts[0]!.id)!
  t.restart([user(1, 'one'), reply(2), user(3, 'two'), reply(4), user(5, 'three'), reply(6)])
  t.land(jump)
  t.look(true)
  t.report('AssistantMessage', uuid(4), cutAbove)
  t.settle()
  expect(pointed(t)).toBe('two')
})

test('a stopped turn keeps the prompt sent into it, and a rewind past it does not', () => {
  const t = three()
  t.add({ ...row(7, 'sent mid-turn'), isDelivery: true })
  t.add(row(8, 'taken back'))
  const left = [user(5, 'three'), reply(6)]
  t.restart(left, [], true)
  expect(t.prompts.map(p => p.text)).toEqual(['one', 'two', 'three', 'sent mid-turn'])
  t.restart(left)
  expect(t.prompts.map(p => p.text)).toEqual(['one', 'two', 'three'])
  t.restart([user(40, 'elsewhere')], [], true)
  expect(t.prompts.map(p => p.text)).toEqual(['elsewhere'])
})

test('a jump whose scroll ends at the foot keeps its choice, until the person comes back to the foot', () => {
  const t = scrolled()
  t.land(t.choose(t.prompts[1]!.id)!)
  expect(t.look(false)).toBe(true)
  expect(pointed(t)).toBe('two')
  expect(target(t, 'down')).toBe('three')
  t.look(true)
  t.look(false)
  expect(pointed(t)).toBe('three')
  expect(t.isAtPrompt).toBe(false)
})

test('a prompt found when drawn scrolls by its message’s id, and a framed one takes its drawn words', () => {
  const t = new Transcript()
  t.restart([user(1, '<channel> typed by hand'), user(2, 'two')])
  t.drawn(uuid(1, '000000000000'), 'composer', '<channel> typed by hand')
  expect(t.prompts[0]!.id).toBe(uuid(1))
  t.add(row(3, '<system-reminder>\nThe user sent their latest message while you were working, before they stopped you.\nstop'))
  t.drawn(uuid(3), 'composer', 'stop')
  expect(t.prompts[2]!.text).toBe('stop')
  const { revision } = t
  t.drawn(uuid(3), 'composer', 'another block')
  t.drawn(uuid(2), 'composer', 'another block')
  expect(t.revision).toBe(revision)
  t.restart([user(2, 'two')])
  expect(t.prompts.map(p => p.text)).toEqual(['<channel> typed by hand', 'two'])
})

test('a choice whose row never reports ends when an edge row rules it out', () => {
  const t = scrolled()
  t.land(t.choose(t.prompts[0]!.id)!)
  t.report('AssistantMessage', uuid(4), cutAbove)
  t.settle()
  expect(pointed(t)).toBe('two')
})

test('landing: rows on screen before the move no longer count once the choice ends', () => {
  const t = scrolled()
  t.report('UserMessage', uuid(1), all)
  t.land(t.choose(t.prompts[2]!.id)!)
  t.release()
  expect(pointed(t)).toBe('three')
  t.choose(t.prompts[0]!.id)
  t.release()
  expect(pointed(t)).toBe('three')
})

test('settling: a row the screen left out does not come back when an edge falls between rows', () => {
  const t = scrolled()
  t.report('UserMessage', uuid(1), all)
  t.report('AssistantMessage', uuid(4), cutAbove)
  t.settle()
  t.report('AssistantMessage', uuid(4), all)
  t.settle()
  expect(pointed(t)).toBe('two')
})

test('asked again, only the rows that answer are on screen, whole at every edge or not', () => {
  const t = scrolled()
  t.land(t.choose(t.prompts[2]!.id)!)
  t.look(true)
  t.report('UserMessage', uuid(5), all)
  t.report('AssistantMessage', uuid(6), all)
  t.settle()
  // To the top: what was on screen says nothing.
  t.report('UserMessage', uuid(1), all)
  t.report('AssistantMessage', uuid(2), all)
  t.settle()
  expect(pointed(t)).toBe('three')
  t.ask()
  t.report('UserMessage', uuid(1), all)
  t.report('AssistantMessage', uuid(2), all)
  t.hear(true)
  expect(pointed(t)).toBe('one')
  expect(target(t, 'down')).toBe('two')
})

test('an answer is sure once it repeats', () => {
  const t = scrolled()
  const answers = [uuid(2), uuid(4), uuid(4)].map(id => {
    t.ask()
    t.report('AssistantMessage', id, all)
    return t.hear(true)
  })
  expect(answers).toEqual([false, false, true])
  expect(pointed(t)).toBe('two')
  // A reply growing below the edge moves nothing.
  t.report('AssistantMessage', uuid(4), { first: 0, last: 4, of: 5 })
  expect(t.hear(false)).toBe(true)
})

test('a message is cut where any of its rows is, whichever reports last', () => {
  const t = new Transcript()
  t.restart([user(1, 'one'), reply(2), user(3, 'two'), reply(4, 'toolu_b')])
  t.look(true)
  t.report('UserMessage', uuid(1), all)
  t.report('ToolResult', 'toolu_b', all)
  t.report('ToolUse', 'toolu_b', cutAbove)
  expect(pointed(t)).toBe('two')
})

test('an agent’s rows say nothing of the main transcript', () => {
  const t = new Transcript()
  t.restart([user(1, 'This session is being continued from a previous conversation that ran out.'), user(2, 'one'), reply(3), user(4, 'two'), reply(5)])
  t.look(true)
  t.report('AssistantMessage', uuid(5), cutAbove)
  t.look(true, true)
  t.report('AssistantMessage', uuid(90), all)
  expect(t.look(true)).toBe(true)
  t.report('AssistantMessage', uuid(5), all)
  expect(pointed(t)).toBe('two')
})

test('reading the same conversation again keeps the choice, by its message', () => {
  const t = scrolled()
  t.land(t.choose(t.prompts[1]!.id)!)
  t.restart([user(1, 'one'), reply(2), user(3, 'two'), reply(4), user(5, 'three'), reply(6)])
  expect(pointed(t)).toBe('two')
  t.restart([user(40, 'elsewhere')])
  expect(pointed(t)).toBe('elsewhere')
})

test('a prompt taken back is gone when the conversation is read again', () => {
  const t = three()
  t.add(row(7, 'taken back'))
  t.restart([user(5, 'three'), reply(6)])
  expect(t.prompts.map(p => p.text)).toEqual(['one', 'two', 'three'])
})

test('reaching the foot ends the choice, and only then asks for fresh reports', () => {
  const t = scrolled()
  t.land(t.choose(t.prompts[0]!.id)!)
  expect(t.look(true)).toBe(false)
  expect(t.look(false)).toBe(true)
  expect(t.look(false)).toBe(false)
  expect(pointed(t)).toBe('three')
  expect(t.isAtPrompt).toBe(false)
})

test('drawn: a row’s sender settles what the snapshot could not say', () => {
  const t = three()
  t.drawn(uuid(3), 'plugin', 'two')
  expect(t.prompts.map(p => p.text)).toEqual(['one', 'three'])
  t.drawn(uuid(3), 'composer', 'two')
  expect(t.prompts.map(p => p.text)).toEqual(['one', 'two', 'three'])
  t.drawn(uuid(1), 'unclassified', 'one')
  t.drawn(uuid(9), 'composer', 'a row the session does not list')
  expect(t.prompts.length).toBe(3)
})

test('add: a row the transcript already holds is not taken twice', () => {
  const t = three()
  t.add(row(5, 'three'))
  t.add(row(7, 'four'))
  expect(t.prompts.map(p => p.text)).toEqual(['one', 'two', 'three', 'four'])
})

test('words: every line of the person’s own, without the tags around them', () => {
  expect(words('\n one\n\ttwo \n')).toBe('one\n two')
  expect(words('<system-reminder>\nThe user sent a new message while you were working:\nstop\nthere\n\nThis is how Claude Code surfaces it.\n</system-reminder>')).toBe('stop\nthere')
  expect(words('<system-reminder>\nThe user sent their latest message while you were working, before they stopped you. Read it.\n</system-reminder>\nstop\n\nthere')).toBe('stop\n\nthere')
  expect(words('<system-reminder>\nmine\n\nand this\n</system-reminder>')).toBe('<system-reminder>\nmine\n\nand this\n</system-reminder>')
  expect(words('<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>12</command-args>')).toBe('/review 12')
})

test('reply: the first paragraph Claude answered a prompt with, past its tool calls and not into the next prompt', () => {
  const t = new Transcript()
  t.restart([
    user(1, 'one'),
    { ...reply(2, 'toolu_a'), text: '' },
    { ...user(3, ''), toolResults: [{}] },
    { ...reply(4), text: '\n## Done\nIt **works** with `x`.\n\n- more' },
    user(5, 'two'),
    user(6, 'three'),
    { ...reply(7), text: 'last' },
  ])
  expect(t.prompts.map(p => t.reply(p))).toEqual(['Done It works with x.', '', 'last'])
})

test('reply: none where another turn opens before Claude answered, whoever opened it', () => {
  const t = new Transcript()
  t.restart([user(1, 'one'), user(2, '<task-notification>done'), { ...reply(3), text: 'to the task' }, user(4, 'two')])
  t.add({ uuid: uuid(5), toolUses: [], isDelivery: true })
  t.add({ uuid: uuid(6), toolUses: [], reply: 'to two' })
  t.add(row(7, 'three'))
  t.add({ uuid: uuid(8), toolUses: [], isTurn: true })
  const { revision } = t
  t.add({ uuid: uuid(9), toolUses: [], reply: 'to a peer' })
  expect(t.revision).toBe(revision)
  expect(t.prompts.map(p => t.reply(p))).toEqual(['', 'to two', ''])
})

test('add: the newest prompt’s first reply moves the revision, what follows does not', () => {
  const t = new Transcript()
  t.add({ ...row(1, 'one'), time: 5 })
  const asked = t.revision
  t.add({ ...row(2), reply: '' })
  expect(t.revision).toBe(asked)
  t.add({ ...row(3), reply: 'answer' })
  const answered = t.revision
  expect(answered).toBe(asked + 1)
  t.add({ ...row(4), reply: 'more' })
  expect(t.revision).toBe(answered)
  expect([t.whole(t.prompts[0]!), t.reply(t.prompts[0]!), t.time(t.prompts[0]!)]).toEqual(['one', 'answer', 5])
})

// A transcript that has drawn its rows from `from` on, and draws `page` more each time the first
// of them is scrolled to.
const paged = (count: number, from: number, page: number) => {
  const seen = { scrolls: [] as number[], at: -1 }
  const rows = Array.from({ length: count }, (_, i) => `${i}`)
  const scrollTo = async (row: string) => {
    if (Number(row) < from) return false
    seen.scrolls.push(Number(row))
    seen.at = Number(row)
    return true
  }
  const rest = async () => {
    if (seen.at === from) from = Math.max(0, from - page)
  }
  return { rows, scrollTo, rest, seen }
}

test('climb: to a row many pages above what is drawn, one drawn row being enough to start from', async () => {
  for (const [count, from, page] of [[60, 59, 1], [900, 899, 40], [5, 0, 1]] as const) {
    const t = paged(count, from, page)
    expect(await climb(t.rows, t.scrollTo, t.rest)).toBe(true)
    expect(t.seen.at).toBe(0)
  }
})

test('climb: a page that comes late is waited for, one that never comes is not', async () => {
  const late = paged(60, 50, 50)
  let rests = 0
  expect(await climb(late.rows, late.scrollTo, async () => { if (++rests >= CLIMB_TRIES) await late.rest() })).toBe(true)
  const none = paged(60, 50, 0)
  rests = 0
  expect(await climb(none.rows, none.scrollTo, async () => { rests += 1 })).toBe(false)
  expect(rests).toBe(1 + CLIMB_TRIES)
  expect(none.seen.at).toBe(50)
})

test('climbable: each prompt and the text its reply ends on, from the one asked for down', () => {
  const t = new Transcript()
  t.restart([
    user(1, 'one'), reply(2), user(3, 'two'), reply(4, 'toolu_a'), reply(5), { ...reply(6), text: '' },
    user(7, 'stopped'), reply(8), { ...reply(9, 'toolu_b'), text: '' }, user(10, 'three'), reply(11),
  ])
  expect(t.climbable(t.prompts[1]!)).toEqual([3, 5, 7, 10, 11].map(n => uuid(n)))
})

test('choose: the prompt as it is listed now, wherever a reading has moved it, and none that is gone', () => {
  const t = new Transcript()
  t.restart([user(3, 'two'), reply(4), user(5, 'three')])
  const { id } = t.prompts[0]!
  const jump = t.choose(id)!
  t.restore([{ uuid: uuid(1), text: 'one', toolUses: [] }, { uuid: uuid(2), reply: 'a', toolUses: [] }, { uuid: uuid(3), toolUses: [] }])
  expect(jump.prompt).toBe(t.prompts[1])
  expect(t.climbable(jump.prompt)[0]).toBe(id)
  expect(t.choose(id)?.prompt).toBe(t.prompts[1])
  expect(t.index).toBe(1)
  t.restart([user(5, 'three')])
  expect(t.choose(uuid(9))).toBeUndefined()
})

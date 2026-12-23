import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, UiKeyInput, UiKeyResult } from 'claude-code'

import type { Prompt, Switcher } from '../types'
import { climb, isJumpKey, isPerson, READ_CAP, Transcript } from './jump.ts'
import type { Direction, Row } from './jump.ts'
import { branch, parse } from './record.ts'
import type { Recorded } from './record.ts'
import { age, cells, chosen, entries, fit, stretch } from './switcher.ts'

// The rows a move changes report one by one: this long without a report and all have.
const QUIET_MS = 60

// How long a page of earlier rows takes to be drawn.
const PAGE_MS = 30

const PANE = 'prompt-jump'

// The room the window asks for: columns beside the transcript, rows above the prompt.
const COLUMNS = 56
const ROWS = 16

// Below this many columns the window leaves its ticks out.
const TICKS_FROM = 40

const CLOSED: Switcher = { filter: '', field: { turn: 0, text: '' } }

const fieldKey = ({ field }: Switcher): string => `filter:${field.turn}`

const switcher = atom({ plugin: 'prompt-jump', key: 'switcher' } as const, null)

// How much of the transcript file's end is read, and how much of it at once (the most one read
// gives is 4 MiB).
const RECORD_BYTES = 256 * 1024 * 1024
const PIECE_BYTES = 4 * 1024 * 1024

// What the hooks of one load share.
type Band = {
  transcript: Transcript
  // Whether the transcript file has been asked for, for the conversation the session holds: a new
  // object with each one, so a reading that was left behind shows.
  record: { isAsked: boolean }
  // The rows that arrive while a conversation is swapped in or read: which one they belong to
  // is known only after. The latest reading stands.
  arriving: Row[] | undefined
  // The reports since the screen was last settled.
  unsettled: number
  // Every row has been asked to report again, after a move.
  isAsking: boolean
  // What the terminal's band last saw, and whether it drew its line.
  isFullscreen: boolean
  isStanding: boolean
  // What the band last drew or was asked to draw, so each change asks once.
  drawn: string
}

const face = ({ transcript }: Band): string => `${transcript.isAtPrompt} ${transcript.index} ${transcript.revision}`

// Asks for the band to be drawn again where that shows something else. Every mounted row is
// drawn with it and reports itself again, so what a redraw rests on is the settled screen: the
// same reports settle the same way, and ask for nothing.
function redraw($: EngineInterface, band: Band): void {
  const now = face(band)
  if (now === band.drawn) return
  band.drawn = now
  $.ui.invalidate('ui.render')
}

// Settles the screen once a whole wait has passed without a report. A row that left by a far
// move has said nothing, so a screen that changed is asked again, by a redraw, until it says
// the same twice.
function settle($: EngineInterface, band: Band): void {
  const seen = band.unsettled
  $.clock.after(QUIET_MS, () => {
    if (band.unsettled !== seen) return settle($, band)
    const { transcript } = band
    band.unsettled = 0
    const isSame = transcript.hear(band.isAsking)
    band.isAsking = (!isSame && transcript.isAtPrompt) || face(band) !== band.drawn
    if (!band.isAsking) return
    band.drawn = face(band)
    transcript.ask()
    $.ui.invalidate('ui.render')
  })
}

// Reads the conversation the session holds now, the newest rows one read gives, and takes the
// rows held back meanwhile. The latest reading stands. A conversation that cannot be read
// counts as empty, so no prompt of another one stays.
async function refresh($: EngineInterface, band: Band, isStopped = false): Promise<void> {
  const arriving = (band.arriving = [...(band.arriving ?? [])])
  const messages = await $.session.messages({ last: READ_CAP }).catch(error => ({ deny: String(error) }))
  if (band.arriving !== arriving) return
  band.arriving = undefined
  if (!isStopped) band.record = { isAsked: false }
  if (!Array.isArray(messages)) $.ui.log(`the session's messages could not be read: ${messages.deny}`, { to: 'debug' })
  band.transcript.restart(Array.isArray(messages) ? messages : [], arriving, isStopped)
  $.ui.invalidate('ui.render')
  await follow($)
  if (await read($, switcher)) void restore($, band)
}

const scroll = ($: EngineInterface, requestId: string) =>
  $.ui.scroll({ to: { requestId }, block: 'start' }).catch(error => ({ deny: String(error) }))

// Scrolls to a prompt, and says whether the view is there.
async function reveal($: EngineInterface, { transcript }: Band, id: string): Promise<boolean> {
  const jump = transcript.choose(id)
  if (!jump) return false
  const { deny } = await scroll($, id)
  let hasMoved = false
  const isDrawn = async (row: string) => {
    if (!transcript.isChosen(jump) || (await scroll($, row)).deny !== undefined) return false
    hasMoved = true
    return true
  }
  const isThere = deny === undefined || (await climb(transcript.climbable(jump.prompt), isDrawn, () => $.clock.sleep(PAGE_MS)))
  if (isThere) transcript.land(jump)
  else if (transcript.release(jump)) $.ui.toast(`prompt-jump: the transcript does not show that prompt${hasMoved ? ' and has moved' : ''} (${deny})`)
  // The band draws again, and the rows still mounted report where they stand after the move.
  $.ui.invalidate('ui.render')
  return isThere
}

// A jump that lands ends the person's move of the window's choice, which follows the band again,
// but not a move made meanwhile. The scroll is asked before anything else.
async function jump($: EngineInterface, band: Band, id: string): Promise<void> {
  const landing = reveal($, band, id)
  const before = (await read($, switcher))?.moved
  if (await landing) await update($, switcher, w => (w?.moved === before ? w && { ...w, moved: undefined } : w))
}

// Adds what the transcript file holds and the session does not list, once for a conversation. A
// file that cannot be read adds nothing.
async function restore($: EngineInterface, band: Band): Promise<void> {
  const { transcript, record } = band
  if (record.isAsked) return
  record.isAsked = true
  try {
    const { transcriptPath } = await $.session.info()
    const { size } = await $.fs.stat(transcriptPath)
    const rows = new Map<string, Recorded>()
    let rest = ''
    for (let offset = Math.max(0, size - RECORD_BYTES); offset < size; ) {
      // A character cut at the end reads as one U+FFFD until the last of its bytes is left out:
      // it goes, whole, to the next piece.
      let length = Math.min(PIECE_BYTES, size - offset)
      let piece = await $.fs.read(transcriptPath, { offset, length })
      const count = piece.length
      while (piece.endsWith('\ufffd') && piece.length === count) piece = await $.fs.read(transcriptPath, { offset, length: --length })
      if (band.record !== record) return
      offset += length
      const lines = (rest + piece).split('\n')
      rest = lines.pop() ?? ''
      for (const line of lines) {
        const row = parse(line)
        if (row) rows.set(row.uuid, row)
      }
    }
    transcript.restore(branch(rows, transcript.ids))
    $.ui.invalidate('ui.render')
  } catch (error) {
    $.ui.log(`the transcript file could not be read: ${String(error)}`, { to: 'debug' })
  }
}

const isUp = async ($: EngineInterface): Promise<boolean> => (await $.ui.panes()).some(pane => pane.id === PANE)

// Brings the window's state to what the panes say, which an open, a close and Claude Code itself
// change: none without the pane, and with it what stands, else what this call took away or was
// given. Whatever else ran between a look and its write, the last look agrees with the state.
async function follow($: EngineInterface, taken: Switcher | null = null): Promise<void> {
  for (let told: boolean | undefined, isThere = await isUp($); told !== isThere; isThere = await isUp($)) {
    told = isThere
    await update($, switcher, w => {
      if (told) return w ?? taken
      taken = w ?? taken
      return null
    })
  }
}

// Asks for the pane and the keys, for a window in the state given, and resolves why it is not
// drawn where it is not.
async function show($: EngineInterface, window: Switcher): Promise<string | undefined> {
  const answer = await $.ui
    .open({ id: PANE, title: 'Prompts', focus: true, closeOnEscape: true, rows: ROWS, columns: COLUMNS })
    .catch(error => ({ isPlaced: false as const, reason: String(error) }))
  await follow($, window)
  return answer.isPlaced ? undefined : answer.reason
}

async function open($: EngineInterface, band: Band): Promise<void> {
  await follow($)
  await update($, switcher, w => w ?? CLOSED)
  const reason = await show($, CLOSED)
  if (await read($, switcher)) void restore($, band)
  else if (reason !== undefined) $.ui.toast(`prompt-jump: the window could not open (${reason})`)
}

// Puts the cursor in the filter field: a press does not give the window the keys where the
// prompt had them, and an open asks for them again. Over a draft in the prompt it is refused.
async function type($: EngineInterface): Promise<void> {
  const window = await read($, switcher)
  if (!window) return
  const { deny } = await $.ui.focus({ requestId: PANE, key: fieldKey(window) })
  if (deny !== undefined && (await isUp($)) && (await read($, switcher))) await show($, window)
}

// Runs a close of the window: the state goes before the pane does, so nothing under way takes the
// window for open and shows it again. A refused close leaves the pane, and the state comes back.
async function closing<T>($: EngineInterface, run: () => Promise<T>): Promise<T> {
  const window = await read($, switcher)
  await update($, switcher, () => null)
  try {
    return await run()
  } finally {
    await follow($, window)
  }
}

const toggle = async ($: EngineInterface, band: Band): Promise<void> =>
  (await isUp($)) ? closing($, () => $.ui.close({ id: PANE })) : open($, band)

// Moves the window's choice, which leaves the transcript where it is.
async function move($: EngineInterface, { transcript }: Band, by: number): Promise<void> {
  await update($, switcher, w => {
    if (!w) return w
    const list = entries(transcript, w.filter)
    const to = list[Math.max(0, Math.min(list.length - 1, chosen(list, transcript.index, w.moved) + by))]
    return to ? { ...w, moved: to.prompt.id } : w
  })
}

async function press(
  $: EngineInterface,
  band: Band,
  direction: Direction,
  e: UiKeyInput,
  next: (e: UiKeyInput) => Promise<UiKeyResult>,
): Promise<UiKeyResult> {
  const step = band.isFullscreen && isJumpKey(e) ? band.transcript.step(direction) : null
  // In the window a jump key with nowhere to go is not a character of the filter.
  const isWindow = e.component === 'Pane'
  if (step === null) return isWindow && isJumpKey(e) ? {} : next(e)
  // Unanswered in 50 ms, `$` calls included, the key goes on: the scroll is the first of them.
  if (step.kind === 'prompt') {
    await jump($, band, step.prompt.id)
    return {}
  }
  // `scroll:bottom` is an action of the prompt's alone.
  if (e.component !== 'Prompt') return isWindow ? {} : next(e)
  band.transcript.release()
  redraw($, band)
  return next({ ...e, action: 'scroll:bottom' })
}

export const register: Register = on => {
  const band: Band = { transcript: new Transcript(), record: { isAsked: false }, arriving: undefined, unsettled: 0, isAsking: false, isFullscreen: false, isStanding: false, drawn: '' }
  const { transcript } = band
  // Another plugin can hold `/prompts`: its runs are heard here too.
  let hasCommand = false

  on('session.start', async ($, e, next) => {
    try {
      await $.command.register({ name: 'prompts', description: 'Find one of your prompts and jump to it', immediate: true, isTerminalOnly: true })
      hasCommand = true
    } catch (error) {
      $.ui.log(`/prompts is not there: ${String(error)}`, { to: 'debug' })
    }
    band.arriving ??= []
    const r = await next(e)
    await refresh($, band)
    return r
  })

  // A swap can stand though `next` rejects (a note beneath it was denied), so then too the
  // conversation is read again; a skipped one changed nothing, unless it broke into a reading.
  on('session.load', async ($, e, next) => {
    const isReading = band.arriving !== undefined
    const arriving = (band.arriving = [...(band.arriving ?? [])])
    try {
      const r = await next(e)
      if (r.skip === undefined || isReading) await refresh($, band)
      else if (band.arriving === arriving) {
        band.arriving = undefined
        for (const row of arriving) transcript.add(row)
        redraw($, band)
      }
      return r
    } catch (error) {
      await refresh($, band)
      throw error
    }
  })

  // A prompt taken back with Esc leaves the conversation, and nothing else says so. A swap or a
  // reading under way reads it anyway.
  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    if (e.agentId === undefined && e.reason === 'aborted' && !band.arriving) await refresh($, band, true)
    return r
  })

  // The rows of the main conversation that a prompt or a drawn row is found by, in order, with
  // who sent them. A hook at the `tool-result` door would mark every result as screened.
  on('session.append', { door: ['prompt', 'command', 'delivery', 'response', 'compaction'] }, ($, e, next) => {
    if (e.agentId === undefined) {
      const isPrompt = isPerson(e.origin.kind) === true && e.message.isMeta !== true
      const row = {
        uuid: e.uuid,
        text: isPrompt ? e.message.content.map(b => (b.type === 'text' ? b.text : '')).join('\n') : undefined,
        toolUses: e.message.content.flatMap(b => (b.type === 'tool_use' && typeof b.id === 'string' ? [b.id] : [])),
        isTurn: e.door === 'prompt',
        isDelivery: e.door === 'delivery',
        reply: e.door === 'response' ? e.message.content.map(b => (b.type === 'text' ? b.text : '')).join('\n') : undefined,
        time: Date.now(),
      }
      if (band.arriving) band.arriving.push(row)
      else {
        transcript.add(row)
        redraw($, band)
      }
    }
    return next(e)
  })

  // The terminal's own rows only: another surface shows its own part of the transcript.
  on('ui.render', { component: ['UserMessage', 'AssistantMessage', 'ToolUse', 'ToolResult', 'ToolGroup', 'CommandOutput'], surface: 'terminal' }, ($, e, next) => {
    if (e.component === 'UserMessage') transcript.drawn(e.requestId, e.props.origin.kind, e.props.text)
    transcript.report(e.component, e.requestId, e.props.onScreen)
    band.unsettled += 1
    if (band.unsettled === 1) settle($, band)
    return next(e)
  })

  // Only a key held with Meta raises these, so a bracket or a j typed alone waits on nothing. The
  // band holds the keys once the person clicks it: they are heard there too.
  on('ui.key', { component: ['Prompt', 'AbovePrompt', 'Pane'], key: ['[', '{'], meta: true }, ($, e, next) => press($, band, 'up', e, next))
  on('ui.key', { component: ['Prompt', 'AbovePrompt', 'Pane'], key: [']', '}'], meta: true }, ($, e, next) => press($, band, 'down', e, next))

  // Taken where the band shows it, and in the window, whose field it would else reach. On the
  // Korean layout the key is ㅓ.
  on('ui.key', { component: ['Prompt', 'AbovePrompt', 'Pane'], key: ['j', 'ㅓ'], meta: true }, async ($, e, next) => {
    if (e.ctrl || e.shift || e.action !== undefined || !(band.isStanding || e.component === 'Pane')) return next(e)
    await toggle($, band)
    return {}
  })

  on('ui.key', { component: 'Pane', requestId: PANE, key: ['up', 'down'] }, async ($, e, next) => {
    if (e.ctrl || e.meta || e.shift) return next(e)
    await move($, band, e.key === 'up' ? -1 : 1)
    return {}
  })

  on('command.run', { command: 'prompts' }, async ($, e, next) => {
    if (!hasCommand) return next(e)
    if (!e.presentation.isFullscreen) return { text: 'The prompts window needs the fullscreen layout ("tui": "fullscreen").' }
    await open($, band)
    return {}
  })

  // The person's close: this plugin's own `$.ui.close` raises nothing here.
  on('ui.close', { id: PANE }, ($, e, next) => closing($, () => next(e)))

  on('ui.render', { component: 'AbovePrompt', surface: 'terminal' }, async ($, e, next) => {
    const isOpen = (await read($, switcher)) !== null
    const { view, hasSurvey, isCollapsed } = e.props
    band.isFullscreen = e.viewport?.isFullscreen === true
    if (transcript.look(view.isScrolledBack === true, view.agentId !== undefined)) $.ui.invalidate('ui.render')
    band.drawn = face(band)

    const { prompts, index, isAtPrompt } = transcript
    const shown = prompts[index]
    const isDrawn = band.isFullscreen && view.agentId === undefined && !hasSurvey && shown !== undefined
    band.isStanding = isDrawn && !isCollapsed
    if (!isDrawn) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="row">
        <Box flexShrink={0} flexDirection="row">
          <Button key="window" plain label={`jump ⌥j ${isOpen ? '▾' : '▸'}`} onPress={() => toggle($, band)} />
          <Text dimColor={!isAtPrompt}> ⇡ {index + 1}/{prompts.length} · </Text>
        </Box>
        <Box flexGrow={1} flexShrink={1}>
          <Text wrap="truncate-end" bold={isAtPrompt}>{shown.text}</Text>
        </Box>
        <Box flexShrink={0}>
          <Text dimColor> ⌥{'{'} ⌥{'}'}</Text>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE, surface: 'terminal' }, async ($, e) => {
    const window = (await read($, switcher)) ?? CLOSED
    const { filter, moved, field } = window
    const { bodyColumns, scroll, view } = e.props
    const { Box, Button, Input, Text } = $.ui.resolve(e)
    const list = entries(transcript, filter)
    const at = chosen(list, transcript.index, moved)
    const choice = list[at]

    const pick = async (prompt: Prompt | undefined) => {
      if (prompt) await jump($, band, prompt.id)
      await type($)
    }
    const step = async (by: number) => {
      await move($, band, by)
      await type($)
    }

    const rows = Math.max(1, scroll.bodyRows - 2 - (view.agentId === undefined ? 0 : 1))
    const hasTicks = bodyColumns >= TICKS_FROM && rows >= 5
    const width = bodyColumns - (hasTicks ? 5 : 0)
    // The chosen block has a column of air on either side.
    const inner = width - 2
    const reply = choice ? transcript.reply(choice.prompt) : ''
    const time = choice && transcript.time(choice.prompt)
    const place = choice ? `${time === undefined ? '' : `${age(Date.now() - time)} · `}${choice.number}/${transcript.prompts.length}` : ''
    const lines = (text: string, room: number) => (cells(text) <= room ? 1 : 2)
    const height = choice ? lines(choice.line, inner) + lines(reply, inner - cells(place) - 2) : 1
    const shown = stretch(list.length, at, rows - height + 1)
    const matching = new Set(list.map(x => x.number))
    const marks = stretch(transcript.prompts.length, (choice?.number ?? 1) - 1, rows - 2)

    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Text dimColor> ⌕ </Text>
          <Box flexGrow={1} flexShrink={1}>
            <Input
              key={fieldKey(window)}
              placeholder="filter prompts"
              submitLabel="jump"
              autoFocus
              value={field.text}
              onInput={value => update($, switcher, w => w && { ...w, filter: value, moved: undefined })}
              onSubmit={async value => {
                await update($, switcher, w => w && { ...w, filter: value, field: { turn: w.field.turn + 1, text: value } })
                const found = entries(transcript, value)
                return pick(found[chosen(found, transcript.index, (await read($, switcher))?.moved)]?.prompt)
              }}
            />
          </Box>
          <Button key="up" plain label=" ↑ " onPress={() => step(-1)} />
          <Button key="down" plain label=" ↓ " onPress={() => step(1)} />
        </Box>
        <Text dimColor>{'─'.repeat(bodyColumns)}</Text>
        {view.agentId !== undefined && <Text dimColor wrap="truncate-end"> These are the main conversation’s prompts.</Text>}
        <Box flexDirection="row">
          <Box flexDirection="column" width={width}>
            {!choice && <Text dimColor wrap="truncate-end"> {transcript.prompts.length === 0 ? 'No prompts yet.' : 'No prompt matches.'}</Text>}
            {list.slice(shown.start, shown.end).map(x =>
              x === choice ? (
                <Box key={`row:${x.prompt.id}`} width={width} height={height} overflow="hidden" backgroundColor="userMessageBackground">
                  <Button key={`p:${x.prompt.id}`} plain label={x.line} onPress={() => pick(x.prompt)}>
                    <Box flexDirection="column" width={inner}>
                      <Text bold maxLines={2}>{x.line}</Text>
                      <Box flexDirection="row" justifyContent="space-between">
                        <Box width={inner - cells(place) - 2}>
                          <Text dimColor maxLines={2}>{reply}</Text>
                        </Box>
                        <Box flexDirection="column" justifyContent="flex-end">
                          <Text dimColor>{place}</Text>
                        </Box>
                      </Box>
                    </Box>
                  </Button>
                </Box>
              ) : (
                <Box key={`row:${x.prompt.id}`} width={width} height={1} overflow="hidden" paddingLeft={1}>
                  <Button key={`p:${x.prompt.id}`} plain label={fit(x.line, inner)} onPress={() => pick(x.prompt)} />
                </Box>
              ),
            )}
          </Box>
          {hasTicks && transcript.prompts.length > 0 && (
            <Box flexDirection="column" width={5} alignItems="flex-end">
              <Text dimColor>{marks.start + 1}</Text>
              {transcript.prompts.slice(marks.start, marks.end).map((_, i) => {
                const number = marks.start + i + 1
                if (number === choice?.number) return <Text bold>━━━</Text>
                return matching.has(number) ? <Text dimColor>──</Text> : <Text color="promptBorder">─</Text>
              })}
              <Text dimColor>{marks.end}</Text>
            </Box>
          )}
        </Box>
      </Box>
    )
  })
}

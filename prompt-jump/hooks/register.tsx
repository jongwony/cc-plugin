import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, UiKeyInput, UiKeyResult } from 'claude-code'

import type { Prompt, Switcher } from '../types'
import { isJumpKey, isPerson, READ_CAP, Transcript } from './jump.ts'
import type { Direction, Jump, Row } from './jump.ts'
import { branch, parse } from './record.ts'
import type { Recorded } from './record.ts'
import { age, cells, chosen, entries, fit, stretch } from './switcher.ts'

// The rows a move changes report one by one: this long without a report and all have.
const QUIET_MS = 60

// How long a page of earlier rows takes to be drawn, and how many times in a row none may come.
const PAGE_MS = 30
const CLIMB_TRIES = 4

const PANE = 'prompts'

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
// What a character cut at a piece's edge can add to or take from the bytes counted there.
const CUT_BYTES = 4

// What the hooks of one load share.
type Band = {
  transcript: Transcript
  // Whether the transcript file has been asked for, and has added its rows, for the conversation
  // the session holds: a new object with each one, so a reading that was left behind shows.
  record: { isAsked: boolean; isRestored: boolean }
  // The rows that arrive while a conversation is swapped in or read: which one they belong to
  // is known only after. The latest reading stands.
  arriving: Row[] | undefined
  // The reports since the screen was last settled.
  unsettled: number
  // Every row has been asked to report again, after a move.
  isAsking: boolean
  // What the terminal's band last saw.
  isFullscreen: boolean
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
  if (!isStopped) band.record = { isAsked: false, isRestored: false }
  if (!Array.isArray(messages)) $.ui.log(`the session's messages could not be read: ${messages.deny}`, { to: 'debug' })
  band.transcript.restart(Array.isArray(messages) ? messages : [], arriving, isStopped)
  $.ui.invalidate('ui.render')
  if (await read($, switcher)) void restore($, band)
}

const scroll = ($: EngineInterface, requestId: string, block: 'start' | 'end') =>
  $.ui.scroll({ to: { requestId }, block }).catch(error => ({ deny: String(error) }))

// Scrolls to a row Claude Code has not drawn. It draws the rows before a compaction a page at a
// time, as the top of those it has comes on screen: so to the nearest prompt below that is
// drawn, and where that brings no page, to where the screen's top row stands at its foot.
async function climb($: EngineInterface, transcript: Transcript, jump: Jump): Promise<string | undefined> {
  const { prompt } = jump
  let nearest = Infinity
  let deny: string | undefined
  for (let still = 0; still < CLIMB_TRIES && transcript.isChosen(jump); ) {
    let near = Infinity
    for (const { id, at } of transcript.prompts) {
      if (at <= prompt.at || (await scroll($, id, 'start')).deny !== undefined) continue
      near = at
      break
    }
    if (near < nearest) still = 0
    else {
      still += 1
      const top = transcript.topId
      if (top !== undefined) await scroll($, top, 'end')
    }
    nearest = near
    await $.clock.sleep(PAGE_MS)
    ;({ deny } = await scroll($, prompt.id, 'start'))
    if (deny === undefined) return undefined
  }
  return deny
}

async function reveal($: EngineInterface, band: Band, prompt: Prompt): Promise<void> {
  const { transcript } = band
  const jump = transcript.choose(prompt)
  let { deny } = await scroll($, prompt.id, 'start')
  if (deny !== undefined && band.record.isRestored) deny = await climb($, transcript, jump)
  if (deny === undefined) band.transcript.land(jump)
  else if (band.transcript.release(jump)) $.ui.toast(`prompt-jump: the transcript does not show that prompt (${deny})`)
  // The band draws again, and the rows still mounted report where they stand after the move.
  $.ui.invalidate('ui.render')
}

// A jump ends the person's own move of the window's choice, which follows the band again.
async function jump($: EngineInterface, band: Band, prompt: Prompt): Promise<void> {
  await reveal($, band, prompt)
  await update($, switcher, w => w && { ...w, moved: undefined })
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
    for (let end, offset = Math.max(0, size - RECORD_BYTES); offset < size; offset = end) {
      const length = Math.min(PIECE_BYTES, size - offset)
      const lines = (await $.fs.read(transcriptPath, { offset, length })).split('\n')
      if (band.record !== record) return
      for (const line of lines) {
        const row = parse(line)
        if (row) rows.set(row.uuid, row)
      }
      // The next piece opens inside the last whole line, so the one cut here is read whole. One
      // longer than a piece is left out.
      const cut = new TextEncoder().encode(lines.at(-1)).length + CUT_BYTES
      end = offset + (cut < length ? length - cut : length)
      if (offset + length >= size) break
    }
    transcript.restore(branch(rows, transcript.ids))
    record.isRestored = true
    $.ui.invalidate('ui.render')
  } catch (error) {
    $.ui.log(`the transcript file could not be read: ${String(error)}`, { to: 'debug' })
  }
}

async function open($: EngineInterface, band: Band): Promise<void> {
  await update($, switcher, w => w ?? CLOSED)
  await $.ui.open({ id: PANE, title: 'Prompts', focus: true, closeOnEscape: true, rows: ROWS, columns: COLUMNS })
  void restore($, band)
}

// Puts the cursor in the filter field: a press does not give the window the keys where the
// prompt had them, and an open asks for them again. Over a draft in the prompt it is refused.
async function type($: EngineInterface, band: Band): Promise<void> {
  const window = await read($, switcher)
  const { deny } = await $.ui.focus({ requestId: PANE, key: fieldKey(window ?? CLOSED) })
  if (deny !== undefined) await open($, band)
}

// Raises no `ui.close` at this plugin's own hook.
async function close($: EngineInterface): Promise<void> {
  await $.ui.close({ id: PANE })
  await update($, switcher, () => null)
}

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
    await jump($, band, step.prompt)
    return {}
  }
  // `scroll:bottom` is an action of the prompt's alone.
  if (e.component !== 'Prompt') return isWindow ? {} : next(e)
  band.transcript.release()
  redraw($, band)
  return next({ ...e, action: 'scroll:bottom' })
}

export const register: Register = on => {
  const band: Band = { transcript: new Transcript(), record: { isAsked: false, isRestored: false }, arriving: undefined, unsettled: 0, isAsking: false, isFullscreen: false, drawn: '' }
  const { transcript } = band

  on('session.start', async ($, e, next) => {
    await $.command
      .register({ name: 'prompts', description: 'Find one of your prompts and jump to it', immediate: true, isTerminalOnly: true })
      .catch(error => $.ui.log(`/prompts is not there: ${String(error)}`, { to: 'debug' }))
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

  // Only a key held with Meta raises these, so a bracket typed alone waits on nothing. The band
  // holds the keys once the person clicks ▾ or a row: they are heard there too.
  on('ui.key', { component: ['Prompt', 'AbovePrompt', 'Pane'], key: ['[', '{'], meta: true }, ($, e, next) => press($, band, 'up', e, next))
  on('ui.key', { component: ['Prompt', 'AbovePrompt', 'Pane'], key: [']', '}'], meta: true }, ($, e, next) => press($, band, 'down', e, next))

  on('ui.key', { component: 'Pane', requestId: PANE, key: ['up', 'down'] }, async ($, e, next) => {
    if (e.ctrl || e.meta || e.shift) return next(e)
    await move($, band, e.key === 'up' ? -1 : 1)
    return {}
  })

  on('command.run', { command: 'prompts' }, async ($, e) => {
    if (!e.presentation.isFullscreen) return { text: 'The prompts window needs the fullscreen layout ("tui": "fullscreen").' }
    await open($, band)
    return {}
  })

  on('ui.close', { id: PANE }, async ($, e, next) => {
    const r = await next(e)
    await update($, switcher, () => null)
    return r
  })

  on('ui.render', { component: 'AbovePrompt', surface: 'terminal' }, async ($, e, next) => {
    const isOpen = (await read($, switcher)) !== null
    const { view, hasSurvey } = e.props
    band.isFullscreen = e.viewport?.isFullscreen === true
    if (transcript.look(view.isScrolledBack === true, view.agentId !== undefined)) $.ui.invalidate('ui.render')
    band.drawn = face(band)

    const { prompts, index, isAtPrompt } = transcript
    const shown = prompts[index]
    if (!band.isFullscreen || view.agentId !== undefined || hasSurvey || !shown) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="row">
        <Box flexShrink={0}>
          <Text dimColor={!isAtPrompt}>⇡ {index + 1}/{prompts.length} · </Text>
        </Box>
        <Box flexGrow={1} flexShrink={1}>
          <Text wrap="truncate-end" bold={isAtPrompt}>{shown.text}</Text>
        </Box>
        <Box flexShrink={0} flexDirection="row">
          <Text dimColor> ⌥{'{'} ⌥{'}'} </Text>
          <Button key="window" plain label={isOpen ? '▴' : '▾'} onPress={() => (isOpen ? close($) : open($, band))} />
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE, surface: 'terminal' }, async ($, e) => {
    const { filter, moved, field } = (await read($, switcher)) ?? CLOSED
    const { bodyColumns, scroll, view } = e.props
    const { Box, Button, Input, Text } = $.ui.resolve(e)
    const list = entries(transcript, filter)
    const at = chosen(list, transcript.index, moved)
    const choice = list[at]

    const pick = async (prompt: Prompt | undefined) => {
      if (prompt) await jump($, band, prompt)
      await type($, band)
    }
    const step = async (by: number) => {
      await move($, band, by)
      await type($, band)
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
              key={`filter:${field.turn}`}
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
          <Button key="up" plain label=" ˄ " onPress={() => step(-1)} />
          <Button key="down" plain label=" ˅ " onPress={() => step(1)} />
        </Box>
        <Text dimColor>{'─'.repeat(bodyColumns)}</Text>
        {view.agentId !== undefined && <Text dimColor wrap="truncate-end">These are the main conversation’s prompts.</Text>}
        <Box flexDirection="row">
          <Box flexDirection="column" width={width}>
            {!choice && <Text dimColor wrap="truncate-end"> {transcript.prompts.length === 0 ? 'No prompts yet.' : 'No prompt matches.'}</Text>}
            {list.slice(shown.start, shown.end).map(x =>
              x === choice ? (
                <Box key={`row:${x.prompt.id}`} width={width} height={height} overflow="hidden" backgroundColor="userMessageBackground">
                  <Button key={`p:${x.prompt.id}`} plain label={x.line} onPress={() => pick(x.prompt)}>
                    <Box flexDirection="column" width={width - 1}>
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

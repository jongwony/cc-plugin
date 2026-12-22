import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, UiKeyInput, UiKeyResult } from 'claude-code'

import type { Prompt } from '../types'
import { isJumpKey, isPerson, LIST_CAP, READ_CAP, span, Transcript } from './jump.ts'
import type { Direction, Row } from './jump.ts'

const expanded = atom({ plugin: 'prompt-jump', key: 'expanded' } as const, false)

// What the hooks of one load share.
type Band = {
  transcript: Transcript
  // The rows that arrive while a conversation is swapped in or read: which one they belong to
  // is known only after. The latest reading stands.
  arriving: Row[] | undefined
  // What the terminal's band last saw.
  isFullscreen: boolean
  // What the band last drew or was asked to draw, so each change asks once.
  drawn: string
}

const face = ({ transcript }: Band): string => `${transcript.isAtPrompt} ${transcript.index} ${transcript.revision}`

// Drawing is pure (the host refuses a state write from a render hook), so a change seen while
// a row draws asks for the band to be drawn again; every mounted row then reports itself again.
function redraw($: EngineInterface, band: Band): void {
  const now = face(band)
  if (now === band.drawn) return
  band.drawn = now
  $.ui.invalidate('ui.render')
}

// Reads the conversation the session holds now, the newest rows one read gives, and takes the
// rows held back since `arriving` began. One that cannot be read counts as empty, so no prompt
// of another conversation stays.
async function refresh($: EngineInterface, band: Band, arriving: Row[]): Promise<void> {
  const messages = await $.session.messages({ last: READ_CAP }).catch(error => ({ deny: String(error) }))
  if (band.arriving !== arriving) return
  band.arriving = undefined
  if (!Array.isArray(messages)) $.ui.log(`the session's messages could not be read: ${messages.deny}`, { to: 'debug' })
  band.transcript.restart(Array.isArray(messages) ? messages : [], arriving)
  $.ui.invalidate('ui.render')
}

async function reveal($: EngineInterface, band: Band, prompt: Prompt): Promise<void> {
  band.transcript.choose(prompt)
  const { deny } = await $.ui.scroll({ to: { requestId: prompt.id }, block: 'start' }).catch(error => ({ deny: String(error) }))
  if (deny === undefined) band.transcript.land(prompt)
  else {
    band.transcript.release()
    $.ui.toast(`prompt-jump: ${deny}`)
  }
  // The band draws again, and the rows still mounted report where they stand after the move.
  $.ui.invalidate('ui.render')
}

async function press(
  $: EngineInterface,
  band: Band,
  direction: Direction,
  e: UiKeyInput,
  next: (e: UiKeyInput) => Promise<UiKeyResult>,
): Promise<UiKeyResult> {
  const step = band.isFullscreen && isJumpKey(e) ? band.transcript.step(direction) : null
  if (step === null) return next(e)
  // Unanswered in 50 ms, `$` calls included, the key goes on: the scroll is the first of them.
  if (step.kind === 'prompt') {
    await reveal($, band, step.prompt)
    return {}
  }
  // `scroll:bottom` is an action of the prompt's alone.
  if (e.component !== 'Prompt') return next(e)
  band.transcript.release()
  redraw($, band)
  return next({ ...e, action: 'scroll:bottom' })
}

export const register: Register = on => {
  const band: Band = { transcript: new Transcript(), arriving: undefined, isFullscreen: false, drawn: '' }
  const { transcript } = band

  on('session.start', async ($, e, next) => {
    const arriving = (band.arriving = [...(band.arriving ?? [])])
    const r = await next(e)
    await refresh($, band, arriving)
    return r
  })

  // A swap can stand though `next` rejects (a note beneath it was denied), so then too the
  // conversation is read again; a skipped one changed nothing.
  on('session.load', async ($, e, next) => {
    const arriving = (band.arriving = [...(band.arriving ?? [])])
    try {
      const r = await next(e)
      if (r.skip === undefined) await refresh($, band, arriving)
      else if (band.arriving === arriving) {
        band.arriving = undefined
        for (const row of arriving) transcript.add(row)
        redraw($, band)
      }
      return r
    } catch (error) {
      await refresh($, band, arriving)
      throw error
    }
  })

  // Every row of the main conversation, in order, with who sent it. The `queue` door is no row
  // of the conversation: a prompt sent into a running turn comes in as its delivery.
  on('session.append', ($, e, next) => {
    if (e.agentId === undefined && e.door !== 'queue') {
      const isPrompt = isPerson(e.origin.kind) === true && e.message.isMeta !== true
      const row = {
        uuid: e.uuid,
        text: isPrompt ? e.message.content.map(b => (b.type === 'text' ? b.text : '')).join('\n') : undefined,
        toolUses: e.message.content.flatMap(b => (b.type === 'tool_use' && typeof b.id === 'string' ? [b.id] : [])),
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
  on('ui.render', { component: ['UserMessage', 'AssistantMessage', 'ToolUse', 'ToolResult', 'ToolGroup'], surface: 'terminal' }, ($, e, next) => {
    if (e.component === 'UserMessage') transcript.drawn(e.requestId, e.props.origin.kind, e.props.text)
    transcript.report(e.component, e.requestId, e.props.onScreen)
    redraw($, band)
    return next(e)
  })

  // Only a key held with Meta raises these, so a bracket typed alone waits on nothing. The band
  // holds the keys once the person clicks ▾ or a row: they are heard there too.
  on('ui.key', { component: ['Prompt', 'AbovePrompt'], key: ['[', '{'], meta: true }, ($, e, next) => press($, band, 'up', e, next))
  on('ui.key', { component: ['Prompt', 'AbovePrompt'], key: [']', '}'], meta: true }, ($, e, next) => press($, band, 'down', e, next))

  on('ui.render', { component: 'AbovePrompt', surface: 'terminal' }, async ($, e, next) => {
    const isOpen = await read($, expanded)
    const { view, hasSurvey, maxRows, bodyColumns } = e.props
    band.isFullscreen = e.viewport?.isFullscreen === true
    if (view.agentId === undefined && transcript.look(view.isScrolledBack === true)) $.ui.invalidate('ui.render')
    band.drawn = face(band)

    const { prompts, index, isAtPrompt } = transcript
    const shown = prompts[index]
    if (!band.isFullscreen || view.agentId !== undefined || hasSurvey || !shown) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    if (!isOpen) {
      return (
        <Box flexDirection="row">
          <Text dimColor={!isAtPrompt}>⇡ {index + 1}/{prompts.length} · </Text>
          <Box flexGrow={1} flexShrink={1}>
            <Text wrap="truncate-end" bold={isAtPrompt}>{shown.text}</Text>
          </Box>
          <Text dimColor> ⌥{'{'} ⌥{'}'} </Text>
          <Button key="expand" plain label="▾" onPress={() => update($, expanded, () => true)} />
        </Box>
      )
    }

    // The header takes one row; the rest of the band's rows hold the list, so the prompt pointed at shows.
    const { start, end } = span(prompts.length, index, Math.max(1, Math.min(LIST_CAP, maxRows - 1)))
    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Text dimColor>prompts {start + 1}–{end} of {prompts.length} · ⌥{'{'} ⌥{'}'} </Text>
          <Button key="collapse" plain label="▴" onPress={() => update($, expanded, () => false)} />
        </Box>
        {prompts.slice(start, end).map((p, k) => {
          const isAt = isAtPrompt && start + k === index
          return (
            <Box key={`row:${p.id}`} width={bodyColumns} height={1} overflow="hidden">
              <Button key={`p:${p.id}`} plain onPress={() => reveal($, band, p)}>
                <Text inverse={isAt} bold={isAt} wrap="truncate-end">
                  {start + k + 1}. {p.text}
                </Text>
              </Button>
            </Box>
          )
        })}
      </Box>
    )
  })
}

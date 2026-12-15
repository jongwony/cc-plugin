import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Prompt } from '../types'
import { direction, firstLine, keeps, span, step } from './jump.ts'

const cursor = atom({ plugin: 'prompt-jump', key: 'cursor' } as const, null as number | null)
const expanded = atom({ plugin: 'prompt-jump', key: 'expanded' } as const, false)

async function cursorIn($: EngineInterface, prompts: readonly Prompt[]): Promise<number | null> {
  const at = await read($, cursor)
  return at !== null && at < prompts.length ? at : null
}

async function reveal($: EngineInterface, prompts: readonly Prompt[], at: number): Promise<void> {
  const target = prompts[at]
  if (!target) return
  const r = await $.ui.scroll({ to: { requestId: target.id }, block: 'start' })
  if (r.deny) {
    $.ui.toast(`prompt-jump: ${r.deny}`)
    return
  }
  await update($, cursor, () => at)
}

export const register: Register = on => {
  // Drawing is pure, so the list lives here, filled as the transcript draws each row;
  // a reload empties it and the rows, drawn again in transcript order, fill it again.
  const prompts: Prompt[] = []

  on('ui.render', { component: 'UserMessage' }, ($, e, next) => {
    if (keeps(e.requestId, e.props.origin.kind) && !prompts.some(p => p.id === e.requestId)) {
      prompts.push({ id: e.requestId, text: firstLine(e.props.text) })
    }
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    await update($, cursor, () => null).catch(() => undefined)
    return next(e)
  })

  for (const key of ['[', ']', '{', '}']) {
    on('ui.key', { component: 'Prompt', key }, async ($, e, next) => {
      const dir = direction(e)
      if (!dir) return next(e)
      const s = step(await cursorIn($, prompts), prompts.length, dir)
      if (s.kind === 'none') return next(e)
      if (s.kind === 'bottom') {
        await update($, cursor, () => null)
        return next({ ...e, action: 'scroll:bottom' })
      }
      await reveal($, prompts, s.cursor)
      return {}
    })
  }

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const n = prompts.length
    if (e.props.hasSurvey || n === 0) return next(e)

    const at = await cursorIn($, prompts)
    const isOpen = await read($, expanded)
    const { Box, Button, Text } = $.ui.resolve(e)

    if (!isOpen) {
      const shown = at ?? n - 1
      return (
        <Box flexDirection="row">
          <Text dimColor={at === null}>⇡ {shown + 1}/{n} · </Text>
          <Box flexGrow={1} flexShrink={1}>
            <Text wrap="truncate-end" bold={at !== null}>{prompts[shown]!.text}</Text>
          </Box>
          <Text dimColor> ⌥{'{'} ⌥{'}'} </Text>
          <Button key="expand" plain label="▾" onPress={() => update($, expanded, () => true)} />
        </Box>
      )
    }

    const { start, end } = span(n, at)
    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Text dimColor>prompts {start + 1}–{end} of {n} · ⌥{'{'} ⌥{'}'} </Text>
          <Button key="collapse" plain label="▴" onPress={() => update($, expanded, () => false)} />
        </Box>
        {prompts.slice(start, end).map((p, k) => {
          const i = start + k
          const isAt = i === at
          return (
            <Button key={`p:${p.id}`} onPress={() => reveal($, prompts, i)}>
              <Text inverse={isAt} bold={isAt} wrap="truncate-end">
                {i + 1}. {p.text}
              </Text>
            </Button>
          )
        })}
      </Box>
    )
  })
}

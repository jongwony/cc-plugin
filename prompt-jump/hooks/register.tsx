import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Prompt } from '../types'
import { firstLine, isPerson, jumpFor, keeps, KEYS, LIST_CAP, span, within } from './jump.ts'

const cursor = atom({ plugin: 'prompt-jump', key: 'cursor' } as const, null as number | null)
const expanded = atom({ plugin: 'prompt-jump', key: 'expanded' } as const, false)

// What the hooks of one load share. The list is filled as the transcript draws each row:
// a reload or a swap empties it, and the rows, drawn again in transcript order, fill it again.
type Band = {
  prompts: Prompt[]
  // Rows a subagent's conversation keeps, by uuid: never the main transcript's prompts.
  agentRows: Set<string>
  // The key path reads the cursor from here, so `$.ui.scroll` is its first `$` call
  // (`ui.key`: unanswered in 50 ms, `$` calls included, the key goes on). The atom
  // follows it, for the band's drawing and across a reload; undefined until seeded.
  mirror: number | null | undefined
  // What the terminal's band last saw.
  isFullscreen: boolean
  isAgentView: boolean
  wasScrolledBack: boolean | undefined
}

async function setCursor($: EngineInterface, band: Band, at: number | null): Promise<void> {
  band.mirror = at
  await update($, cursor, () => at)
}

// Drawing is pure (the host refuses a state write from a render hook), so a new row, or a
// row drawn again with other text (a rewrite after its first drawing), asks for the band
// to be drawn again instead.
function record($: EngineInterface, band: Band, id: string, text: string): void {
  const known = band.prompts.find(p => p.id === id)
  if (known) {
    if (known.text === text) return
    known.text = text
  } else {
    band.prompts.push({ id, text })
  }
  $.ui.invalidate('ui.render')
}

async function reset($: EngineInterface, band: Band): Promise<void> {
  band.prompts.length = 0
  await setCursor($, band, null)
  $.ui.invalidate('ui.render')
}

async function reveal($: EngineInterface, band: Band, at: number): Promise<void> {
  const target = band.prompts[at]
  if (!target) return
  const r = await $.ui.scroll({ to: { requestId: target.id }, block: 'start' })
  if (r.deny) {
    $.ui.toast(`prompt-jump: ${r.deny}`)
    return
  }
  await setCursor($, band, at)
}

export const register: Register = on => {
  const band: Band = {
    prompts: [],
    agentRows: new Set(),
    mirror: undefined,
    isFullscreen: false,
    isAgentView: false,
    wasScrolledBack: undefined,
  }

  on('session.append', { door: ['prompt', 'queue', 'delivery'] }, ($, e, next) => {
    if (e.agentId !== undefined) band.agentRows.add(e.uuid)
    return next(e)
  })

  // The terminal's own rows only: a remote surface draws the same rows in its own order.
  on('ui.render', { component: 'UserMessage', surface: 'terminal' }, async ($, e, next) => {
    if (keeps(e.requestId, e.props.origin.kind) && !band.isAgentView && !band.agentRows.has(e.requestId)) {
      record($, band, e.requestId, firstLine(e.props.text))
    }
    return next(e)
  })

  // A swap empties the list. `next` can reject after the swap stood (a note a hook beneath
  // denies), and a rewind keeps the session's id, so the catch path cannot tell a swap that
  // stood from one that did not: it empties the list either way, and the rows still drawn
  // fill it again on the redraw the reset asks for.
  on('session.load', async ($, e, next) => {
    const r = await next(e)
    if (r.id !== undefined) await reset($, band)
    return r
  }).catch(async ($, e, next) => {
    try {
      return await next(e)
    } finally {
      await reset($, band).catch(() => undefined)
    }
  })

  // Live again once the person's own prompt has entered; a refused one leaves the cursor.
  on('prompt.submit', async ($, e, next) => {
    const r = await next(e)
    if (isPerson(e.origin?.kind) && r.drop === undefined) await setCursor($, band, null).catch(() => undefined)
    return r
  })

  for (const key of KEYS) {
    // Only a key held with Meta raises the hook, so a bracket typed alone waits on nothing.
    // The band holds the keys once the person clicks ▾ or a row: hear them there too.
    on('ui.key', { component: ['Prompt', 'AbovePrompt'], key, meta: true }, async ($, e, next) => {
      const s = jumpFor(e, band.isFullscreen, band.mirror, band.prompts.length)
      if (!s) return next(e)
      if (s.kind === 'bottom') {
        const r = await next({ ...e, action: 'scroll:bottom' })
        await setCursor($, band, null)
        return r
      }
      await reveal($, band, s.cursor)
      return {}
    })
  }

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // Read before any early return, so the band is drawn again when the cursor moves.
    const stored = await read($, cursor)
    const isOpen = await read($, expanded)
    const view = e.props.view
    // A view at its foot is live, whatever the atom kept from before a reload.
    if (band.mirror === undefined) band.mirror = e.surface === 'terminal' && view.isScrolledBack === false ? null : stored

    if (e.surface === 'terminal') {
      band.isFullscreen = e.viewport?.isFullscreen === true
      band.isAgentView = view.agentId !== undefined
      // Back at the foot by the wheel or a key of the engine's: the band returns to live.
      // Drawing is pure, so only the mirror moves here; the atom follows at the next write.
      if (band.wasScrolledBack === true && view.isScrolledBack === false) band.mirror = null
      if (view.isScrolledBack !== undefined) band.wasScrolledBack = view.isScrolledBack
    }

    const n = band.prompts.length
    if (e.viewport?.isFullscreen !== true || view.agentId !== undefined || e.props.hasSurvey || n === 0) {
      return next(e)
    }

    const at = within(band.mirror, n)
    const { Box, Button, Text } = $.ui.resolve(e)

    if (!isOpen) {
      const shown = at ?? n - 1
      return (
        <Box flexDirection="row">
          <Text dimColor={at === null}>⇡ {shown + 1}/{n} · </Text>
          <Box flexGrow={1} flexShrink={1}>
            <Text wrap="truncate-end" bold={at !== null}>{band.prompts[shown]!.text}</Text>
          </Box>
          <Text dimColor> ⌥{'{'} ⌥{'}'} </Text>
          <Button key="expand" plain label="▾" onPress={() => update($, expanded, () => true)} />
        </Box>
      )
    }

    // The header takes one row; the rest of the band's rows hold the list, so the cursor row shows.
    const { start, end } = span(n, at, Math.max(1, Math.min(LIST_CAP, e.props.maxRows - 1)))
    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Text dimColor>prompts {start + 1}–{end} of {n} · ⌥{'{'} ⌥{'}'} </Text>
          <Button key="collapse" plain label="▴" onPress={() => update($, expanded, () => false)} />
        </Box>
        {band.prompts.slice(start, end).map((p, k) => {
          const i = start + k
          const isAt = i === at
          return (
            <Button key={`p:${p.id}`} onPress={() => reveal($, band, i)}>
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

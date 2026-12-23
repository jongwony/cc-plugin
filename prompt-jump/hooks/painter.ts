// When the terminal is to draw again. This alone knows how the band was last drawn and whether
// the transcript's rows are quiet. The band tells it `drawn`, a row `reported`, which each has the
// transcript take in, and whoever changes what the band shows `changed`; `redraw` has every row
// report itself again.

import type { EngineInterface, RenderInput } from 'claude-code'

import { transcript } from './transcript.ts'

type TranscriptRow = 'UserMessage' | 'AssistantMessage' | 'ToolUse' | 'ToolResult' | 'ToolGroup' | 'CommandOutput'

// The rows a move changes report one by one: this long without a report and all have.
const QUIET_MS = 60

// What the band last drew or was asked to draw, so each change asks once.
let face = ''
// Whether the band was last drawn in the fullscreen layout, and with its line showing.
let seat = { isFullscreen: false, isStanding: false }
// The reports since the screen was last settled.
let unsettled = 0
// Every row has been asked to report again, after a move.
let isAsking = false

const faceNow = (): string => `${transcript.isAtPrompt} ${transcript.index} ${transcript.revision}`

export const bandSeat = (): Readonly<typeof seat> => seat

export function redraw($: EngineInterface): void {
  $.ui.invalidate('ui.render')
}

// Asks for a drawing where the band would show something else. What that rests on is the settled
// screen: the same reports settle the same way, and ask for nothing.
export function changed($: EngineInterface): void {
  const now = faceNow()
  if (now === face) return
  face = now
  redraw($)
}

// The band is being drawn; true where it has a line to draw.
export function drawn($: EngineInterface, { props, viewport }: RenderInput<'AbovePrompt', 'terminal'>): boolean {
  const { view, hasSurvey, isCollapsed } = props
  const isAway = view.agentId !== undefined
  const isFullscreen = viewport?.isFullscreen === true
  if (transcript.look(view.isScrolledBack === true, isAway)) redraw($)
  face = faceNow()
  const hasLine = isFullscreen && !isAway && !hasSurvey && transcript.prompts.length > 0
  seat = { isFullscreen, isStanding: hasLine && !isCollapsed }
  return hasLine
}

// A row of the transcript is being drawn.
export function reported($: EngineInterface, e: RenderInput<TranscriptRow, 'terminal'>): void {
  if (e.component === 'UserMessage') transcript.drawn(e.requestId, e.props.origin.kind, e.props.text)
  transcript.report(e.component, e.requestId, e.props.onScreen)
  unsettled += 1
  if (unsettled === 1) settle($)
}

// Settles the screen once a whole wait has passed without a report. A row that left by a far
// move has said nothing, so a screen that changed is asked again, by a redraw, until it says the
// same twice.
function settle($: EngineInterface): void {
  const seen = unsettled
  $.clock.after(QUIET_MS, () => {
    if (unsettled !== seen) return settle($)
    unsettled = 0
    const isSame = transcript.hear(isAsking)
    isAsking = (!isSame && transcript.isAtPrompt) || faceNow() !== face
    if (!isAsking) return
    face = faceNow()
    transcript.ask()
    redraw($)
  })
}

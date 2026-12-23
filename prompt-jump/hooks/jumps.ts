// The way to a prompt: `goTo` alone scrolls the transcript to one, climbs to a row Claude Code has
// not drawn, and tells the person where it cannot get there; `letGo` ends the last jump's hold on
// the band.

import type { EngineInterface } from 'claude-code'

import { changed, redraw } from './painter.ts'
import { transcript } from './transcript.ts'

// How long a page of earlier rows takes to be drawn.
const PAGE_MS = 30

// How many times in a row no page may come.
export const CLIMB_TRIES = 4

// Scrolls to the first of `rows` where Claude Code has not drawn it, and says whether it got
// there. It draws the rows before a compaction a page at a time, as the top of those it has
// comes on screen: so to the first row it has drawn, again, while that is another one each
// time. `scrollTo` says whether the row is drawn; `rest` waits for a page.
export const climb = async (
  rows: readonly string[],
  scrollTo: (id: string) => Promise<boolean>,
  rest: () => Promise<void>,
): Promise<boolean> => {
  let first = rows.length
  for (let still = 0; still < CLIMB_TRIES; ) {
    let [low, high] = [0, first]
    while (low < high) {
      const middle = Math.floor((low + high) / 2)
      if (await scrollTo(rows[middle]!)) high = middle
      else low = middle + 1
    }
    still = high < first ? 0 : still + 1
    first = high
    if (first < rows.length && (await scrollTo(rows[first]!)) && first === 0) return true
    await rest()
  }
  return false
}

// Resolves whether the transcript refused the prompt. The scroll is its first `$` call: a key
// unanswered in 50 ms goes on. A later jump ends an earlier one.
export async function goTo($: EngineInterface, id: string): Promise<boolean> {
  const jump = transcript.choose(id)
  if (!jump) return false
  const scroll = (requestId: string) =>
    $.ui.scroll({ to: { requestId }, block: 'start' }).catch(error => ({ deny: String(error) }))
  const { deny } = await scroll(id)
  let hasMoved = false
  const isDrawn = async (row: string) => {
    if (!transcript.isChosen(jump) || (await scroll(row)).deny !== undefined) return false
    hasMoved = true
    return true
  }
  const isThere = deny === undefined || (await climb(transcript.climbable(jump.prompt), isDrawn, () => $.clock.sleep(PAGE_MS)))
  const isRefused = !isThere && transcript.release(jump)
  if (isThere) transcript.land(jump)
  if (isRefused) $.ui.toast(`prompt-jump: the transcript does not show that prompt${hasMoved ? ' and has moved' : ''} (${deny})`)
  // The band draws again, and the rows still mounted report where they stand after the move.
  redraw($)
  return isRefused
}

export function letGo($: EngineInterface): void {
  transcript.release()
  changed($)
}

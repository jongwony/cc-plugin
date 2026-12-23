import type { EngineInterface, RenderInput } from 'claude-code'

import { age, cells, fit, stretch } from './switcher.ts'
import { transcript } from './transcript.ts'
import { filterBy, jump, look, move, submit, type } from './window.ts'

// Below this many columns the ticks are left out.
const TICKS_FROM = 40

// The prompts window's pane.
export async function drawPane($: EngineInterface, e: RenderInput<'Pane', 'terminal'>) {
  const { Box, Button, Input, Text } = $.ui.resolve(e)
  const { bodyColumns, scroll, view } = e.props
  const { field, list, at } = await look($)
  const choice = list[at]

  // The cursor goes back to the field from what was pressed.
  const back = (act: Promise<void>) => act.then(() => type($))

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
            key={field.key}
            placeholder="filter prompts"
            submitLabel="jump"
            autoFocus
            value={field.text}
            onInput={value => filterBy($, value)}
            onSubmit={value => back(submit($, value))}
          />
        </Box>
        <Button key="up" plain label=" ↑ " onPress={() => back(move($, -1))} />
        <Button key="down" plain label=" ↓ " onPress={() => back(move($, 1))} />
      </Box>
      <Text dimColor>{'─'.repeat(bodyColumns)}</Text>
      {view.agentId !== undefined && <Text dimColor wrap="truncate-end"> These are the main conversation’s prompts.</Text>}
      <Box flexDirection="row">
        <Box flexDirection="column" width={width}>
          {!choice && <Text dimColor wrap="truncate-end"> {transcript.prompts.length === 0 ? 'No prompts yet.' : 'No prompt matches.'}</Text>}
          {list.slice(shown.start, shown.end).map(x =>
            x === choice ? (
              <Box key={`row:${x.prompt.id}`} width={width} height={height} overflow="hidden" backgroundColor="userMessageBackground">
                <Button key={`p:${x.prompt.id}`} plain label={x.line} onPress={() => back(jump($, x.prompt.id))}>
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
                <Button key={`p:${x.prompt.id}`} plain label={fit(x.line, inner)} onPress={() => back(jump($, x.prompt.id))} />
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
}

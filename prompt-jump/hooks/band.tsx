import type { EngineInterface, RenderInput } from 'claude-code'

import { transcript } from './transcript.ts'
import { isOpen, toggle } from './window.ts'

// The band's line, where the transcript has a prompt to point at.
export async function drawBand($: EngineInterface, e: RenderInput<'AbovePrompt', 'terminal'>) {
  const { Box, Button, Text } = $.ui.resolve(e)
  const { prompts, index, isAtPrompt } = transcript
  const arrow = (await isOpen($)) ? '▾' : '▸'
  return (
    <Box flexDirection="row">
      <Box flexShrink={0} flexDirection="row">
        <Button key="window" plain label={`jump ⌥j ${arrow}`} onPress={() => toggle($)} />
        <Text dimColor={!isAtPrompt}> ⇡ {index + 1}/{prompts.length} · </Text>
      </Box>
      <Box flexGrow={1} flexShrink={1}>
        <Text wrap="truncate-end" bold={isAtPrompt}>{prompts[index]?.text}</Text>
      </Box>
      <Box flexShrink={0}>
        <Text dimColor> ⌥{'{'} ⌥{'}'}</Text>
      </Box>
    </Box>
  )
}

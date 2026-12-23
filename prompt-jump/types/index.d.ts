// One prompt the person sent.
export type Prompt = {
  // The message's uuid: what `$.ui.scroll` reveals.
  id: string
  // Its one-line label.
  text: string
  // Its row's place in the transcript.
  at: number
}

// The prompts window while it is open.
export type Switcher = {
  // What the filter field holds.
  filter: string
  // The id of the prompt the person moved the choice to; none, and the choice follows the
  // prompt the band points at.
  moved?: string | undefined
  // The field as last drawn. Enter empties a field, and one drawn again under its key with the
  // same text stays empty: each Enter draws a new one, holding what the last one did.
  field: { turn: number; text: string }
}

declare module 'claude-code' {
  interface PluginState {
    'prompt-jump': {
      switcher: Switcher | null
      // Whether the transcript file is to be read for what the session does not list.
      isFileWanted: boolean
    }
  }
}

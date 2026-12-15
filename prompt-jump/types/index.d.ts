// One prompt the person sent, as its transcript row carries it.
export type Prompt = {
  // The row's requestId: the message's uuid, what `$.ui.scroll` reveals.
  id: string
  // The prompt's first line.
  text: string
}

declare module 'claude-code' {
  interface PluginState {
    'prompt-jump': {
      // Index into the prompt list the band points at; null while the view is live at the bottom.
      cursor: number | null
      // Whether the band shows the list instead of one line.
      expanded: boolean
    }
  }
}

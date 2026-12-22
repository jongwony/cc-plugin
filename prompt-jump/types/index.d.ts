// One prompt the person sent.
export type Prompt = {
  // The message's uuid: what `$.ui.scroll` reveals.
  id: string
  // Its one-line label.
  text: string
  // Its row's place in the transcript.
  at: number
  // Whether its row reports which part of it is on screen.
  isReporting: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'prompt-jump': {
      // Whether the band shows the list instead of one line.
      expanded: boolean
    }
  }
}

// The /fork ids this session has already opened a pane for.
export type HandledForks = readonly string[]

declare module 'claude-code' {
  interface PluginState {
    'rex-pane': {
      handledForks: HandledForks
      // Whether this session has already shown the toast for a rex socket blocked by a sandbox.
      sandboxToasted: boolean
      // Whether this process was once verified as a session the Claude daemon runs; kept true once established.
      daemonRun: boolean
    }
  }
}

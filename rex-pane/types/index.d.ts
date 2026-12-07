// Whether this session has already shown the toast for a rex socket blocked by a sandbox.
export type SandboxToasted = boolean

declare module 'claude-code' {
  interface PluginState {
    'rex-pane': {
      sandboxToasted: SandboxToasted
    }
  }
}

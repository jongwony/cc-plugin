export type LineageNode = { sessionId: string; name: string; status: string }

export type LineageView = { parent: LineageNode | null; children: LineageNode[] }

declare module 'claude-code' {
  interface PluginState {
    stint: { view: Shaped<LineageView>; isExpanded: Shaped<boolean> }
  }
}

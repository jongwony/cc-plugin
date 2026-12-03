export type LineageNode = { sessionId: string; name: string; status: string }

/** `self`: the name this session's registry row gives, null where no row names it. */
export type LineageView = { self: string | null; parent: LineageNode | null; children: LineageNode[] }

declare module 'claude-code' {
  interface PluginState {
    stint: { view: Shaped<LineageView>; isExpanded: Shaped<boolean> }
  }
}

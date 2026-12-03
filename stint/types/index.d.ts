export type LineageNode = { sessionId: string; name: string; status: string }

/**
 * `self`: the name this session's registry row gives, null where no row names it.
 * `main`: no lineage edge names this session as its child and its name does not start with
 *   `stint::`; false until a load reads the edges.
 */
export type LineageView = { self: string | null; main: boolean; parent: LineageNode | null; children: LineageNode[] }

declare module 'claude-code' {
  interface PluginState {
    stint: { view: Shaped<LineageView>; isExpanded: Shaped<boolean> }
  }
}

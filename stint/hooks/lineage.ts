import type { LineageNode, LineageView } from '../types'

export type Edge = {
  parent: string
  child: string
  name: string
  /** The job directory recorded for each end; null for an end with no job, absent on a legacy edge. */
  parentJobDir?: string | null
  childJobDir?: string | null
}
export type Live = { status: string; name?: string }

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
const EDGE_FILE = new RegExp(`^(${UUID})__(${UUID})\\.json$`)

export const EMPTY: LineageView = { self: null, main: false, parent: null, children: [] }

/** The name prefix the stint skill gives every Stint: a session named with it is a child from its start. */
const STINT_PREFIX = 'stint::'

const JOB_DIR = /^\/.+\/jobs\/[0-9a-f]{8}$/

/** A recorded job directory the band accepts: absolute, and ending in `/jobs/<8 hex>`. */
export function isJobDir(v: unknown): v is string {
  return typeof v === 'string' && JOB_DIR.test(v)
}

/** Whether a rejected `$.fs` call reports a missing path: the host ends that message, and no other, with this marker. */
export function isMissing(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return / failed: ENOENT$/.test(message)
}

/**
 * A job's `state.json` text read for `sessionId`: null unless it names that session (what puts
 * the job in the fleet); else the name the fleet lists the job under, where it has one.
 */
export function jobState(stateText: string, sessionId: string): { name?: string } | null {
  let state: unknown
  try {
    state = JSON.parse(stateText)
  } catch {
    return null
  }
  if (typeof state !== 'object' || state === null) return null
  const d = state as Record<string, unknown>
  if (d.sessionId !== sessionId) return null
  return typeof d.name === 'string' && d.name !== '' ? { name: d.name } : {}
}

/** The two ids an edge file's name carries, or null for any other name. */
export function edgeIds(fileName: string): { parent: string; child: string } | null {
  const m = EDGE_FILE.exec(fileName)
  return m ? { parent: m[1]!, child: m[2]! } : null
}

/** An edge file's content, held to the ids its name carries; null when it does not parse. */
export function parseEdge(fileName: string, text: string): Edge | null {
  const ids = edgeIds(fileName)
  if (ids === null) return null
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof data !== 'object' || data === null) return null
  const d = data as Record<string, unknown>
  if (d.parent !== ids.parent || d.child !== ids.child) return null
  const name = typeof d.name === 'string' && d.name !== '' ? d.name : ids.child.slice(0, 8)
  // A field that is not a job directory reads as absent: the edge is then treated as a legacy one.
  const jobDir = (v: unknown) => (isJobDir(v) ? v : v === null ? null : undefined)
  const edge: Edge = { parent: ids.parent, child: ids.child, name }
  const parentJobDir = jobDir(d.parentJobDir)
  const childJobDir = jobDir(d.childJobDir)
  if (parentJobDir !== undefined) edge.parentJobDir = parentJobDir
  if (childJobDir !== undefined) edge.childJobDir = childJobDir
  return edge
}

/** A session registry file's id, status and name; null when it is not one. */
export function parseRegistry(text: string): ({ sessionId: string } & Live) | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof data !== 'object' || data === null) return null
  const d = data as Record<string, unknown>
  if (typeof d.sessionId !== 'string') return null
  return {
    sessionId: d.sessionId,
    status: typeof d.status === 'string' && d.status !== '' ? d.status : 'live',
    ...(typeof d.name === 'string' && d.name !== '' ? { name: d.name } : {}),
  }
}

function node(
  sessionId: string,
  fallbackName: string,
  live: ReadonlyMap<string, Live>,
  jobNames: ReadonlyMap<string, string>,
): LineageNode {
  const found = live.get(sessionId)
  return {
    sessionId,
    name: found?.name ?? jobNames.get(sessionId) ?? fallbackName,
    status: found?.status ?? 'stopped',
  }
}

/**
 * One level up and down from `self`: the edge naming it as child, and those naming it as parent,
 * each end drawn only while `visible` holds its id. An end without a registry row takes the name
 * its job's `state.json` gives (`jobNames`), as the fleet lists it.
 */
export function buildView(
  self: string,
  edges: readonly Edge[],
  live: ReadonlyMap<string, Live>,
  visible: ReadonlySet<string>,
  jobNames: ReadonlyMap<string, string> = new Map(),
): LineageView {
  const up = edges
    .filter(e => e.child === self && visible.has(e.parent))
    .sort((a, b) => a.parent.localeCompare(b.parent))[0]
  const seen = new Set<string>()
  const children: LineageNode[] = []
  for (const e of edges) {
    if (e.parent !== self || e.child === self || seen.has(e.child) || !visible.has(e.child)) continue
    seen.add(e.child)
    children.push(node(e.child, e.name, live, jobNames))
  }
  children.sort((a, b) => Number(a.status === 'stopped') - Number(b.status === 'stopped') || a.name.localeCompare(b.name))
  const name = live.get(self)?.name ?? null
  return {
    self: name,
    main: !edges.some(e => e.child === self) && !(name?.startsWith(STINT_PREFIX) ?? false),
    parent: up === undefined ? null : node(up.parent, up.parent.slice(0, 8), live, jobNames),
    children,
  }
}

/** This session's row: its registry name, or `이 세션` without one; `(main)` follows where the view marks it main. */
export function selfLabel(view: LineageView): string {
  const name = view.self ?? '이 세션'
  return view.main ? `${name} (main)` : name
}

export const isRunning = (n: LineageNode) => n.status !== 'stopped'

/** The prompt key that folds and unfolds the band: meta+s (left Option+s where Option sends meta). */
export const SHORTCUT_KEY = 's'

/** Whether a key pressed at the prompt is the band's shortcut, taken only where nothing binds it. */
export function isShortcut(e: { key: string; meta?: true; ctrl?: true; shift?: true; action?: string }): boolean {
  return e.key === SHORTCUT_KEY && e.meta === true && e.ctrl !== true && e.shift !== true && e.action === undefined
}

export function mark(status: string): string {
  if (status === 'stopped') return '○'
  if (status === 'idle') return '◐'
  return '●'
}

const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]|\p{Extended_Pictographic}|[\u{20000}-\u{3FFFD}]/u

const cells = (ch: string) => (WIDE.test(ch) ? 2 : 1)

/** The cells `text` takes, counting East Asian wide characters and emoji as two. */
export function cellWidth(text: string): number {
  return Array.from(text).reduce((n, ch) => n + cells(ch), 0)
}

/** Cut `text` to `width` cells, counting East Asian wide characters and emoji as two. */
export function fit(text: string, width: number): string {
  if (width <= 0) return ''
  let used = 0
  let out = ''
  const chars = Array.from(text)
  if (cellWidth(text) <= width) return text
  for (const ch of chars) {
    const w = cells(ch)
    if (used + w > width - 1) break
    out += ch
    used += w
  }
  return out + '…'
}

export function summary(view: LineageView): string {
  const up = view.parent === null ? '0' : view.parent.name
  const running = view.children.filter(isRunning).length
  return `↑ parent ${up} · ↓ children ${view.children.length} (실행 ${running})`
}

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { LineageView } from '../types'
import {
  EMPTY,
  buildView,
  cellWidth,
  edgeIds,
  fit,
  isMissing,
  isRunning,
  isShortcut,
  jobState,
  mark,
  parseEdge,
  parseRegistry,
  selfLabel,
  summary,
} from './lineage'
import type { Edge, Live } from './lineage'

// Change a tag when its value's fields change: it declines what an earlier
// version stored, which outlives a reload.
const view = atom({ plugin: 'stint', key: 'view' } as const, EMPTY, { shape: 'view-2' })
const isExpanded = atom({ plugin: 'stint', key: 'isExpanded' } as const, false, { shape: 'expanded-1' })

const REFRESH_MS = 30_000
const SHORTCUT_HINT = '⌥s'

// A missing path reads as `missing`; any other failed read rejects.
async function unlessMissing<T>($: EngineInterface, path: string, read: () => Promise<T>, missing: T): Promise<T> {
  try {
    return await read()
  } catch (readError) {
    const gone = await $.fs.stat(path).then(
      () => false,
      (statError: unknown) => isMissing(statError),
    )
    if (gone) return missing
    throw readError
  }
}

async function listNames($: EngineInterface, dir: string): Promise<string[]> {
  const entries = await unlessMissing($, dir, () => $.fs.list(dir), [])
  return entries.filter(e => e.kind === 'file').map(e => e.name)
}

async function readText($: EngineInterface, path: string): Promise<string | null> {
  const text = await unlessMissing<unknown>($, path, () => $.fs.read(path), null)
  return typeof text === 'string' ? text : null
}

// A job directory's state.json read for `sessionId`: null unless it names that session (the
// fleet lists exactly such jobs), else the name the fleet shows the job under, where it has one.
async function jobOf($: EngineInterface, dir: string, sessionId: string): Promise<{ name?: string } | null> {
  const text = await readText($, `${dir}/state.json`)
  return text === null ? null : jobState(text, sessionId)
}

// Proof that a child was removed (`claude rm`, from a session or the fleet): its recorded job
// directory's state.json is missing while the `jobs/` directory holding it still stands.
async function proveRemoved($: EngineInterface, childJobDir: string): Promise<boolean> {
  const jobsDir = childJobDir.slice(0, childJobDir.lastIndexOf('/'))
  const jobsStand = await $.fs.stat(jobsDir).then(
    s => s.kind === 'dir',
    () => false,
  )
  if (!jobsStand) return false
  return $.fs.stat(`${childJobDir}/state.json`).then(
    () => false,
    (err: unknown) => isMissing(err),
  )
}

// One edge file: deleted where its child was removed, else returned; null where it is gone or
// unreadable as an edge. A failed read other than a missing file rejects.
async function sweep($: EngineInterface, path: string, name: string, live: ReadonlyMap<string, Live>): Promise<Edge | null> {
  const stat = await $.fs.stat(path).catch((err: unknown) => {
    if (isMissing(err)) return null
    throw err
  })
  if (stat === null) return null
  const text = await readText($, path)
  const edge = text === null ? null : parseEdge(name, text)
  if (edge === null) return null
  if (
    !live.has(edge.child) &&
    typeof edge.childJobDir === 'string' &&
    stat.version !== undefined &&
    (await proveRemoved($, edge.childJobDir))
  ) {
    // Held to the version read above: an edge rewritten since is left in place, and the view
    // takes it as it now reads; a remove that failed keeps the edge as read.
    const removed = await $.fs.remove(path, { ifVersion: stat.version }).then(
      r => r.isDeleted,
      () => undefined,
    )
    if (removed === true) return null
    if (removed === false) {
      const now = await readText($, path)
      return now === null ? null : parseEdge(name, now)
    }
  }
  return edge
}

async function load($: EngineInterface): Promise<LineageView> {
  const self = await $.session.id()
  const home = await $.env.get('HOME')
  if (home === undefined || home === '') return EMPTY

  // The registry is read first: this session's own row names it even where no edge exists.
  const live = new Map<string, Live>()
  const configDir = await $.env.get('CLAUDE_CONFIG_DIR')
  const accountDir = configDir === undefined || configDir === '' ? `${home}/.claude` : configDir
  const sessionsDir = `${accountDir}/sessions`
  for (const name of await listNames($, sessionsDir)) {
    if (!name.endsWith('.json')) continue
    const text = await readText($, `${sessionsDir}/${name}`)
    const entry = text === null ? null : parseRegistry(text)
    if (entry === null) continue
    const { sessionId, ...rest } = entry
    live.set(sessionId, rest)
  }
  const alone: LineageView = { ...EMPTY, self: live.get(self)?.name ?? null }

  const lineageDir = `${home}/.claude/stint/lineage`
  const names = (await listNames($, lineageDir)).filter(name => edgeIds(name) !== null)
  if (names.length === 0) return alone

  // Every edge whose child has no registry row is read, this session's or not, so a removed
  // child's edge is cleaned by any session's band; only this session's own edges build the view.
  const edges: Edge[] = []
  for (const name of names) {
    const ids = edgeIds(name)!
    const isOwn = ids.parent === self || ids.child === self
    if (!isOwn && live.has(ids.child)) continue
    const kept = sweep($, `${lineageDir}/${name}`, name, live)
    // Another session's edge that cannot be handled is skipped: it never holds up this view.
    const edge = isOwn ? await kept : await kept.catch(() => null)
    if (isOwn && edge !== null) edges.push(edge)
  }
  if (edges.length === 0) return alone

  // An end is shown while the fleet shows it: a live registry row, or a job directory whose
  // state.json names it. A legacy edge, recorded without job directories, is looked up in this
  // account's jobs for display only.
  const visible = new Set<string>([self, ...live.keys()])
  const jobNames = new Map<string, string>()
  const checked = new Set<string>()
  for (const edge of edges) {
    for (const [id, dir] of [
      [edge.parent, edge.parentJobDir],
      [edge.child, edge.childJobDir],
    ] as const) {
      if (visible.has(id) || dir === null) continue
      const candidate = dir ?? `${accountDir}/jobs/${id.slice(0, 8)}`
      const key = `${candidate}\n${id}`
      if (checked.has(key)) continue
      checked.add(key)
      const job = await jobOf($, candidate, id)
      if (job === null) continue
      visible.add(id)
      if (job.name !== undefined) jobNames.set(id, job.name)
    }
  }
  return buildView(self, edges, live, visible, jobNames)
}

// Only the latest refresh to start may write the view.
let generation = 0

// Whether the terminal's band is shown, neither collapsed nor held by a survey: ⌥s is taken only then.
let toggleShown = false

async function refresh($: EngineInterface): Promise<void> {
  const mine = ++generation
  try {
    const next = await load($)
    await update($, view, current => (mine === generation ? next : current))
  } catch {
    // An unreadable state leaves the last view standing.
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await refresh($)
    $.clock.every(REFRESH_MS, () => {
      void refresh($)
    })
    return started
  })

  on('turn.complete', async ($, e, next) => {
    void refresh($)
    return next(e)
  })

  on('ui.key', { component: 'Prompt', key: 's', meta: true }, async ($, e, next) => {
    if (!toggleShown || !isShortcut(e)) return next(e)
    void update($, isExpanded, was => !was)
    return {}
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface === 'terminal') toggleShown = !e.props.hasSurvey && !e.props.isCollapsed
    if (e.props.hasSurvey) return next(e)

    const { Box, Text, Button } = $.ui.resolve(e)
    const v = await read($, view)
    const open = await read($, isExpanded)
    const width = e.props.bodyColumns
    const toggle = () => update($, isExpanded, was => !was)

    // The toggle leads the line, chrome-less; it names the shortcut only on the terminal, where
    // `ui.key` is raised.
    const toggleLabel = (arrow: string) => (e.surface === 'terminal' ? `stint ${SHORTCUT_HINT} ${arrow}` : `stint ${arrow}`)

    if (!open) {
      const label = toggleLabel('▸')
      return (
        <Box>
          <Button key="toggle" plain label={label} onPress={toggle} />
          <Text dimColor> {fit(summary(v), width - cellWidth(label) - 1)}</Text>
        </Box>
      )
    }

    const line = (prefix: string, text: string) => fit(`${prefix}${text}`, width)
    return (
      <Box flexDirection="column">
        <Box>
          <Button key="toggle" plain label={toggleLabel('▾')} onPress={toggle} />
          <Text dimColor> 세션 관계</Text>
        </Box>
        <Text dimColor={v.parent !== null && !isRunning(v.parent)}>
          {v.parent === null
            ? line('  ↑ ', 'parent 0')
            : line('  ↑ ', `${mark(v.parent.status)} ${v.parent.name}  ${v.parent.status}`)}
        </Text>
        <Text bold>{line('  ◆ ', selfLabel(v))}</Text>
        {v.children.length === 0 && <Text dimColor>{line('    ', 'children 0')}</Text>}
        {v.children.map((c, i) => (
          <Text dimColor={!isRunning(c)}>
            {line(i === v.children.length - 1 ? '    └ ' : '    ├ ', `${mark(c.status)} ${c.name}  ${c.status}`)}
          </Text>
        ))}
      </Box>
    )
  })
}

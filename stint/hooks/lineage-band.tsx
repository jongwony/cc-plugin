import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { LineageView } from '../types'
import { EMPTY, SHORTCUT_KEY, buildView, cellWidth, edgeIds, fit, isRunning, isShortcut, mark, parseEdge, parseRegistry, summary } from './lineage'
import type { Edge, Live } from './lineage'

// Change a tag when its value's fields change: it declines what an earlier
// version stored, which outlives a reload.
const view = atom({ plugin: 'stint', key: 'view' } as const, EMPTY, { shape: 'view-1' })
const isExpanded = atom({ plugin: 'stint', key: 'isExpanded' } as const, false, { shape: 'expanded-1' })

const REFRESH_MS = 30_000
const SHORTCUT_HINT = '⌥s'
// Cells a Button takes beside the text before it: a space, then `[ label ]`.
const buttonCells = (label: string) => cellWidth(label) + 5

// A missing path reads as `missing`; any other failed read rejects.
async function unlessMissing<T>($: EngineInterface, path: string, read: () => Promise<T>, missing: T): Promise<T> {
  try {
    return await read()
  } catch (readError) {
    const isMissing = await $.fs.stat(path).then(
      () => false,
      (statError: unknown) => /ENOENT/.test(String(statError)),
    )
    if (isMissing) return missing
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

async function isPresent($: EngineInterface, path: string): Promise<boolean> {
  return unlessMissing($, path, () => $.fs.stat(path).then(() => true), false)
}

async function load($: EngineInterface): Promise<LineageView> {
  const self = await $.session.id()
  const home = await $.env.get('HOME')
  if (home === undefined || home === '') return EMPTY

  const lineageDir = `${home}/.claude/stint/lineage`
  const edges: Edge[] = []
  const files = new Map<Edge, string>()
  for (const name of await listNames($, lineageDir)) {
    const ids = edgeIds(name)
    if (ids === null || (ids.parent !== self && ids.child !== self)) continue
    const text = await readText($, `${lineageDir}/${name}`)
    const edge = text === null ? null : parseEdge(name, text)
    if (edge === null) continue
    edges.push(edge)
    files.set(edge, `${lineageDir}/${name}`)
  }
  if (edges.length === 0) return EMPTY

  const wanted = new Set(edges.flatMap(e => [e.parent, e.child]))
  const live = new Map<string, Live>()
  const configDir = await $.env.get('CLAUDE_CONFIG_DIR')
  const sessionsDir = `${configDir === undefined || configDir === '' ? `${home}/.claude` : configDir}/sessions`
  for (const name of await listNames($, sessionsDir)) {
    if (!name.endsWith('.json')) continue
    const text = await readText($, `${sessionsDir}/${name}`)
    const entry = text === null ? null : parseRegistry(text)
    if (entry === null || !wanted.has(entry.sessionId)) continue
    const { sessionId, ...rest } = entry
    live.set(sessionId, rest)
  }

  // An end is shown while the fleet shows it: a live registry row, or its job directory.
  const visible = new Set<string>([self, ...live.keys()])
  const jobPresent = new Map<string, boolean>()
  const jobDirPresent = async (dir: string) => {
    let present = jobPresent.get(dir)
    if (present === undefined) {
      present = await isPresent($, dir)
      jobPresent.set(dir, present)
    }
    return present
  }
  for (const edge of edges) {
    for (const [id, dir] of [
      [edge.parent, edge.parentJobDir],
      [edge.child, edge.childJobDir],
    ] as const) {
      if (visible.has(id) || typeof dir !== 'string') continue
      if (await jobDirPresent(dir)) visible.add(id)
    }
    // A child whose recorded job directory is gone was removed (`claude rm`): drop its edge.
    if (!visible.has(edge.child) && typeof edge.childJobDir === 'string') {
      await $.fs.remove(files.get(edge)!).catch(() => undefined)
    }
  }
  return buildView(self, edges, live, visible)
}

// Only the latest refresh to start may write the view.
let generation = 0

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
    if (!isShortcut(e)) return next(e)
    void update($, isExpanded, was => !was)
    return {}
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const { Box, Text, Button } = $.ui.resolve(e)
    const v = await read($, view)
    const open = await read($, isExpanded)
    const width = e.props.bodyColumns
    const toggle = () => update($, isExpanded, was => !was)

    // The shortcut rides in the Button's label only on the terminal, where `ui.key` is raised, and
    // only where the line still fits whole.
    const labelFor = (label: string, text: string) => {
      if (e.surface !== 'terminal') return label
      const hinted = `${label} ${SHORTCUT_HINT}`
      return cellWidth(text) + buttonCells(hinted) <= width ? hinted : label
    }

    if (!open) {
      const text = `stint ▸ ${summary(v)}`
      const label = labelFor('펼치기', text)
      return (
        <Box>
          <Text dimColor>{fit(text, width - buttonCells(label))} </Text>
          <Button key="toggle" label={label} hotkey={SHORTCUT_KEY} onPress={toggle} />
        </Box>
      )
    }

    const line = (prefix: string, text: string) => fit(`${prefix}${text}`, width)
    const head = 'stint ▾ 세션 관계'
    return (
      <Box flexDirection="column">
        <Box>
          <Text dimColor>{head} </Text>
          <Button key="toggle" label={labelFor('접기', head)} hotkey={SHORTCUT_KEY} onPress={toggle} />
        </Box>
        <Text dimColor={v.parent !== null && !isRunning(v.parent)}>
          {v.parent === null
            ? line('  ↑ ', 'parent 없음')
            : line('  ↑ ', `${mark(v.parent.status)} ${v.parent.name}  ${v.parent.status}`)}
        </Text>
        <Text bold>{line('  ◆ ', '이 세션')}</Text>
        {v.children.length === 0 && <Text dimColor>{line('    ', 'children 없음')}</Text>}
        {v.children.map((c, i) => (
          <Text dimColor={!isRunning(c)}>
            {line(i === v.children.length - 1 ? '    └ ' : '    ├ ', `${mark(c.status)} ${c.name}  ${c.status}`)}
          </Text>
        ))}
      </Box>
    )
  })
}

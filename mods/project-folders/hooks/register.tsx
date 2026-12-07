import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Mode, Tree, View } from '../types'
import {
  add,
  addUnder,
  childrenOf,
  descendants,
  find,
  isTree,
  move,
  moveTargets,
  moveToPath,
  outline,
  pathOf,
  remove,
  rename,
  seed,
  setField,
  type Outcome,
} from './tree'

const PANE = 'project-folders'
const TITLE = 'Projects'
const STORE_KEY = 'tree-1'
const VIEW_KEY = 'expanded-1'

// The session's copies, which the pane draws from; `$.store` keeps them
// between sessions. Change a tag when its shape changes.
const tree = atom({ plugin: 'project-folders', key: 'tree' } as const, { nodes: {} } as Tree, {
  shape: 'tree-1',
})
const view = atom(
  { plugin: 'project-folders', key: 'view' } as const,
  { selected: null, expanded: [], mode: null } as View,
  { shape: 'view-1' },
)

/** Applies a change to the tree, saves it across sessions, and answers its message. */
const commit = async ($: EngineInterface, change: (t: Tree) => Outcome): Promise<Outcome> => {
  let out: Outcome | undefined
  await update($, tree, t => {
    out = change(t)
    return out.tree
  })
  await $.store.set(STORE_KEY, out!.tree)
  return out!
}

const setView = async ($: EngineInterface, change: (v: View) => View) => {
  let next: View | undefined
  await update($, view, v => (next = change(v)))
  await $.store.set(VIEW_KEY, next!.expanded)
}

const openPane = ($: EngineInterface) => $.ui.open({ id: PANE, title: TITLE })

const HELP = [
  '/projects                       open the Projects pane',
  '/projects list                  print the tree',
  '/projects add <path>            add a project, e.g. Personal > Gaming > EverQuest',
  '/projects folder <path>         add a folder (and any missing parents)',
  '/projects move <path> -> <dest> move an item into a folder ("" or / for the top)',
].join('\n')

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const saved = await $.store.get(STORE_KEY)
    const start = isTree(saved) ? saved : seed()
    if (!isTree(saved)) await $.store.set(STORE_KEY, start)
    const expanded = await $.store.get(VIEW_KEY)
    await update($, tree, () => start)
    await update($, view, v => ({
      ...v,
      mode: null,
      expanded: Array.isArray(expanded)
        ? expanded.filter((x): x is string => typeof x === 'string')
        : Object.values(start.nodes)
            .filter(n => n.kind === 'folder')
            .map(n => n.id),
    }))

    await $.command.register({
      name: 'projects',
      description: 'Open your nested project folders, or add/move with: add, folder, move, list',
    })
    await $.tool.register({
      name: 'organize_projects',
      title: 'Organize projects',
      description:
        "Reads and changes the user's own nested project folders (shown in their Projects pane), " +
        'e.g. Personal > Gaming > EverQuest. Paths are folder names joined by " > ". ' +
        'Actions: list (outline of everything); add (path ends with the new item; missing folders are made; kind folder|project, optional link and note); ' +
        'move (path of item, to = destination folder path, "" for top level; missing folders are made); ' +
        'rename (path, name); update (path, link and/or note; "" clears); delete (path, removes everything inside too). ' +
        'A single name finds an item anywhere if it is unique.',
      whenToUse: "When the user asks to file, organize, list, move or rename their projects or project folders.",
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['list', 'add', 'move', 'rename', 'update', 'delete'] },
          path: { type: 'string', description: 'Item path, e.g. "Professional > SCADA > General Ignition"' },
          kind: { type: 'string', enum: ['folder', 'project'], description: 'For add; default project' },
          to: { type: 'string', description: 'For move: destination folder path' },
          name: { type: 'string', description: 'For rename' },
          link: { type: 'string' },
          note: { type: 'string' },
        },
        required: ['action'],
      },
    })

    return next(e)
  })

  // The model's tool.
  on('tool.run', { tool: 'mcp__project-folders__organize_projects' }, async ($, e) => {
    const input = e as unknown as {
      action: string
      path?: string
      kind?: 'folder' | 'project'
      to?: string
      name?: string
      link?: string
      note?: string
    }
    const text = (s: string) => ({ result: s, content: [{ type: 'text' as const, text: s }] })
    try {
      const t = await read($, tree)
      if (input.action === 'list') return text(outline(t))
      const need = () => {
        const hit = input.path ? find(t, input.path) : undefined
        if (!hit) throw new Error(`No item at "${input.path ?? ''}". Current tree:\n${outline(t)}`)
        return hit
      }
      let out: Outcome
      switch (input.action) {
        case 'add':
          out = await commit($, x =>
            add(x, input.path ?? '', input.kind ?? 'project', { link: input.link, note: input.note }),
          )
          break
        case 'move': {
          const hit = need()
          out = await commit($, x => moveToPath(x, hit.id, input.to ?? ''))
          break
        }
        case 'rename': {
          const hit = need()
          out = await commit($, x => rename(x, hit.id, input.name ?? ''))
          break
        }
        case 'update': {
          const hit = need()
          out = await commit($, x => {
            let r: Outcome = { tree: x, message: 'Nothing to change.' }
            if (input.link !== undefined) r = setField(r.tree, hit.id, 'link', input.link)
            if (input.note !== undefined) r = setField(r.tree, hit.id, 'note', input.note)
            return { ...r, message: `Updated ${pathOf(r.tree, hit.id).join(' › ')}.` }
          })
          break
        }
        case 'delete': {
          const hit = need()
          out = await commit($, x => remove(x, hit.id))
          break
        }
        default:
          return { deny: `Unknown action "${input.action}".` }
      }
      if (out.id) await revealAndSelect($, out.id)
      return text(`${out.message}\n\n${outline(out.tree ?? (await read($, tree)))}`)
    } catch (err) {
      return { deny: err instanceof Error ? err.message : String(err) }
    }
  })

  on('command.run', { command: 'projects' }, async ($, e) => {
    const args = e.args.trim()
    const verb = args.split(/\s+/)[0] ?? ''
    const rest = args.slice(verb.length).trim()
    try {
      switch (verb.toLowerCase()) {
        case '':
        case 'open': {
          await openPane($)
          return { text: 'Projects pane opened.' }
        }
        case 'list':
          return { text: outline(await read($, tree)) }
        case 'add':
        case 'folder': {
          const out = await commit($, x => add(x, rest, verb === 'folder' ? 'folder' : 'project'))
          if (out.id) await revealAndSelect($, out.id)
          return { text: out.message }
        }
        case 'move': {
          const [from = '', to = ''] = rest.split(/\s*->\s*/)
          const t = await read($, tree)
          const hit = find(t, from)
          if (!hit) return { text: `No item at "${from}".` }
          const out = await commit($, x => moveToPath(x, hit.id, to === '/' ? '' : to))
          await revealAndSelect($, hit.id)
          return { text: out.message }
        }
        default:
          return { text: HELP }
      }
    } catch (err) {
      return { text: err instanceof Error ? err.message : String(err) }
    }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input, Link } = $.ui.resolve(e)
    const t = await read($, tree)
    const v = await read($, view)
    const sel = v.selected ? t.nodes[v.selected] : undefined
    const open = new Set(v.expanded)

    // Where "+ Folder" and "+ Project" put the new item.
    const target = sel ? (sel.kind === 'folder' ? sel.id : sel.parent) : null
    const targetLabel = target ? pathOf(t, target).join(' › ') : 'top level'

    const setMode = (mode: Mode | null) => setView($, x => ({ ...x, mode }))
    const act = async (change: (x: Tree) => Outcome) => {
      try {
        const out = await commit($, change)
        if (out.id) await revealAndSelect($, out.id)
        else await setView($, x => ({ ...x, mode: null, selected: out.id ?? null }))
        $.ui.toast(out.message)
      } catch (err) {
        $.ui.toast(err instanceof Error ? err.message : String(err))
      }
    }

    // The tree, as one Button per visible row.
    const rows: JSX.Element[] = []
    const walk = (parent: string | null, depth: number) => {
      for (const n of childrenOf(t, parent)) {
        const isFolder = n.kind === 'folder'
        const isOpen = open.has(n.id)
        const count = isFolder ? childrenOf(t, n.id).length : 0
        const mark = isFolder ? (isOpen ? '▾' : '▸') : '•'
        const isSel = n.id === v.selected
        rows.push(
          <Button
            key={`row-${n.id}`}
            plain
            onPress={() =>
              setView($, x => {
                const exp = new Set(x.expanded)
                // A press on a folder toggles it; a second press on a selected
                // project leaves it selected.
                if (isFolder && (x.selected === n.id || !exp.has(n.id))) {
                  if (exp.has(n.id)) exp.delete(n.id)
                  else exp.add(n.id)
                }
                return { ...x, selected: n.id, mode: null, expanded: [...exp] }
              })
            }
          >
            {'  '.repeat(depth)}
            {mark}{' '}
            <Text bold={isFolder} inverse={isSel}>{n.name}</Text>
            {isFolder && <Text dimColor> {count}</Text>}
            {!isFolder && n.note && <Text dimColor> — {n.note}</Text>}
          </Button>,
        )
        if (isFolder && isOpen) walk(n.id, depth + 1)
      }
    }
    walk(null, 0)

    const textModes: Partial<Record<Mode, { label: string; placeholder: string; value?: string; submit: (s: string) => void }>> = {
      addFolder: {
        label: `New folder in ${targetLabel}: `,
        placeholder: 'e.g. Gaming',
        submit: s => act(x => addUnder(x, target, s, 'folder')),
      },
      addProject: {
        label: `New project in ${targetLabel}: `,
        placeholder: 'e.g. EverQuest: Legends',
        submit: s => act(x => addUnder(x, target, s, 'project')),
      },
      ...(sel && {
        rename: {
          label: 'Rename: ',
          placeholder: sel.name,
          value: sel.name,
          submit: (s: string) => act(x => rename(x, sel.id, s)),
        },
        link: {
          label: 'Link: ',
          placeholder: 'https://… (empty clears)',
          value: sel.link ?? '',
          submit: (s: string) => act(x => setField(x, sel.id, 'link', s)),
        },
        note: {
          label: 'Note: ',
          placeholder: 'one line (empty clears)',
          value: sel.note ?? '',
          submit: (s: string) => act(x => setField(x, sel.id, 'note', s)),
        },
      }),
    }
    const field = v.mode ? textModes[v.mode] : undefined

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
          <Button key="add-folder" label="+ Folder" onPress={() => setMode('addFolder')} />
          <Button key="add-project" label="+ Project" variant="primary" onPress={() => setMode('addProject')} />
          {sel && <Button key="rename" label="Rename" onPress={() => setMode('rename')} />}
          {sel && <Button key="move" label="Move" onPress={() => setMode('move')} />}
          {sel && <Button key="link" label="Link" onPress={() => setMode('link')} />}
          {sel && <Button key="note" label="Note" onPress={() => setMode('note')} />}
          {sel && <Button key="delete" label="Delete" onPress={() => setMode('delete')} />}
          <Button
            key="expand"
            label={open.size ? 'Collapse all' : 'Expand all'}
            onPress={() =>
              setView($, x => ({
                ...x,
                expanded: x.expanded.length
                  ? []
                  : Object.values(t.nodes)
                      .filter(n => n.kind === 'folder')
                      .map(n => n.id),
              }))
            }
          />
        </Box>

        {field && (
          <Box flexDirection="column">
            <Input
              key={`input-${v.mode}-${sel?.id ?? 'none'}`}
              label={field.label}
              placeholder={field.placeholder}
              value={field.value}
              autoFocus
              onSubmit={s => field.submit(s)}
            />
            <Button key="cancel" label="Cancel" onPress={() => setMode(null)} />
          </Box>
        )}

        {v.mode === 'move' && sel && (
          <Box flexDirection="column">
            <Text>Move <Text bold>{sel.name}</Text> into:</Text>
            {sel.parent !== null && (
              <Button key="to-top" plain onPress={() => act(x => move(x, sel.id, null))}>
                {'⌂ top level'}
              </Button>
            )}
            {moveTargets(t, sel.id)
              .filter(f => f.id !== sel.parent)
              .map(f => (
                <Button key={`to-${f.id}`} plain onPress={() => act(x => move(x, sel.id, f.id))}>
                  {pathOf(t, f.id).join(' › ')}
                </Button>
              ))}
            <Button key="cancel" label="Cancel" onPress={() => setMode(null)} />
          </Box>
        )}

        {v.mode === 'delete' && sel && (
          <Box flexDirection="column">
            <Text>
              Delete <Text bold>{pathOf(t, sel.id).join(' › ')}</Text>
              {descendants(t, sel.id).length
                ? ` and the ${descendants(t, sel.id).length} item(s) inside it?`
                : '?'}
            </Text>
            <Box flexDirection="row" columnGap={1}>
              <Button key="confirm-delete" label="Delete" variant="primary" onPress={() => act(x => remove(x, sel.id))} />
              <Button key="cancel" label="Cancel" onPress={() => setMode(null)} />
            </Box>
          </Box>
        )}

        <Box flexDirection="column" overflowY="scroll">
          {rows.length === 0 && <Text dimColor>No projects yet. Press + Folder or + Project.</Text>}
          {rows}
        </Box>

        {sel && (
          <Box flexDirection="column">
            <Text dimColor>{pathOf(t, sel.id).join(' › ')}</Text>
            {sel.link && <Link href={sel.link} label={sel.link} />}
            {sel.note && <Text>{sel.note}</Text>}
          </Box>
        )}
      </Box>
    )
  })
}

/** Opens every folder above `id` and selects it, so a change made elsewhere shows. */
async function revealAndSelect($: EngineInterface, id: string) {
  const t = await read($, tree)
  const above: string[] = []
  let at = t.nodes[id]?.parent ?? null
  while (at) {
    above.push(at)
    at = t.nodes[at]?.parent ?? null
  }
  await setView($, x => ({
    ...x,
    mode: null,
    selected: id,
    expanded: [...new Set([...x.expanded, ...above])],
  }))
}


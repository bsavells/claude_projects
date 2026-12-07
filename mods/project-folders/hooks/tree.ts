import type { FolderNode, NodeKind, Tree } from '../types'

// Pure helpers over the folder tree: no `$`, so the pane, the slash command
// and the model's tool all change the tree the same way.

export type Outcome = { tree: Tree; message: string; id?: string }

export const newId = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

export const seed = (): Tree => {
  const nodes: Record<string, FolderNode> = {}
  const add = (id: string, name: string, kind: NodeKind, parent: string | null) => {
    nodes[id] = { id, name, kind, parent }
  }
  add('personal', 'Personal', 'folder', null)
  add('professional', 'Professional', 'folder', null)
  add('gaming', 'Gaming', 'folder', 'personal')
  add('scada', 'SCADA', 'folder', 'professional')
  add('everquest', 'EverQuest: Legends', 'project', 'gaming')
  add('general-ignition', 'General Ignition', 'project', 'scada')
  add('blaise', 'Blaise Controller', 'project', 'professional')
  return { nodes }
}

/** "Personal > Gaming > EverQuest", "Personal/Gaming", "Personal › Gaming". */
export const splitPath = (path: string): string[] =>
  path
    .split(/\s*(?:>|›|\/)\s*/)
    .map(s => s.trim())
    .filter(Boolean)

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export const childrenOf = (tree: Tree, parent: string | null): FolderNode[] =>
  Object.values(tree.nodes)
    .filter(n => n.parent === parent)
    .sort((a, b) =>
      a.kind !== b.kind
        ? a.kind === 'folder'
          ? -1
          : 1
        : a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    )

export const pathOf = (tree: Tree, id: string): string[] => {
  const out: string[] = []
  let at: FolderNode | undefined = tree.nodes[id]
  while (at) {
    out.unshift(at.name)
    at = at.parent ? tree.nodes[at.parent] : undefined
  }
  return out
}

export const descendants = (tree: Tree, id: string): string[] => {
  const out: string[] = []
  const walk = (p: string) => {
    for (const c of childrenOf(tree, p)) {
      out.push(c.id)
      walk(c.id)
    }
  }
  walk(id)
  return out
}

/**
 * Finds a node by its path from the top. A single name that is not at the
 * top level matches a node anywhere, if exactly one has that name.
 */
export const find = (tree: Tree, path: string): FolderNode | undefined => {
  const parts = splitPath(path)
  if (parts.length === 0) return undefined
  let parent: string | null = null
  let hit: FolderNode | undefined
  for (const part of parts) {
    hit = childrenOf(tree, parent).find(n => same(n.name, part))
    if (!hit) break
    parent = hit.id
  }
  if (hit) return hit
  if (parts.length === 1) {
    const all = Object.values(tree.nodes).filter(n => same(n.name, parts[0] ?? ''))
    if (all.length === 1) return all[0]
  }
  return undefined
}

const withNode = (tree: Tree, node: FolderNode): Tree => ({
  nodes: { ...tree.nodes, [node.id]: node },
})

/** Makes each missing folder along `parts`, answering the last folder's id. */
const ensureFolders = (tree: Tree, parts: string[]): { tree: Tree; id: string | null } => {
  let parent: string | null = null
  for (const part of parts) {
    const existing: FolderNode | undefined = childrenOf(tree, parent).find(n => same(n.name, part))
    if (existing) {
      if (existing.kind !== 'folder') {
        throw new Error(`"${existing.name}" is a project, not a folder.`)
      }
      parent = existing.id
    } else {
      const id = newId()
      tree = withNode(tree, { id, name: part, kind: 'folder', parent })
      parent = id
    }
  }
  return { tree, id: parent }
}

export const add = (
  tree: Tree,
  path: string,
  kind: NodeKind,
  extra: { link?: string; note?: string } = {},
): Outcome => {
  const parts = splitPath(path)
  if (parts.length === 0) throw new Error('Give a name or path, e.g. Personal > Gaming > EverQuest.')
  const name = parts[parts.length - 1] ?? ''
  const made = ensureFolders(tree, parts.slice(0, -1))
  const clash = childrenOf(made.tree, made.id).find(n => same(n.name, name))
  if (clash) throw new Error(`"${pathOf(made.tree, clash.id).join(' › ')}" already exists.`)
  const id = newId()
  const node: FolderNode = { id, name, kind, parent: made.id }
  if (extra.link) node.link = extra.link
  if (extra.note) node.note = extra.note
  const next = withNode(made.tree, node)
  return { tree: next, id, message: `Added ${kind} ${pathOf(next, id).join(' › ')}.` }
}

/** Adds a child under `parent` (a folder id, or null for the top level). */
export const addUnder = (tree: Tree, parent: string | null, name: string, kind: NodeKind): Outcome => {
  const prefix = parent ? pathOf(tree, parent) : []
  return add(tree, [...prefix, name.replace(/[>›/]/g, '-')].join(' > '), kind)
}

/** Moves `id` into folder `to` (null: top level), creating `to` along a path when given one. */
export const move = (tree: Tree, id: string, to: string | null): Outcome => {
  const node = tree.nodes[id]
  if (!node) throw new Error('No such item.')
  if (to === id || (to && descendants(tree, id).includes(to))) {
    throw new Error(`Can't move "${node.name}" into itself.`)
  }
  if (to && tree.nodes[to]?.kind !== 'folder') throw new Error('Move into a folder.')
  const clash = childrenOf(tree, to).find(n => n.id !== id && same(n.name, node.name))
  if (clash) throw new Error(`That folder already holds "${clash.name}".`)
  const next = withNode(tree, { ...node, parent: to })
  return { tree: next, id, message: `Moved to ${pathOf(next, id).join(' › ')}.` }
}

export const moveToPath = (tree: Tree, id: string, dest: string): Outcome => {
  const parts = splitPath(dest)
  if (parts.length === 0) return move(tree, id, null)
  const made = ensureFolders(tree, parts)
  return move(made.tree, id, made.id)
}

export const rename = (tree: Tree, id: string, name: string): Outcome => {
  const node = tree.nodes[id]
  const clean = name.trim().replace(/[>›/]/g, '-')
  if (!node) throw new Error('No such item.')
  if (!clean) throw new Error('A name cannot be empty.')
  const clash = childrenOf(tree, node.parent).find(n => n.id !== id && same(n.name, clean))
  if (clash) throw new Error(`"${clean}" already exists there.`)
  return { tree: withNode(tree, { ...node, name: clean }), id, message: `Renamed to ${clean}.` }
}

export const setField = (tree: Tree, id: string, field: 'link' | 'note', value: string): Outcome => {
  const node = tree.nodes[id]
  if (!node) throw new Error('No such item.')
  const copy: FolderNode = { ...node }
  const v = value.trim()
  if (v) copy[field] = v
  else delete copy[field]
  return { tree: withNode(tree, copy), id, message: v ? `${field} set.` : `${field} cleared.` }
}

export const remove = (tree: Tree, id: string): Outcome => {
  const node = tree.nodes[id]
  if (!node) throw new Error('No such item.')
  const gone = new Set([id, ...descendants(tree, id)])
  const nodes: Record<string, FolderNode> = {}
  for (const n of Object.values(tree.nodes)) if (!gone.has(n.id)) nodes[n.id] = n
  const extra = gone.size - 1
  return {
    tree: { nodes },
    message: `Deleted ${node.name}${extra ? ` and ${extra} item${extra === 1 ? '' : 's'} inside` : ''}.`,
  }
}

/** The whole tree as an indented outline, for the model and the command. */
export const outline = (tree: Tree): string => {
  const lines: string[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const n of childrenOf(tree, parent)) {
      const bits = [n.kind === 'folder' ? `${n.name}/` : n.name]
      if (n.note) bits.push(`— ${n.note}`)
      if (n.link) bits.push(`<${n.link}>`)
      lines.push(`${'  '.repeat(depth)}- ${bits.join(' ')}`)
      walk(n.id, depth + 1)
    }
  }
  walk(null, 0)
  return lines.length ? lines.join('\n') : '(empty)'
}

/** Folders a node may move into: every folder but itself and those inside it. */
export const moveTargets = (tree: Tree, id: string): FolderNode[] => {
  const banned = new Set([id, ...descendants(tree, id)])
  const out: FolderNode[] = []
  const walk = (parent: string | null) => {
    for (const n of childrenOf(tree, parent)) {
      if (n.kind !== 'folder' || banned.has(n.id)) continue
      out.push(n)
      walk(n.id)
    }
  }
  walk(null)
  return out
}

/** Whether a tree read from the store has the shape this version writes. */
export const isTree = (v: unknown): v is Tree =>
  !!v &&
  typeof v === 'object' &&
  typeof (v as Tree).nodes === 'object' &&
  Object.values((v as Tree).nodes).every(
    n => n && typeof n.id === 'string' && typeof n.name === 'string' && (n.kind === 'folder' || n.kind === 'project'),
  )

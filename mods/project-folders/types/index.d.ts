export type NodeKind = 'folder' | 'project'

export type FolderNode = {
  id: string
  name: string
  kind: NodeKind
  /** The folder holding it; null at the top level. */
  parent: string | null
  link?: string
  note?: string
}

export type Tree = { nodes: Record<string, FolderNode> }

export type Mode =
  | 'addFolder'
  | 'addProject'
  | 'rename'
  | 'link'
  | 'note'
  | 'move'
  | 'delete'

export type View = {
  selected: string | null
  expanded: string[]
  mode: Mode | null
}

declare module 'claude-code' {
  interface PluginState {
    'project-folders': { tree: Shaped<Tree>; view: Shaped<View> }
  }
}

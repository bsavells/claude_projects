import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'project-folders',
  component: 'Pane',
  requestId: 'project-folders',
  props: {
    title: 'Projects',
    isFocused: false,
    bodyColumns: 50,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const engine = (on: any) => {
  const stored: Record<string, unknown> = {}
  on('store.get', (_: unknown, e: { key: string }) => ({ value: stored[e.key] }))
  on('store.set', (_: unknown, e: { key: string; value: unknown }) => {
    stored[e.key] = e.value
    return { value: undefined }
  })
  on('command.register', () => ({ value: { command: 'projects' } }))
  on('tool.register', () => ({ value: { name: 'mcp__project-folders__organize_projects' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  return stored
}

test('the starter tree shows nested folders on every surface', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /^EverQuest: Legends$/ }))?.text).toBe('EverQuest: Legends')
    expect((await ui.find({ type: 'Text', text: /^General Ignition$/ }))?.text).toBe('General Ignition')
    await ui.unmount()
  }
})

test('the command adds a project under new folders', async ($, on) => {
  const stored = engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const r = await $.command.run({ command: 'projects', args: 'add Personal > Hobbies > Woodworking' })
  expect(r.text).toBe('Added project Personal › Hobbies › Woodworking.')
  const listed = await $.command.run({ command: 'projects', args: 'list' })
  expect(listed.text).toContain('  - Hobbies/\n    - Woodworking')
  expect(JSON.stringify(stored['tree-1'])).toContain('Woodworking')
})

test("the model's tool moves a project", async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const r = await $.tool.call({
    tool: 'mcp__project-folders__organize_projects',
    action: 'move',
    path: 'Blaise Controller',
    to: 'Professional > Controls',
  } as any)
  expect(String((r as any).result)).toContain('Moved to Professional › Controls › Blaise Controller.')
})

test('the pane adds a folder from its buttons', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'add-folder' })
  await ui.input({ key: 'input-addFolder-none', text: 'Family' })
  expect((await ui.find({ type: 'Text', text: /^Family$/ }))?.text).toBe('Family')
  await ui.unmount()
})

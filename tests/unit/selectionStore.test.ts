import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { db } from '../../src/storage/db'
import { storageNotice } from '../../src/storage/storageStatus'
import { useLibraryStore } from '../../src/features/library/libraryStore'
import { useSelectionStore } from '../../src/features/library/selectionStore'
import { useWorkspaceStore } from '../../src/features/workspace/workspaceStore'
import { item } from './support/items'
import { seedItems } from './support/connections'
import { memoryStorage } from './support/storage'

beforeEach(async () => {
  vi.stubGlobal('localStorage', memoryStorage())
  setActivePinia(createPinia())
  await seedItems([
    item('F', null, 'folder'),
    item('f1', 'F'),
    item('f2', 'F'),
    item('G', null, 'folder'),
    item('g1', 'G'),
    item('x', 'y', 'folder'),
    item('y', 'x', 'folder'),
  ])
  await useLibraryStore().refresh()
})
afterEach(() => {
  storageNotice.value = null
  vi.unstubAllGlobals()
})

function setup() {
  const selection = useSelectionStore()
  selection.register('browser', { shown: () => ['f1', 'f2'], selectable: () => ['f1', 'f2'] })
  selection.register('tree', {
    shown: () => ['F', 'f1', 'f2', 'G'],
    selectable: () => ['F', 'f1', 'f2', 'G'],
  })
  return { selection, library: useLibraryStore() }
}

const escape = (inside: string | null, defaultPrevented = false) => ({
  key: 'Escape',
  defaultPrevented,
  preventDefault: vi.fn(),
  target: { closest: (selector: string) => (inside && selector.includes(inside) ? {} : null) },
})

describe('selection store', () => {
  it('shares one selection between surfaces and counts what each does not show', () => {
    const { selection } = setup()
    selection.toggle('f1')
    selection.range('G', 'tree')
    expect([...selection.ids].sort()).toEqual(['G', 'f1', 'f2'])
    expect(selection.notShown('browser')).toBe(1)
    expect(selection.notShown('tree')).toBe(0)
    selection.deselectShown('browser')
    expect([...selection.ids]).toEqual(['G'])
    selection.toggle('F')
    selection.selectAll('browser')
    expect(selection.allSelected('browser')).toBe(true)
    expect(selection.orderedIds()).toEqual(['F', 'f1', 'f2', 'G'])
    expect([...selection.ids].every((id) => typeof id === 'string')).toBe(true)
  })

  it('works out the "Select all" state once per selection and surface contents', () => {
    const selection = useSelectionStore()
    let shown = ['f1', 'f2']
    let reads = 0
    selection.register('browser', {
      shown: () => shown,
      selectable: () => {
        reads++
        return shown
      },
    })
    expect(selection.selectAllState('browser')).toBe(false)
    selection.toggle('f1')
    expect(selection.selectAllState('browser')).toBe('indeterminate')
    selection.toggle('f2')
    expect(selection.selectAllState('browser')).toBe(true)
    expect(selection.allSelected('browser')).toBe(true)
    // The header and the toolbar ask again without a change: no new scan.
    const spy = vi.spyOn(Array.prototype, 'every')
    selection.selectAllState('browser')
    selection.allSelected('browser')
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
    // A new list from the surface is checked again.
    shown = ['f1', 'f2', 'g1']
    expect(selection.selectAllState('browser')).toBe('indeterminate')
    expect(reads).toBeGreaterThan(0)
  })

  it('drops items that stop being visible and announces each remote batch once', async () => {
    const { selection, library } = setup()
    for (const id of ['f1', 'f2', 'g1', 'F', 'G']) selection.toggle(id)
    await db.items.update('f2', { title: 'renamed' })
    await db.items.update('F', { parentId: 'G' })
    await library.refresh()
    await nextTick()
    expect(selection.count).toBe(5)
    expect(selection.announcement).toBe('')
    await db.items.delete('f1')
    await db.items.update('G', { trashedAt: 3 })
    await library.refresh()
    await nextTick()
    expect([...selection.ids]).toEqual([])
    expect(selection.announcement).toBe('5 selected items are no longer in the library')
  })

  it('drops items detached by a stored cycle', async () => {
    const { selection, library } = setup()
    selection.toggle('g1')
    selection.toggle('f1')
    await db.items.update('G', { parentId: 'y' })
    await library.refresh()
    await nextTick()
    expect([...selection.ids]).toEqual(['f1'])
    expect(selection.announcement).toBe('1 selected item is no longer in the library')
  })

  it('removes this tab’s own trashed items without an announcement', async () => {
    const { selection, library } = setup()
    selection.toggle('f1')
    selection.toggle('g1')
    selection.expectRemoval(['f1'])
    await db.items.update('f1', { trashedAt: 1 })
    await library.refresh(['f1'])
    await nextTick()
    expect([...selection.ids]).toEqual(['g1'])
    expect(selection.announcement).toBe('')
  })

  it('clears when the tab must reload or the library is replaced', async () => {
    const { selection, library } = setup()
    selection.toggle('f1')
    storageNotice.value = 'reload-needed'
    await nextTick()
    expect(selection.count).toBe(0)
    expect(selection.blocked).toBe(true)
    storageNotice.value = null
    selection.toggle('f1')
    await library.reload()
    await nextTick()
    expect(selection.count).toBe(0)
  })

  it('clears on Esc unless a field, editor, menu or dialog has focus', () => {
    const { selection } = setup()
    selection.toggle('f1')
    for (const inside of ['input', 'textarea', 'contenteditable', 'menu', 'dialog']) {
      selection.onKeydown(escape(inside) as unknown as KeyboardEvent)
      expect(selection.count).toBe(1)
    }
    selection.onKeydown(escape(null, true) as unknown as KeyboardEvent)
    expect(selection.count).toBe(1)
    useWorkspaceStore().zen = true
    selection.onKeydown(escape(null) as unknown as KeyboardEvent)
    expect(selection.count).toBe(1)
    useWorkspaceStore().zen = false
    const event = escape(null)
    selection.onKeydown(event as unknown as KeyboardEvent)
    expect(selection.count).toBe(0)
    expect(event.preventDefault).toHaveBeenCalled()
  })
})

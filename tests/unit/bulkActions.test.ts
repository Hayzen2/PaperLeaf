import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { toast } from 'vue-sonner'
import { db } from '../../src/storage/db'
import { storageNotice } from '../../src/storage/storageStatus'
import { announce, split, type Message } from '../../src/features/documents/coordination/messages'
import { useDocumentStore } from '../../src/features/documents/documentStore'
import { useLibraryStore } from '../../src/features/library/libraryStore'
import { useSelectionStore } from '../../src/features/library/selectionStore'
import { useBulkStore } from '../../src/features/library/bulkStore'
import { useBulkActions } from '../../src/features/library/useBulkActions'
import { useWorkspaceStore } from '../../src/features/workspace/workspaceStore'
import { item } from './support/items'
import { seedItems } from './support/connections'
import { memoryStorage } from './support/storage'

vi.mock('vue-sonner', () => {
  let next = 0
  const toast = Object.assign(
    vi.fn(() => ++next),
    {
      success: vi.fn(() => ++next),
      error: vi.fn(() => ++next),
      warning: vi.fn(() => ++next),
      dismiss: vi.fn(),
    },
  )
  return { toast }
})
vi.mock('../../src/features/documents/coordination/messages', async (original) => {
  const actual =
    await original<typeof import('../../src/features/documents/coordination/messages')>()
  return { ...actual, announce: vi.fn() }
})

beforeEach(async () => {
  vi.stubGlobal('localStorage', memoryStorage())
  setActivePinia(createPinia())
  vi.clearAllMocks()
  await seedItems([
    item('F', null, 'folder', { order: 1024 }),
    item('f1', 'F', 'note', { order: 1024 }),
    item('f2', 'F', 'note', { order: 2048 }),
    item('G', null, 'folder', { order: 2048 }),
    item('g1', 'G', 'note'),
    item('D', null, 'folder', { order: 3072 }),
  ])
  await useLibraryStore().refresh()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  storageNotice.value = null
})

const row = async (id: string) => (await db.items.get(id))!
const lastToast = () => vi.mocked(toast).mock.calls.at(-1)!
type ToastOptions = {
  description?: string
  action?: { label: string; onClick: () => void }
}

describe('moving to the library root', () => {
  it('goes after the last root item and can be undone', async () => {
    await useBulkActions().move(null, ['f1'])
    expect(await row('f1')).toMatchObject({ parentId: null, order: 4096, rootOrder: 4096 })
    const options = lastToast()[1] as ToastOptions
    options.action!.onClick()
    await vi.waitFor(async () =>
      expect(await row('f1')).toMatchObject({ parentId: 'F', order: 1024 }),
    )
    expect(await row('f1')).not.toHaveProperty('rootOrder')
  })
})

describe('one operation state per tab', () => {
  it('runs simultaneous actions from two instances once and shares the Undo registry', async () => {
    const one = useBulkActions()
    const two = useBulkActions()
    const results = await Promise.all([one.trash(['f1']), two.trash(['f1'])])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(vi.mocked(toast)).toHaveBeenCalledTimes(1)
    // Trash and a move from two entry points: the second does nothing.
    const [trash, move] = await Promise.all([one.trash(['f2']), two.move('D', ['g1'])])
    expect(trash?.status).toBe('done')
    expect(move).toBeNull()
    expect((await row('g1')).parentId).toBe('G')
    const bulk = useBulkStore()
    expect(bulk.undoRecords.size).toBe(2)
    // A running Undo blocks a new operation from anywhere.
    const opId = [...bulk.undoRecords.keys()][0]!
    const undo = one.undo(opId)
    expect(one.running.value && two.running.value).toBe(true)
    expect(await two.favourite(true, ['g1'])).toBeNull()
    await undo
    expect((await row('f1')).trashedAt).toBeNull()
  })

  it('passes every selected id in tree order and keeps the selection after a move', async () => {
    const selection = useSelectionStore()
    for (const id of ['g1', 'f2', 'f1']) selection.toggle(id)
    const result = await useBulkActions().move('D')
    expect(result?.status).toBe('done')
    const orders = await Promise.all(['f1', 'f2', 'g1'].map(async (id) => (await row(id)).order))
    expect(orders).toEqual([1024, 2048, 3072])
    expect(selection.count).toBe(3)
    await useBulkActions().tags({ add: new Set(['x']), remove: new Set() })
    await useBulkActions().favourite(true)
    expect(selection.count).toBe(3)
    await useBulkActions().trash()
    await nextTick()
    expect(selection.count).toBe(0)
    expect(useSelectionStore().announcement).toBe('')
  })
})

describe('failure phases', () => {
  it('changes neither storage nor memory when the transaction fails', async () => {
    const library = useLibraryStore()
    const refresh = vi.spyOn(library, 'refresh')
    const before = library.items
    vi.spyOn(db.items, 'bulkPut').mockRejectedValueOnce(
      new DOMException('full', 'QuotaExceededError'),
    )
    const result = await useBulkActions().favourite(true, ['f1', 'f2'])
    expect(result?.status).toBe('failed')
    expect(refresh).not.toHaveBeenCalled()
    expect(library.items).toBe(before)
    expect((await row('f1')).favorite).toBe(false)
    const [title, options] = vi.mocked(toast.error).mock.calls[0]!
    expect(title).toBe("Couldn't update favourites")
    expect((options as ToastOptions).description).toBe(
      'Browser storage is full. Nothing was changed.',
    )
  })

  it('reports a committed operation as done with Undo when refreshing fails afterwards', async () => {
    const library = useLibraryStore()
    const refresh = vi.spyOn(library, 'refresh').mockRejectedValueOnce(new Error('read failed'))
    const result = await useBulkActions().move('D', ['f1'])
    expect(result?.status).toBe('done')
    expect((await row('f1')).parentId).toBe('D')
    const [title, options] = lastToast() as [string, ToastOptions]
    expect(title).toBe('Moved “f1” to “D”')
    expect(options.description).toContain('The library view will refresh.')
    expect(options.action?.label).toBe('Undo')
    expect(refresh).toHaveBeenLastCalledWith()
    expect(vi.mocked(toast.error)).not.toHaveBeenCalled()
    expect(useBulkStore().undoRecords.size).toBe(1)
  })

  it('reports a committed operation as done when announcing fails', async () => {
    vi.mocked(announce).mockImplementationOnce(() => {
      throw new Error('channel closed')
    })
    const result = await useBulkActions().favourite(true, ['f1'])
    expect(result?.status).toBe('done')
    expect(lastToast()[0]).toBe('Added “f1” to favourites')
    expect(vi.mocked(toast.error)).not.toHaveBeenCalled()
  })

  it('says nothing changed only when nothing was written', async () => {
    const result = await useBulkActions().move('F', ['f1', 'f2'])
    expect(result?.status).toBe('nothing')
    expect(lastToast()[0]).toBe('Nothing to move')
    expect(useBulkStore().undoRecords.size).toBe(0)
  })

  it('does nothing while the tab must reload', async () => {
    storageNotice.value = 'reload-needed'
    expect(await useBulkActions().favourite(true, ['f1'])).toBeNull()
  })
})

describe('announcements and Undo records', () => {
  it('announces only the written ids, in messages under 1 KB', async () => {
    await useBulkActions().move('D', ['f1', 'G'])
    expect(vi.mocked(announce)).toHaveBeenCalledWith({ type: 'items-changed', ids: ['f1', 'G'] })
    const ids = Array.from({ length: 1000 }, (_, i) => `note_${String(i).padStart(16, '0')}`)
    const message = { type: 'items-changed', ids, v: 1, seq: 1, generation: 'g', from: 't' }
    const parts = split(message as Message)
    expect(parts.length).toBeGreaterThan(1)
    for (const part of parts) {
      expect(new TextEncoder().encode(JSON.stringify(part)).length).toBeLessThan(1024)
      expect(Object.keys(part).sort()).toEqual(['from', 'generation', 'ids', 'seq', 'type', 'v'])
    }
    expect(parts.flatMap((part) => ('ids' in part ? part.ids : []))).toEqual(ids)
  })

  it('keeps at most ten Undo records and reverts once when Undo is used twice', async () => {
    const actions = useBulkActions()
    const bulk = useBulkStore()
    for (let i = 0; i < 11; i++) await actions.favourite(i % 2 === 0, ['f1'])
    expect(bulk.undoRecords.size).toBe(10)
    expect(vi.mocked(toast.dismiss)).toHaveBeenCalledTimes(1)
    const newest = [...bulk.undoRecords.keys()].at(-1)!
    const [first, second] = await Promise.all([actions.undo(newest), actions.undo(newest)])
    expect(first?.reverted).toEqual(['f1'])
    expect(second).toBeNull()
    expect(await actions.undo(newest)).toBeNull()
    expect(bulk.undoRecords.has(newest)).toBe(false)
  })

  it('offers to undo the others after a conflict and keeps the newer change', async () => {
    const actions = useBulkActions()
    const bulk = useBulkStore()
    await actions.favourite(true, ['f1', 'f2'])
    const opId = [...bulk.undoRecords.keys()][0]!
    await db.items.update('f2', { favorite: false })
    expect(await actions.undo(opId)).toBeNull()
    const [title, options] = vi.mocked(toast.warning).mock.calls[0] as [string, ToastOptions]
    expect(title).toBe('1 of 2 items changed since')
    expect(options.action?.label).toBe('Undo the other 1')
    expect((await row('f1')).favorite).toBe(true)
    const others = await bulk.runUndo(opId, 'others')
    expect(others?.reverted).toEqual(['f1'])
    expect((await row('f2')).favorite).toBe(false)
    expect(vi.mocked(toast.success).mock.calls.at(-1)![0]).toBe('Undid 1 of 2 items')
  })
})

describe('Trash and open documents', () => {
  it('saves pending edits into a trashed document and keeps busy documents open', async () => {
    const library = useLibraryStore()
    const documents = useDocumentStore()
    const workspace = useWorkspaceStore()
    const saved = await library.create('note', 'G', { title: 'saved' })
    const busy = await library.create('note', 'G', { title: 'busy' })
    await documents.open(saved.id)
    await documents.open(busy.id)
    workspace.tabs = [saved.id, busy.id]
    documents.update(saved.id, { content: { type: 'doc', content: [] } })
    documents.interact(busy.id, true)
    documents.update(busy.id, { content: { type: 'doc', content: [] } })
    const flush = vi.spyOn(documents, 'flush')
    const result = await useBulkActions().trash(['G'])
    expect(result?.status).toBe('done')
    expect(flush).toHaveBeenCalledWith(saved.id)
    expect(documents.unsaved(saved.id)).toBe(false)
    expect(workspace.tabs).toEqual([busy.id])
  })
})

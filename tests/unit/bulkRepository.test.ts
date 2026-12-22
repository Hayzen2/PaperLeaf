import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { db, type PaperleafDb } from '../../src/storage/db'
import { storageNotice } from '../../src/storage/storageStatus'
import { LibraryReplaced } from '../../src/features/documents/revision'
import {
  BulkRefused,
  favouriteChecked,
  loadChains,
  moveChecked,
  storedChildren,
  tagsChecked,
  trashChecked,
  type CheckedResult,
} from '../../src/features/library/bulkRepository'
import { useLibraryStore } from '../../src/features/library/libraryStore'
import type { LibraryItem } from '../../src/features/library/types'
import { item } from './support/items'
import { secondConnection, seedItems } from './support/connections'
import { barrier, deferred } from './support/sync'
import { memoryStorage } from './support/storage'

let other: PaperleafDb
beforeAll(async () => {
  other = await secondConnection()
})
afterAll(() => other.close())
afterEach(() => {
  vi.restoreAllMocks()
  storageNotice.value = null
})

const tags = (...values: string[]) => ({ add: new Set(values), remove: new Set<string>() })
const row = async (id: string) => (await db.items.get(id))!

/** Every selected id lands in exactly one outcome list. */
function expectPartition(result: CheckedResult, selected: string[]) {
  const { changed, carried, unchanged, skipped } = result.outcome
  const all = [...changed, ...carried, ...unchanged, ...skipped.deleted, ...skipped.inTrash]
  all.push(...skipped.detached)
  expect(all.sort()).toEqual([...new Set(selected)].sort())
}

/** Root: folders A (a1, a2), B (b1); notebook N (existing note n1 at order 5000); note r. */
function library(): LibraryItem[] {
  return [
    item('A', null, 'folder', { order: 1024 }),
    item('a1', 'A', 'note', { order: 1024, tags: ['x'], favorite: true, updatedAt: 7 }),
    item('a2', 'A', 'note', { order: 2048 }),
    item('B', null, 'folder', { order: 2048 }),
    item('b1', 'B', 'note', { order: 1024 }),
    item('N', null, 'notebook', { order: 3072 }),
    item('n1', 'N', 'note', { order: 5000 }),
    item('r', null, 'note', { order: 4096 }),
  ]
}

describe('checked move', () => {
  it('changes only place and stamp, appends in tree order and carries descendants', async () => {
    await seedItems(library())
    await db.documents.put({ id: 'a1', title: 'a1', content: { text: 'kept' }, updatedAt: 1 })
    await db.versions.add({
      documentId: 'a1',
      title: 'a1',
      content: {},
      createdAt: 1,
      reason: 'manual',
      words: 0,
    })
    const before = await row('a1')
    const docsBefore = await db.documents.toArray()
    const selected = ['a1', 'b1', 'n1', 'B']
    const result = await moveChecked('op1', selected, 'N')
    expect(result.outcome.changed).toEqual(['a1', 'B'])
    expect(result.outcome.carried).toEqual(['b1'])
    expect(result.outcome.unchanged).toEqual(['n1'])
    expectPartition(result, selected)
    const after = await row('a1')
    expect(after).toEqual({ ...before, parentId: 'N', order: 6024, stamps: { place: 'op1' } })
    expect((await row('B')).order).toBe(7048)
    expect((await row('b1')).parentId).toBe('B')
    expect(await db.documents.toArray()).toEqual(docsBefore)
    expect(await db.versions.count()).toBe(1)
    expect(result.entries.map((e) => e.id)).toEqual(['a1', 'B'])
  })

  it('refuses invalid destinations and writes nothing', async () => {
    const rows = [
      ...library(),
      item('T', null, 'folder', { trashedAt: 3 }),
      item('t1', 'T', 'folder'),
      item('x', 'y', 'folder'),
      item('y', 'x', 'folder'),
      item('c', 'N', 'chapter'),
    ]
    const cases: [string[], string | null, RegExp][] = [
      [['a1'], 'gone', /no longer exists/],
      [['a1'], 'T', /in the Trash/],
      [['a1'], 't1', /in the Trash/],
      [['a1'], 'x', /no longer in the library/],
      [['A'], 'A', /contain itself/],
      [['N'], 'c', /inside one of its own children/],
      [['N'], 'B', /A folder cannot hold a notebook/],
      [['B'], 'c', /A chapter cannot hold a folder/],
    ]
    for (const [ids, destination, reason] of cases) {
      await seedItems(rows)
      const snapshot = await db.items.toArray()
      const error = await moveChecked('op', ids, destination).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(BulkRefused)
      expect((error as Error).message).toMatch(reason)
      expect(await db.items.toArray()).toEqual(snapshot)
    }
    // The destination was moved inside a moving item by another tab after planning.
    await seedItems(rows)
    await other.items.update('B', { parentId: 'A' })
    await expect(moveChecked('op', ['A'], 'B')).rejects.toThrow(/inside one of its own children/)
    expect((await row('A')).parentId).toBeNull()
  })

  it('lets only one of two crossing moves commit', async () => {
    await seedItems([item('X', null, 'folder'), item('Y', null, 'folder')])
    const start = barrier(2)
    const results = await Promise.allSettled([
      start().then(() => moveChecked('opA', ['X'], 'Y', undefined, db)),
      start().then(() => moveChecked('opB', ['Y'], 'X', undefined, other)),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult
    expect(rejected.reason).toBeInstanceOf(BulkRefused)
    const [x, y] = [await row('X'), await row('Y')]
    expect(x.parentId === 'Y' && y.parentId === 'Y').toBe(false)
    expect(x.parentId === null || y.parentId === null).toBe(true)
  })

  it('recomputes top-level items inside the transaction', async () => {
    await seedItems(library())
    const planned = deferred()
    const pending = planned.promise.then(() => moveChecked('op', ['A', 'a1'], 'N'))
    // Another tab moves a1 out of A and moves r into A after this tab planned.
    await other.items.update('a1', { parentId: 'B' })
    await other.items.update('r', { parentId: 'A' })
    planned.resolve()
    const result = await pending
    expect(result.outcome.changed.sort()).toEqual(['A', 'a1'])
    expect((await row('a1')).parentId).toBe('N')
    expect((await row('r')).parentId).toBe('A')
    expect((await row('r')).stamps).toBeUndefined()
    expectPartition(result, ['A', 'a1'])

    await seedItems(library())
    await other.items.update('a1', { parentId: 'B' })
    const trashed = await trashChecked('op', ['A', 'a1'])
    expect(trashed.outcome.changed.sort()).toEqual(['A', 'a1'])
    expect((await row('a1')).trashedAt).not.toBeNull()
  })

  it('orders concurrent moves from stored records only', async () => {
    setActivePinia(createPinia())
    vi.stubGlobal('localStorage', memoryStorage())
    const library = useLibraryStore()
    library.items = [item('A', null, 'folder', { order: 999_999 })]
    const get = vi.spyOn(library, 'get')
    await seedItems([
      item('A', null, 'folder', { order: 1024 }),
      item('f', null, 'note', { order: 9000 }),
      item('m1', 'A'),
      item('m2', 'A'),
      item('C', null, 'folder', { order: 2048 }),
      item('c0', 'C', 'note', { order: 3000 }),
      item('k1', 'A', 'note'),
      item('k2', 'A', 'note'),
      ...Array.from({ length: 30 }, (_, i) => item('pg' + i, 'c0', 'page')),
    ])
    const start = barrier(4)
    await Promise.all([
      start().then(() => moveChecked('o1', ['m1'], null, undefined, db)),
      start().then(() => moveChecked('o2', ['m2'], null, undefined, other)),
      start().then(() => moveChecked('o3', ['k1'], 'C', undefined, db)),
      start().then(() => moveChecked('o4', ['k2'], 'C', undefined, other)),
    ])
    const rootOrders = [(await row('m1')).order, (await row('m2')).order].sort()
    expect(rootOrders).toEqual([10024, 11048])
    const childOrders = [(await row('k1')).order, (await row('k2')).order].sort()
    expect(childOrders).toEqual([4024, 5048])
    expect(get).not.toHaveBeenCalled()
    vi.unstubAllGlobals()

    // The root loads only root records: other rows are never read, only keys.
    const bulkGet = vi.spyOn(db.items, 'bulkGet')
    const roots = await storedChildren(db, null)
    expect(bulkGet).toHaveBeenCalledTimes(1)
    expect([...bulkGet.mock.calls[0]![0]].sort()).toEqual(['A', 'C', 'f', 'm1', 'm2'])
    expect(roots.every((r) => r.parentId === null)).toBe(true)
    expect(roots.map((r) => r.id).sort()).toEqual(['A', 'C', 'f', 'm1', 'm2'])
  })

  it('places a drop at the end and says so when the insertion sibling is gone', async () => {
    await seedItems([
      item('P', null, 'folder'),
      item('s1', 'P', 'note', { order: 1024 }),
      item('s2', 'P', 'note', { order: 2048 }),
      item('d', null, 'note'),
    ])
    await other.items.update('s1', { parentId: null })
    const moved = await moveChecked('op', ['d'], 'P', { kind: 'before', id: 's1' })
    expect(moved.outcome.note).toBe('insertion-target-moved')
    expect(await row('d')).toMatchObject({ parentId: 'P', order: 3072 })
    await other.items.delete('s2')
    const again = await moveChecked('op2', ['s1'], 'P', { kind: 'before', id: 's2' })
    expect(again.outcome.note).toBe('insertion-target-moved')
  })

  it('refuses a drop into an item that another tab nested inside the dragged item', async () => {
    await seedItems([item('D', null, 'folder'), item('T', null, 'folder')])
    await other.items.update('T', { parentId: 'D' })
    await expect(moveChecked('op', ['D'], 'T', { kind: 'end' })).rejects.toBeInstanceOf(BulkRefused)
  })

  it('stamps siblings that are renumbered to make room for a drop', async () => {
    await seedItems([
      item('P', null, 'folder'),
      item('s1', 'P', 'note', { order: 5, title: 'a' }),
      item('s2', 'P', 'note', { order: 5, title: 'b' }),
      item('d', 'P', 'note', { order: 9 }),
    ])
    const result = await moveChecked('op', ['d'], 'P', { kind: 'before', id: 's2' })
    expect(result.outcome.changed).toEqual(['d'])
    expect(result.outcome.reordered.sort()).toEqual(['s1', 's2'])
    expect((await row('s1')).stamps).toEqual({ place: 'op' })
    expect((await row('s2')).order).toBe(3072)
    expect((await row('d')).order).toBe(2048)
    // An explicit drop at the end moves an item that is already inside the destination.
    const end = await moveChecked('op2', ['s1'], 'P', { kind: 'end' })
    expect(end.outcome.changed).toEqual(['s1'])
    // An ordinary move to the same place changes nothing.
    const same = await moveChecked('op3', ['s1'], 'P')
    expect(same.outcome.unchanged).toEqual(['s1'])
  })
})

describe('stored ancestors and vanished items', () => {
  it('skips items under a container trashed after planning, detached items and deleted ones', async () => {
    const selected = ['a1', 'xn', 'r', 'orphan', 'b1']
    for (const run of [
      () => tagsChecked('op', selected, tags('t')),
      () => favouriteChecked('op', selected, true),
      () => trashChecked('op', selected),
      () => moveChecked('op', selected, 'N'),
    ]) {
      await seedItems([
        ...library(),
        item('x', 'y', 'folder'),
        item('y', 'x', 'folder'),
        item('xn', 'x', 'note'),
        item('orphan', 'missing', 'note'),
      ])
      await other.items.update('A', { trashedAt: 4 })
      await other.items.delete('r')
      const result = await run()
      expect(result.outcome.skipped).toEqual({
        deleted: ['r'],
        inTrash: ['a1'],
        detached: ['xn'],
      })
      expect(result.outcome.changed.sort()).toEqual(['b1', 'orphan'])
      expectPartition(result, selected)
    }
    await expect(moveChecked('op', ['b1'], 'x')).rejects.toBeInstanceOf(BulkRefused)
  })

  it('reads only item rows: the selection and its distinct ancestors', async () => {
    await seedItems([
      item('R', null, 'folder'),
      item('S', 'R', 'folder'),
      item('p', 'S', 'note'),
      item('q', 'S', 'note'),
      item('z', null, 'note'),
    ])
    const bulkGet = vi.spyOn(db.items, 'bulkGet')
    const documents = vi.spyOn(db.documents, 'get')
    const rows = await loadChains(db, ['p', 'q', 'z'])
    expect([...rows.keys()].sort()).toEqual(['R', 'S', 'p', 'q', 'z'])
    const read = bulkGet.mock.calls.flatMap(([keys]) => keys as string[])
    expect(read.sort()).toEqual(['R', 'S', 'p', 'q', 'z'])
    await tagsChecked('op', ['p'], tags('t'))
    expect(documents).not.toHaveBeenCalled()
  })
})

describe('tags, favourites and Trash', () => {
  it('applies tag deltas to stored tags and keeps a tag added by another tab', async () => {
    await seedItems([
      item('a', null, 'note', { tags: ['old', 'keep'], updatedAt: 1 }),
      item('b', null, 'note', { tags: ['Draft', 'draft'], updatedAt: 1 }),
      item('c', null, 'note', { tags: ['new'], updatedAt: 1 }),
    ])
    // Another tab adds "draft" to a after this tab opened its dialog.
    await other.items.update('a', { tags: ['old', 'keep', 'draft'] })
    const change = { add: new Set(['new']), remove: new Set(['old']) }
    const result = await tagsChecked('op', ['a', 'b', 'c'], change, db, 50)
    expect((await row('a')).tags).toEqual(['keep', 'draft', 'new'])
    expect((await row('b')).tags).toEqual(['Draft', 'new'])
    expect(await row('c')).toMatchObject({ tags: ['new'], updatedAt: 1 })
    expect((await row('a')).updatedAt).toBe(50)
    expect(result.outcome.unchanged).toEqual(['c'])
    const removed = await tagsChecked('op2', ['b'], { add: new Set(), remove: new Set(['draft']) })
    expect(removed.outcome.changed).toEqual(['b'])
    expect((await row('b')).tags).toEqual(['new'])
  })

  it('writes explicit favourite values and trashes only top-level items', async () => {
    await seedItems(library())
    const fav = await favouriteChecked('op', ['a1', 'a2'], true)
    expect(fav.outcome).toMatchObject({ changed: ['a2'], unchanged: ['a1'] })
    expect((await row('a2')).updatedAt).toBe(1)
    const trash = await trashChecked('op', ['A', 'a1', 'r'], db, 77)
    expect(trash.outcome).toMatchObject({ changed: ['A', 'r'], carried: ['a1'] })
    expect((await row('a1')).trashedAt).toBeNull()
    expect(await row('A')).toMatchObject({ trashedAt: 77, stamps: { trash: 'op' } })
  })

  it('never opens documents or versions', async () => {
    await seedItems(library())
    const spies = [
      vi.spyOn(db.documents, 'get'),
      vi.spyOn(db.documents, 'bulkGet'),
      vi.spyOn(db.documents, 'update'),
      vi.spyOn(db.versions, 'add'),
      vi.spyOn(db.versions, 'where'),
    ]
    await moveChecked('op', ['a1'], 'B')
    await tagsChecked('op', ['a1'], tags('t'))
    await favouriteChecked('op', ['a1'], false)
    await trashChecked('op', ['a1'])
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })
})

describe('rollback', () => {
  it('writes nothing when a write fails partway or the quota is exceeded', async () => {
    for (const run of [
      () => moveChecked('op', ['a1', 'a2', 'b1'], 'N'),
      () => tagsChecked('op', ['a1', 'a2', 'b1'], tags('t')),
      () => favouriteChecked('op', ['a1', 'a2', 'b1'], true),
      () => trashChecked('op', ['a1', 'a2', 'b1']),
    ]) {
      await seedItems(library())
      const snapshot = await db.items.toArray()
      const original = db.items.bulkPut.bind(db.items)
      const failing = async (rows: readonly LibraryItem[]) => {
        await original(rows.slice(0, 1))
        throw new DOMException('Quota exceeded', 'QuotaExceededError')
      }
      const spy = vi.spyOn(db.items, 'bulkPut').mockImplementationOnce(failing as never)
      await expect(run()).rejects.toMatchObject({ name: 'QuotaExceededError' })
      expect(spy).toHaveBeenCalled()
      expect(await db.items.toArray()).toEqual(snapshot)
      spy.mockRestore()
    }
  })

  it('refuses after the library was replaced', async () => {
    await seedItems(library())
    const meta = (await db.meta.get('database'))!
    await other.meta.put({ ...meta, generation: 'replaced' })
    await expect(trashChecked('op', ['a1'])).rejects.toBeInstanceOf(LibraryReplaced)
    expect((await row('a1')).trashedAt).toBeNull()
    await db.meta.put(meta)
  })
})

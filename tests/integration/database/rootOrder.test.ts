import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, type PaperleafDb } from '@/storage/db'
import { rootOrderOf } from '@/storage/rootOrder'
import { storageNotice } from '@/storage/storageStatus'
import { applyOperation } from '@/features/documents/recovery/recoveryOperations'
import type { Entry } from '@/features/documents/recovery/recoveryJournal'
import { createBackup, parseBackup } from '@/features/export/backup/backupFile'
import { importFiles } from '@/features/export/importNotes'
import { restoreBackup } from '@/features/export/backup/restoreBackup'
import {
  createItem,
  deleteItemsForever,
  duplicateItems,
  loadLibrary,
  patchItems,
  renameChecked,
} from '@/features/library/persistence/libraryRepository'
import {
  favouriteChecked,
  moveChecked,
  tagsChecked,
  trashChecked,
  undoChecked,
} from '@/features/library/bulk/bulkRepository'
import type { LibraryItem } from '@/features/library/types'
import { item } from '../../support/items'
import { secondConnection, seedItems } from '../../support/connections'
import { barrier } from '../../support/sync'
import { memoryStorage } from '../../support/storage'

let other: PaperleafDb
let older: PaperleafDb
beforeAll(async () => {
  other = await secondConnection()
  older = await secondConnection(true)
})
afterAll(() => {
  other.close()
  older.close()
})
beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()))
afterEach(() => {
  vi.unstubAllGlobals()
  storageNotice.value = null
})

const row = async (id: string) => (await db.items.get(id))!

/** The index holds exactly the root items outside the Trash, at their own order. */
async function expectConsistent() {
  const rows = await db.items.toArray()
  for (const r of rows) {
    expect(r.rootOrder, r.id).toBe(rootOrderOf(r))
    if (r.parentId !== null || r.trashedAt) expect(r).not.toHaveProperty('rootOrder')
  }
  const roots = rows.filter((r) => r.parentId === null && !r.trashedAt).map((r) => r.id)
  expect((await db.items.orderBy('rootOrder').primaryKeys()).sort()).toEqual(roots.sort())
}

const library = () => [
  item('A', null, 'folder', { order: 1024 }),
  item('B', null, 'folder', { order: 2048 }),
  item('n', null, 'note', { order: 3072 }),
  item('a1', 'A', 'note', { order: 1024 }),
  item('a2', 'A', 'note', { order: 2048 }),
]

describe('every writer keeps the root index in step', () => {
  beforeEach(() => seedItems(library()))
  afterEach(expectConsistent)

  it('create, rename, metadata, Trash, restore and delete', async () => {
    const root = await createItem({ kind: 'note', title: 'r', parentId: null, order: 4096 })
    const child = await createItem({ kind: 'note', title: 'c', parentId: 'A', order: 4096 })
    expect((await row(root.id)).rootOrder).toBe(4096)
    expect(await row(child.id)).not.toHaveProperty('rootOrder')
    await renameChecked(root.id, 'r', 'renamed')
    await patchItems([{ id: root.id, changes: { trashedAt: 9 } }])
    await expectConsistent()
    await patchItems([{ id: root.id, changes: { trashedAt: null, order: 5000 } }])
    expect((await row(root.id)).rootOrder).toBe(5000)
    await patchItems([{ id: root.id, changes: { parentId: 'A' } }])
    await expectConsistent()
    await patchItems([{ id: child.id, changes: { parentId: null } }])
    await deleteItemsForever([child.id])
  })

  it('bulk move, reorder, tags, favourites, Trash and Undo of each', async () => {
    const undo = async (
      field: 'place' | 'trash' | 'tags' | 'favorite',
      result: Awaited<ReturnType<typeof moveChecked>>,
      opId: string,
    ) => {
      await expectConsistent()
      await undoChecked(
        { opId, field, entries: result.entries } as Parameters<typeof undoChecked>[0],
        'undo-' + opId,
        'all',
      )
      await expectConsistent()
      const strip = (r: LibraryItem) => ({ id: r.id, parentId: r.parentId, order: r.order })
      const before = new Map(library().map((r) => [r.id, strip(r)]))
      for (const r of await db.items.toArray()) expect(strip(r)).toEqual(before.get(r.id))
    }
    await undo('place', await moveChecked('o1', ['a1', 'a2'], null), 'o1')
    await undo('place', await moveChecked('o2', ['n', 'B'], 'A'), 'o2')
    await undo('place', await moveChecked('o3', ['n'], null, { kind: 'before', id: 'A' }), 'o3')
    await undo('trash', await trashChecked('o4', ['A', 'n']), 'o4')
    await undo('favorite', await favouriteChecked('o5', ['n'], true), 'o5')
    const change = { add: new Set(['t']), remove: new Set<string>() }
    await undo('tags', await tagsChecked('o6', ['n'], change), 'o6')
  })

  it('duplicate, import, recovery and partial updates', async () => {
    const [copy] = await duplicateItems([await row('n')], { order: 3500 })
    expect((await row(copy!.id)).rootOrder).toBe(3500)
    // A copy placed in a folder must not bring its source's root position along.
    const [inside] = await duplicateItems([await row('n')], { parentId: 'A' })
    expect(await row(inside!.id)).not.toHaveProperty('rootOrder')
    const file = { name: 'x.md', text: async () => '# hi' } as unknown as File
    const [imported] = await importFiles([file], null, () => {})
    await importFiles([file], 'A', () => {})
    expect((await row(imported!)).rootOrder).toBe((await row(imported!)).order)
    const entry: Entry = {
      documentId: 'n',
      body: { snap: 's1', at: 1, content: { type: 'doc' }, base: { kind: 'none' } },
    } as unknown as Entry
    const op = await applyOperation(entry, 'save-as-new', 'body')
    expect((await row(op.outcome.newItemId!)).rootOrder).toBeGreaterThan(0)
    await expectConsistent()
    await db.items.toCollection().modify({ order: 77 })
    await expectConsistent()
    await db.items.where('id').equals('A').modify({ rootOrder: 1 })
    expect((await row('A')).rootOrder).toBe(77)
    await db.items.bulkUpdate([{ key: 'B', changes: { trashedAt: 3 } }])
  })

  it('rolls the index back with a write that fails', async () => {
    await expect(
      db.transaction('rw', db.items, async () => {
        await db.items.update('a1', { parentId: null })
        await db.items.update('A', { trashedAt: 1 })
        throw Error('stop')
      }),
    ).rejects.toThrow('stop')
    expect(await db.items.orderBy('rootOrder').primaryKeys()).toEqual(['A', 'B', 'n'])
  })
})

describe('backups', () => {
  it('leave the field out and set it again on replace and merge', async () => {
    await seedItems(library())
    await db.documents.clear()
    const text = await (await createBackup(() => {})).text()
    expect(text).not.toContain('rootOrder')
    // Files may also hold wrong values, written by hand or by another tool.
    const file = JSON.parse(text)
    for (const r of file.items) r.rootOrder = 123_456
    await restoreBackup(parseBackup(JSON.stringify(file)), 'replace', () => {})
    await expectConsistent()
    expect(await db.items.orderBy('rootOrder').primaryKeys()).toEqual(['A', 'B', 'n'])

    const { session } = await import('@/storage/db')
    session.generation = (await db.meta.get('database'))!.generation
    await db.items.bulkDelete(['A', 'a1'])
    await restoreBackup(file, 'merge', () => {})
    await expectConsistent()
    expect(await db.items.count()).toBe(5)
  })
})

describe('an older build that writes without the field', () => {
  it('cannot give a moved item an order from a stale entry', async () => {
    await seedItems(library())
    // Leaves the root but keeps a high entry, as an older build would write it.
    await older.items.put({ ...(await row('n')), parentId: 'B', rootOrder: 900_000 })
    expect(await db.items.orderBy('rootOrder').last()).toMatchObject({ id: 'n' })
    await moveChecked('op', ['a1'], null)
    expect((await row('a1')).order).toBe(3072)
    await expectConsistent()
  })

  it('is repaired when a drop lands next to an item without an entry', async () => {
    await seedItems(library())
    await older.items.put(item('late', null, 'note', { order: 2500 }))
    await moveChecked('op', ['a1'], null, { kind: 'before', id: 'late' })
    const { order } = await row('a1')
    expect(order).toBeGreaterThan(2048)
    expect(order).toBeLessThan(2500)
    await expectConsistent()
  })

  it('is repaired when the library loads, and only then written', async () => {
    await seedItems(library())
    await older.items.put(item('late', null, 'note', { order: 8000 }))
    await older.items.put({ ...(await row('A')), trashedAt: 4 })
    expect((await loadLibrary()).find((r) => r.id === 'late')?.rootOrder).toBe(8000)
    await expectConsistent()
    const put = vi.spyOn(db.items, 'bulkPut')
    await loadLibrary()
    expect(put).not.toHaveBeenCalled()
    put.mockRestore()
  })
})

describe('placement at the root', () => {
  it('keeps the index and orders right when tabs move items at the same moment', async () => {
    const notes = Array.from({ length: 12 }, (_, i) => item('m' + i, 'A'))
    await seedItems([...library(), ...notes])
    const start = barrier(12)
    await Promise.all(
      notes.map((n, i) =>
        start().then(() =>
          i % 4 === 3
            ? moveChecked('o' + i, [n.id], null, { kind: 'before', id: 'B' }, i % 2 ? db : other)
            : moveChecked('o' + i, [n.id], null, undefined, i % 2 ? db : other),
        ),
      ),
    )
    await expectConsistent()
    const keys = await db.items.orderBy('rootOrder').keys()
    expect(new Set(keys).size).toBe(15)
  })
})

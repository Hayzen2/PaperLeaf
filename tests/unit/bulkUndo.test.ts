import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { db, type PaperleafDb } from '../../src/storage/db'
import { storageNotice } from '../../src/storage/storageStatus'
import {
  favouriteChecked,
  moveChecked,
  tagsChecked,
  trashChecked,
  undoChecked,
  UndoConflict,
  type CheckedResult,
  type UndoRecord,
} from '../../src/features/library/bulkRepository'
import { storedView } from '../../src/features/library/bulk'
import type { LibraryItem, StampedField } from '../../src/features/library/types'
import { item } from './support/items'
import { secondConnection, seedItems } from './support/connections'
import { barrier } from './support/sync'

let other: PaperleafDb
beforeAll(async () => {
  other = await secondConnection()
})
afterAll(() => other.close())
afterEach(() => {
  vi.restoreAllMocks()
  storageNotice.value = null
})

const row = async (id: string) => (await db.items.get(id))!
const record = (field: StampedField, opId: string, result: CheckedResult): UndoRecord => ({
  opId,
  field,
  label: 'test',
  entries: result.entries,
})

function library(): LibraryItem[] {
  return [
    item('A', null, 'folder', { order: 1024 }),
    item('B', null, 'folder', { order: 2048 }),
    item('a1', 'A', 'note', { order: 1024, tags: ['old'] }),
    item('a2', 'A', 'note', { order: 2048, tags: ['old'] }),
    item('a3', 'A', 'note', { order: 3072, tags: ['old'] }),
  ]
}

const operations: Record<StampedField, (op: string, conn?: PaperleafDb) => Promise<CheckedResult>> =
  {
    place: (op, conn = db) => moveChecked(op, ['a1', 'a2', 'a3'], 'B', undefined, conn),
    tags: (op, conn = db) =>
      tagsChecked(op, ['a1', 'a2', 'a3'], { add: new Set(['new']), remove: new Set() }, conn),
    favorite: (op, conn = db) => favouriteChecked(op, ['a1', 'a2', 'a3'], true, conn),
    trash: (op, conn = db) => trashChecked(op, ['a1', 'a2', 'a3'], conn),
  }

/** A later change to a2 made by another tab through a stamped writer. */
const laterChange: Record<StampedField, () => Promise<unknown>> = {
  place: () => moveChecked('later', ['a2'], 'A', undefined, other),
  tags: () => tagsChecked('later', ['a2'], { add: new Set(['other']), remove: new Set() }, other),
  favorite: () => favouriteChecked('later', ['a2'], false, other),
  trash: async () => {
    await other.items.update('a2', { trashedAt: null, 'stamps.trash': 'restore' })
    await trashChecked('later', ['a2'], other)
  },
}

describe('conflict-safe undo', () => {
  for (const field of ['place', 'tags', 'favorite', 'trash'] as const) {
    it(`reverts every ${field} entry when nothing changed since`, async () => {
      await seedItems(library())
      const before = await db.items.toArray()
      const rec = record(field, 'op', await operations[field]('op'))
      const result = await undoChecked(rec, 'undo', 'all')
      expect(result.reverted.sort()).toEqual(['a1', 'a2', 'a3'])
      for (const stored of await db.items.toArray()) {
        const original = before.find((r) => r.id === stored.id)!
        if (!['a1', 'a2', 'a3'].includes(stored.id)) continue
        expect(stored.stamps?.[field]).toBe('undo')
        expect({ ...stored, stamps: undefined, updatedAt: 0 }).toEqual({
          ...original,
          stamps: undefined,
          updatedAt: 0,
        })
      }
      // Running the same Undo again finds the stamps replaced and reverts nothing.
      await expect(undoChecked(rec, 'undo2', 'all')).rejects.toBeInstanceOf(UndoConflict)
    })

    it(`refuses first and then undoes only unchanged ${field} entries`, async () => {
      await seedItems(library())
      const rec = record(field, 'op', await operations[field]('op'))
      await laterChange[field]()
      const changed = await row('a2')
      const error = await undoChecked(rec, 'undo', 'all').catch((e: unknown) => e)
      expect(error).toBeInstanceOf(UndoConflict)
      expect((error as UndoConflict).conflicts).toEqual(['a2'])
      expect((error as UndoConflict).safe).toBe(2)
      expect(await row('a1')).toMatchObject({ stamps: { [field]: 'op' } })
      const result = await undoChecked(rec, 'undo', 'others')
      expect(result.reverted.sort()).toEqual(['a1', 'a3'])
      expect(await row('a2')).toEqual(changed)
    })
  }

  it('treats a favourite changed and changed back as a conflict', async () => {
    await seedItems(library())
    const rec = record('favorite', 'op', await operations.favorite('op'))
    await favouriteChecked('x', ['a1'], false, other)
    await favouriteChecked('y', ['a1'], true, other)
    await expect(undoChecked(rec, 'undo', 'all')).rejects.toMatchObject({ conflicts: ['a1'] })
    // An older build writing a different value without a stamp is caught by the value check.
    await seedItems(library())
    const rec2 = record('favorite', 'op2', await operations.favorite('op2'))
    await other.items.update('a3', { favorite: false })
    await expect(undoChecked(rec2, 'undo', 'all')).rejects.toMatchObject({ conflicts: ['a3'] })
  })

  it('is not blocked by renames, excerpt updates or opening', async () => {
    await seedItems(library())
    const rec = record('place', 'op', await operations.place('op'))
    await other.items.update('a1', { title: 'Renamed', updatedAt: 9 })
    await other.items.update('a2', { excerpt: 'typed', words: 3 })
    await other.items.update('a3', { lastOpenedAt: 99 })
    expect((await undoChecked(rec, 'undo', 'all')).reverted).toHaveLength(3)
  })

  it('conflicts only for items whose original parent became unsafe', async () => {
    for (const change of [
      () => other.items.update('A', { trashedAt: 5 }),
      () => other.items.delete('A'),
      () => other.items.update('A', { parentId: 'a1' }),
    ]) {
      await seedItems([...library(), item('C', null, 'folder'), item('c1', 'C', 'folder')])
      const rec = record('place', 'op', await moveChecked('op', ['a1', 'c1'], 'B'))
      await change()
      const error = (await undoChecked(rec, 'undo', 'all').catch((e: unknown) => e)) as UndoConflict
      expect(error.conflicts).toEqual(['a1'])
      expect((await undoChecked(rec, 'undo', 'others')).reverted).toEqual(['c1'])
      expect((await row('c1')).parentId).toBe('C')
    }
  })

  it('refuses reversions that would only form a cycle together', async () => {
    await seedItems([
      item('D', null, 'folder'),
      item('A', 'D', 'folder'),
      item('B', 'D', 'folder'),
      item('X', 'A', 'folder'),
      item('Y', 'B', 'folder'),
    ])
    const rec = record('place', 'op', await moveChecked('op', ['X', 'Y'], 'D'))
    // Another tab nests A inside Y and B inside X: each reversion alone is valid.
    await other.items.update('A', { parentId: 'Y' })
    await other.items.update('B', { parentId: 'X' })
    await expect(undoChecked(rec, 'undo', 'all')).rejects.toMatchObject({
      conflicts: ['X', 'Y'],
      safe: 0,
    })
    expect((await undoChecked(rec, 'undo', 'others')).reverted).toEqual([])
    const view = storedView(new Map((await db.items.toArray()).map((r) => [r.id, r])))
    for (const id of ['X', 'Y', 'A', 'B']) expect(view.status(id)).toBe('visible')
  })

  it('re-checks the hierarchy when it changes between the two attempts', async () => {
    await seedItems([
      item('D', null, 'folder'),
      item('P', 'D', 'folder'),
      item('Q', 'D', 'folder'),
      item('T', 'D', 'folder'),
      item('x', 'P', 'folder'),
      item('y', 'Q', 'folder'),
      item('z', 'D', 'note', { order: 1 }),
    ])
    const rec = record('place', 'op', await moveChecked('op', ['x', 'y', 'z'], 'T'))
    // z changes, so the first attempt refuses.
    await moveChecked('later', ['z'], 'D', { kind: 'end' }, other)
    const first = (await undoChecked(rec, 'undo', 'all').catch((e: unknown) => e)) as UndoConflict
    expect(first.conflicts).toEqual(['z'])
    // Between the attempts another tab moves Q (y's original parent) inside y.
    await other.items.update('Q', { parentId: 'y' })
    const second = await undoChecked(rec, 'undo', 'others')
    expect(second.reverted).toEqual(['x'])
    expect(second.conflicts.sort()).toEqual(['y', 'z'])
    expect((await row('x')).parentId).toBe('P')
    expect((await row('y')).parentId).toBe('T')
    expect((await row('Q')).parentId).toBe('y')
  })

  it('restores trashed items in place and reports items hidden by a later Trash', async () => {
    await seedItems([...library(), item('a4', null, 'note', { parentId: 'gone' })])
    const rec = record('trash', 'op', await trashChecked('op', ['a1', 'a4']))
    await trashChecked('later', ['A'], other)
    const result = await undoChecked(rec, 'undo', 'all')
    expect(result.reverted.sort()).toEqual(['a1', 'a4'])
    expect(result.stillHidden).toEqual(['a1'])
    expect(await row('a1')).toMatchObject({ parentId: 'A', trashedAt: null })
    expect(await row('a4')).toMatchObject({ parentId: 'gone', trashedAt: null })
  })

  it('reverts once when two undo calls race on two connections', async () => {
    await seedItems(library())
    const rec = record('tags', 'op', await operations.tags('op'))
    const start = barrier(2)
    const results = await Promise.allSettled([
      start().then(() => undoChecked(rec, 'u1', 'all', db)),
      start().then(() => undoChecked(rec, 'u2', 'all', other)),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const stamps = (await db.items.bulkGet(['a1', 'a2', 'a3'])).map((r) => r!.stamps?.tags)
    expect(new Set(stamps).size).toBe(1)
  })

  it('rolls back when a write fails', async () => {
    await seedItems(library())
    const rec = record('favorite', 'op', await operations.favorite('op'))
    const snapshot = await db.items.toArray()
    vi.spyOn(db.items, 'bulkPut').mockRejectedValueOnce(new Error('aborted'))
    await expect(undoChecked(rec, 'undo', 'all')).rejects.toThrow('aborted')
    expect(await db.items.toArray()).toEqual(snapshot)
  })
})

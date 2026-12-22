import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { expect, it, vi } from 'vitest'
import { COORDINATION_VERSION, db, type PaperleafDb } from '../../src/storage/db'
import { maintainRootOrder, repairRootOrder } from '../../src/storage/rootOrder'
import { storageNotice } from '../../src/storage/storageStatus'
import type { LibraryItem } from '../../src/features/library/types'
import { item } from './support/items'

const STORES = {
  items: 'id, parentId, kind, updatedAt, lastOpenedAt, trashedAt',
  documents: 'id, updatedAt',
  versions: '++id, documentId, createdAt',
  models: 'id',
  meta: 'key',
  operations: 'id',
}
const rows: LibraryItem[] = [
  item('folder', null, 'folder', { order: 2048, tags: ['x'], stamps: { place: 'op1' } }),
  item('note', null, 'note', { order: 1024, favorite: true, excerpt: 'text' }),
  item('zero', null, 'note', { order: 0 }),
  item('trashed', null, 'note', { order: 4096, trashedAt: 5 }),
  item('child', 'folder', 'note', { order: 9999 }),
  item('orphan', 'missing', 'note', { order: 7000 }),
]
const others = {
  documents: { id: 'note', title: 'note', content: { type: 'doc' }, updatedAt: 3 },
  versions: { id: 1, documentId: 'note', createdAt: 2 },
  models: { id: 'm' },
  meta: { key: 'database', generation: 'kept', coordinationVersion: 1 },
  operations: { id: 'o', by: 'tab' },
}
const byId = (list: { id: string }[]) => [...list].sort((a, b) => a.id.localeCompare(b.id))

function version4() {
  const old = new Dexie('paperleaf')
  old.version(4).stores(STORES)
  return old
}

it('adds the root index to a version 4 library, or leaves it untouched when it fails', async () => {
  const old = version4()
  await old.open()
  await old.table('items').bulkAdd(rows)
  for (const [name, value] of Object.entries(others)) await old.table(name).add(value)
  old.close()

  // Fails after every row was rewritten: nothing of the upgrade may remain.
  const failing = new Dexie('paperleaf') as PaperleafDb
  maintainRootOrder(failing)
  failing.version(4).stores(STORES)
  failing
    .version(5)
    .stores({ items: STORES.items + ', rootOrder' })
    .upgrade(async (tx) => {
      expect(await repairRootOrder(tx.table('items') as PaperleafDb['items'])).toBe(3)
      throw Error('abort')
    })
  await expect(failing.open()).rejects.toThrow()
  failing.close()
  await old.open()
  expect(old.backendDB().version).toBe(40)
  expect([...old.backendDB().transaction('items').objectStore('items').indexNames]).not.toContain(
    'rootOrder',
  )
  expect(byId(await old.table('items').toArray())).toEqual(byId(rows))
  old.close()

  // The retry completes and changes nothing but the new field.
  await db.open()
  expect(db.backendDB().version).toBe(50)
  const indexed = { folder: 2048, note: 1024, zero: 0 } as Record<string, number>
  expect(byId(await db.items.toArray())).toEqual(
    byId(rows.map((r) => (r.id in indexed ? { ...r, rootOrder: indexed[r.id] } : r))),
  )
  expect(await db.items.orderBy('rootOrder').primaryKeys()).toEqual(['zero', 'note', 'folder'])
  for (const name of ['documents', 'versions', 'models', 'operations'] as const)
    expect(await db.table(name).toArray()).toEqual([others[name]])
  // Same library, but builds that do not know the index may no longer write.
  expect(await db.meta.get('database')).toEqual({
    ...others.meta,
    coordinationVersion: COORDINATION_VERSION,
  })
  expect(COORDINATION_VERSION).toBeGreaterThan(1)

  expect(await db.items.where('[parentId+order]').equals(['folder', 9999]).primaryKeys()).toEqual([
    'child',
  ])

  // Running it again, and opening again, change nothing.
  const upgraded = await db.items.toArray()
  expect(await repairRootOrder(db.items)).toBe(0)
  db.close()
  await db.open()
  expect(await db.items.toArray()).toEqual(upgraded)
  db.close()

  // Dexie still lets a version 4 build open the upgraded database.
  const reopened = version4()
  await reopened.open()
  expect(reopened.backendDB().version).toBe(50)
  expect(await reopened.table('items').count()).toBe(rows.length)
  reopened.close()
})

it('adds the container index to a version 5 database that was made without it', async () => {
  const early = new Dexie('paperleaf')
  early.version(5).stores({ ...STORES, items: STORES.items + ', rootOrder' })
  await db.delete()
  await early.open()
  await early.table('items').add({ ...rows[4]! })
  await early.table('meta').add(others.meta)
  early.close()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  storageNotice.value = null
  await db.open()
  expect(await db.items.where('[parentId+order]').equals(['folder', 9999]).count()).toBe(1)
  // It is still this version, so nothing says that a newer Paperleaf was here.
  expect(storageNotice.value).toBeNull()
  db.close()
})

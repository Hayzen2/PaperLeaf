import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { it, expect } from 'vitest'
import { COORDINATION_VERSION, db, initializeMeta, session } from '../../src/storage/db'
import { guardedWrite } from '../../src/storage/guardedWrite'
import { LibraryReplaced, NewerBuildActive } from '../../src/features/documents/revision'
it('disconnects v3, rolls back failure and retries without rewriting existing data', async () => {
  const old = new Dexie('paperleaf')
  old.version(3).stores({
    items: 'id, parentId, kind, updatedAt, lastOpenedAt, trashedAt',
    documents: 'id, updatedAt',
    versions: '++id,documentId,createdAt',
    models: 'id',
  })
  await old.open()
  const rows = old.tables.map((table, j) => ({
    name: table.name,
    value: { id: j + 1, title: table.name },
  }))
  for (const row of rows) await old.table(row.name).add(row.value)
  let changed = false
  old.on('versionchange', () => {
    changed = true
    old.close()
  })
  const fail = new Dexie('paperleaf')
  fail
    .version(3)
    .stores(Object.fromEntries(old.tables.map((table) => [table.name, table.schema.primKey.src])))
  fail
    .version(4)
    .stores({ meta: 'key', operations: 'id' })
    .upgrade(async (tx) => {
      await initializeMeta(tx)
      throw Error('abort')
    })
  await expect(fail.open()).rejects.toThrow()
  expect(changed).toBe(true)
  await old.open()
  expect(old.backendDB().version).toBe(30)
  old.close()
  await db.open()
  for (const row of rows) expect(await db.table(row.name).toArray()).toEqual([row.value])
  expect(await db.operations.count()).toBe(0)
  const meta = await db.meta.get('database')
  expect(meta?.generation).toBeTruthy()
  expect(await db.transaction('rw', db.meta, initializeMeta)).toEqual(meta)
  expect(await db.transaction('rw', db.meta, initializeMeta)).toEqual(meta)
})
it('refuses stale, incompatible and missing metadata', async () => {
  const write = async () => {
    const { storageNotice } = await import('../../src/storage/storageStatus')
    storageNotice.value = null
    return guardedWrite([db.items], () => db.items.clear())
  }
  await db.meta.update('database', { generation: 'other' })
  await expect(write()).rejects.toBeInstanceOf(LibraryReplaced)
  await db.meta.update('database', { ...session, coordinationVersion: COORDINATION_VERSION + 1 })
  await expect(write()).rejects.toBeInstanceOf(NewerBuildActive)
  await db.meta.clear()
  await expect(write()).rejects.toBeInstanceOf(LibraryReplaced)
  expect(await db.items.count()).toBe(1)
  db.close()
})

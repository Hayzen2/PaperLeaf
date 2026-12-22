import { createId } from '../lib/id'
import type { OperationRecord } from '../features/documents/operations'
import Dexie, { type Transaction, type EntityTable } from 'dexie'
import type { DocumentRecord, DocumentVersion } from '../features/documents/types'
import type { LegacyLibraryItem, LibraryItem } from '../features/library/types'
import { upgradeLegacyItems } from '../features/library/migrate'
import type { InstalledModelRecord } from '../features/recognition/types'
import { maintainRootOrder, repairRootOrder } from './rootOrder'
import { storageNotice } from './storageStatus'

export type PaperleafDb = Dexie & {
  documents: EntityTable<DocumentRecord, 'id'>
  items: EntityTable<LibraryItem, 'id'>
  versions: EntityTable<DocumentVersion, 'id'>
  meta: EntityTable<MetaRecord, 'key'>
  operations: EntityTable<OperationRecord, 'id'>
  models: EntityTable<InstalledModelRecord, 'id'>
}

export const db = new Dexie('paperleaf') as PaperleafDb
maintainRootOrder(db)

/** The newest schema version this build declares. Raise it with each `db.version(n)`. */
export const SCHEMA_VERSION = 5

// Version 1 (starter): a single persisted note. Never edit a released version.
db.version(1).stores({ documents: 'id, updatedAt' })

// Version 2: library tree metadata, version history and installed model records.
// Existing documents become notes at the library root so no user text is lost.
db.version(2)
  .stores({
    documents: 'id, updatedAt',
    items: 'id, parentId, kind, updatedAt, lastOpenedAt, trashedAt',
    versions: '++id, documentId, createdAt',
    models: 'id',
  })
  .upgrade(async (tx) => {
    const documents = await tx.table<DocumentRecord, string>('documents').toArray()
    let order = 1024
    for (const doc of documents) {
      const item: LibraryItem = {
        id: doc.id,
        kind: 'note',
        parentId: null,
        title: doc.title || 'Untitled note',
        order,
        favorite: false,
        tags: [],
        createdAt: doc.updatedAt,
        updatedAt: doc.updatedAt,
        lastOpenedAt: doc.updatedAt,
        trashedAt: null,
      }
      order += 1024
      await tx.table<LibraryItem, string>('items').put(item)
    }
  })

// Version 3: books and notebooks are unified. Each legacy `book` becomes a
// notebook with the manuscript structure (same id, children, documents,
// versions, tags, favourites and Trash state). Stores and indexes are
// unchanged. The upgrade runs inside Dexie's version-change transaction: if
// anything throws, the whole upgrade rolls back and the database stays at
// version 2, so it can simply be retried. Running it on already-upgraded
// items changes nothing.
db.version(3)
  .stores({
    documents: 'id, updatedAt',
    items: 'id, parentId, kind, updatedAt, lastOpenedAt, trashedAt',
    versions: '++id, documentId, createdAt',
    models: 'id',
  })
  .upgrade(async (tx) => {
    const table = tx.table<LegacyLibraryItem, string>('items')
    const { changed } = upgradeLegacyItems(await table.toArray())
    if (changed.length) await table.bulkPut(changed as LegacyLibraryItem[])
  })

/**
 * Builds refuse to write to a database with a higher number than their own.
 * Raised to 2 with the `rootOrder` index: Dexie lets an older build open a
 * newer database, and that build would write items without the field.
 */
export const COORDINATION_VERSION = 2
export interface MetaRecord {
  key: 'database'
  generation: string
  coordinationVersion: number
}
export function newDatabaseMeta(): MetaRecord {
  return {
    key: 'database',
    generation: createId('library'),
    coordinationVersion: COORDINATION_VERSION,
  }
}
export async function initializeMeta(tx: Transaction) {
  const table = tx.table<MetaRecord, string>('meta')
  const current = await table.get('database')
  if (current) return current
  const meta = newDatabaseMeta()
  await table.add(meta)
  return meta
}
db.version(4)
  .stores({ meta: 'key', operations: 'id' })
  .upgrade(async (tx) => {
    await initializeMeta(tx)
  })

// Version 5: indexes for finding a position in a long list without reading
// all of it: `[parentId+order]` inside a container and `rootOrder` at the
// library root (see `rootOrder.ts`). Only the `rootOrder` field is added;
// everything else in each row stays as it was. Like version 3, it either
// completes or leaves the old version in place, and running it on upgraded
// items changes nothing.
db.version(5)
  .stores({
    items: 'id, parentId, kind, updatedAt, lastOpenedAt, trashedAt, rootOrder, [parentId+order]',
  })
  .upgrade(async (tx) => {
    await repairRootOrder(tx.table('items') as PaperleafDb['items'])
    const meta = await initializeMeta(tx)
    if (meta.coordinationVersion < COORDINATION_VERSION)
      await tx.table('meta').update('database', { coordinationVersion: COORDINATION_VERSION })
  })
db.on('populate', async (tx) => {
  await initializeMeta(tx)
})
export const session = { generation: '' }
// Another tab upgraded or deleted the database. Dexie closes this connection
// (its default handler) so the other tab can proceed; this tab's code may now
// be older than the data, so ask the user to reload.
db.on('versionchange', (event) => {
  if (event.newVersion === null || event.newVersion > SCHEMA_VERSION * 10) {
    storageNotice.value = 'changed-elsewhere'
  }
})

// This tab's upgrade waits for another tab to let go of the database.
db.on('blocked', () => {
  storageNotice.value = 'upgrade-blocked'
})

// Dexie opens a database written by a newer build too (without upgrading it).
db.on(
  'ready',
  async () => {
    const meta = await db.transaction('rw', db.meta, initializeMeta)
    if (!session.generation) session.generation = meta.generation
    if (meta.coordinationVersion > COORDINATION_VERSION) {
      storageNotice.value = 'reload-needed'
      return
    }
    const installed = db.backendDB()?.version ?? 0
    // Dexie numbers versions in tens and may add one when it adds a missing index.
    if (installed >= (SCHEMA_VERSION + 1) * 10) storageNotice.value = 'newer-version'
    else if (storageNotice.value === 'upgrade-blocked') storageNotice.value = null
  },
  true,
)

/** Best-effort storage estimate; unavailable in some browsers. */
export async function estimateStorage(): Promise<{
  usage: number
  quota: number
  persisted: boolean
} | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null
  try {
    const [estimate, persisted] = await Promise.all([
      navigator.storage.estimate(),
      navigator.storage.persisted?.() ?? Promise.resolve(false),
    ])
    return { usage: estimate.usage ?? 0, quota: estimate.quota ?? 0, persisted }
  } catch {
    return null
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}

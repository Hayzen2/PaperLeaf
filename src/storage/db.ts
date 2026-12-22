import Dexie from 'dexie'
import type { EntityTable, Transaction } from 'dexie'
import { createId } from '@/lib/id'
import type { OperationRecord } from '@/features/documents/recovery/recoveryOperations'
import type { DocumentRecord, DocumentVersion } from '@/features/documents/types'
import type { LegacyLibraryItem, LibraryItem } from '@/features/library/types'
import { upgradeLegacyItems } from '@/features/library/persistence/legacyItems'
import type { InstalledModelRecord } from '@/features/recognition/types'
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

// Version 3: books become notebooks. If the upgrade fails, it rolls back completely and
// can be tried again.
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
 * An app version refuses to write to a database with a higher number than its own. Raise
 * it when older versions would write incomplete rows.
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

// Version 5: indexes that find a position in a long list without reading all of it. If the
// upgrade fails, it rolls back completely and can be tried again.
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

// Another tab upgraded or deleted the database. This tab's code may now be older than the
// data, so ask the user to reload.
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

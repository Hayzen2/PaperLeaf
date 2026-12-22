import Dexie from 'dexie'
import { db, type PaperleafDb } from '../../../src/storage/db'
import type { LibraryItem } from '../../../src/features/library/types'

/**
 * A second connection to the same database, standing for another tab. It
 * declares the same schema as this build so both connections share stores.
 */
export async function secondConnection(): Promise<PaperleafDb> {
  await db.open()
  const other = new Dexie('paperleaf') as PaperleafDb
  other
    .version(4)
    .stores(
      Object.fromEntries(
        db.tables.map((table) => [
          table.name,
          [table.schema.primKey, ...table.schema.indexes].map((key) => key.src).join(','),
        ]),
      ),
    )
  await other.open()
  return other
}

/** Replaces every library row with the given rows. */
export async function seedItems(rows: LibraryItem[]) {
  await db.open()
  await db.items.clear()
  await db.items.bulkPut(rows)
}

import Dexie from 'dexie'
import { db, SCHEMA_VERSION, type PaperleafDb } from '../../../src/storage/db'
import { maintainRootOrder } from '../../../src/storage/rootOrder'
import type { LibraryItem } from '../../../src/features/library/types'

/**
 * A second connection to the same database, standing for another tab. It
 * declares the same schema as this build so both connections share stores.
 * `olderBuild` writes rows as given, like a build from before `rootOrder`.
 */
export async function secondConnection(olderBuild = false): Promise<PaperleafDb> {
  await db.open()
  const other = new Dexie('paperleaf') as PaperleafDb
  if (!olderBuild) maintainRootOrder(other)
  other
    .version(SCHEMA_VERSION)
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

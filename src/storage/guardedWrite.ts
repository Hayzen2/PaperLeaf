import type { Table } from 'dexie'
import { COORDINATION_VERSION, db, type PaperleafDb, session } from './db'
import { LibraryReplaced, NewerBuildActive } from '@/features/documents/revision'
import { storageNotice } from './storageStatus'

export async function checkGeneration(expected = session, database = db) {
  const meta = await database.meta.get('database')
  if (!meta || meta.generation !== expected.generation) throw new LibraryReplaced()
  if (meta.coordinationVersion > COORDINATION_VERSION) throw new NewerBuildActive()
}

/**
 * Runs a write only if the library was not replaced since this tab loaded it. The
 * check is part of the same transaction, so nothing can change in between.
 */
export async function guardedWrite<T>(
  tables: Table[],
  work: () => Promise<T>,
  expected = session,
  database: PaperleafDb = db,
): Promise<T> {
  try {
    if (
      database === db &&
      (storageNotice.value === 'changed-elsewhere' || storageNotice.value === 'reload-needed')
    )
      throw new LibraryReplaced()
    if (!database.isOpen()) await database.open()
    const generation = expected.generation
    return await database.transaction('rw', [database.meta, ...tables], async () => {
      await checkGeneration({ generation }, database)
      return work()
    })
  } catch (error) {
    if (
      error instanceof LibraryReplaced &&
      database === db &&
      storageNotice.value !== 'changed-elsewhere'
    )
      storageNotice.value = 'reload-needed'
    throw error
  }
}

import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { expect, it } from 'vitest'
import { db, session, type PaperleafDb } from '../../src/storage/db'
import { saveBodyChecked } from '../../src/features/documents/documentRepository'
import { describe, isVerified } from '../../src/features/documents/revision'
import { barrier } from './support/sync'
it('upgrades legacy bodies and serializes two connections without reverting titles or recreating deletions', async () => {
  const old = { id: 'd', title: 'original', updatedAt: 1, content: { type: 'doc' } }
  await db.documents.add(old)
  expect(session.generation).toBeTruthy()
  const rev = await saveBodyChecked(old, describe(old))
  const current = { ...old, rev }
  expect(isVerified(current)).toBe(true)
  const second = new Dexie('paperleaf') as PaperleafDb
  second
    .version(4)
    .stores(
      Object.fromEntries(
        db.tables.map((table) => [
          table.name,
          [table.schema.primKey, ...table.schema.indexes].map((key) => key.src).join(','),
        ]),
      ),
    )
  await second.open()
  const start = barrier(2)
  const results = await Promise.allSettled(
    [db, second].map(async (connection, j) => {
      await start()
      const body = { ...old, title: 'stale', content: { text: String(j) }, updatedAt: 2 }
      return saveBodyChecked(body, describe(current), session, connection)
    }),
  )
  expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
  expect(results.find((x) => x.status === 'rejected')?.reason).toMatchObject({ reason: 'changed' })
  const saved = (await db.documents.get('d'))!
  expect(saved.title).toBe(old.title)
  expect(saved.rev?.n).toBe(2)
  await second.documents.put({ ...saved, updatedAt: 3, content: { text: 'legacy' } })
  await expect(saveBodyChecked(old, describe(saved))).rejects.toMatchObject({
    reason: 'changed',
    stored: { updatedAt: 3 },
  })
  await second.documents.clear()
  await expect(saveBodyChecked(old, describe(saved))).rejects.toMatchObject({ reason: 'deleted' })
  expect(await db.documents.count()).toBe(0)
  second.close()
})

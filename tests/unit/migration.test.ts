import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'

describe('IndexedDB migration v1 → v2', () => {
  it('keeps v1 documents and lists them as root notes', async () => {
    const legacy = new Dexie('paperleaf')
    legacy.version(1).stores({ documents: 'id, updatedAt' })
    await legacy.open()
    await legacy
      .table('documents')
      .put({ id: 'old', title: 'Kept', content: { type: 'doc' }, updatedAt: 5 })
    legacy.close()

    const { db } = await import('../../src/storage/db')
    await db.open()
    expect((await db.documents.get('old'))?.title).toBe('Kept')
    const item = await db.items.get('old')
    expect(item).toMatchObject({ kind: 'note', parentId: null, title: 'Kept' })
    db.close()
  })
})

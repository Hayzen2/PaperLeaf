import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { db } from '../../src/storage/db'
import {
  loadStarterDocument,
  saveBodyChecked,
} from '../../src/features/documents/documentRepository'

afterEach(async () => {
  await db.documents.clear()
})

describe('local document repository', () => {
  it('creates a starter note only when missing', async () => {
    const first = await loadStarterDocument()
    const second = await loadStarterDocument()
    expect(second).toEqual(first)
    expect(await db.documents.count()).toBe(1)
  })

  it('restores locally saved changes', async () => {
    const record = await loadStarterDocument()
    await saveBodyChecked(
      { ...record, content: { type: 'doc', content: [] } },
      { kind: 'verified', ...record.rev! },
    )
    expect((await loadStarterDocument()).content.content).toEqual([])
  })
})

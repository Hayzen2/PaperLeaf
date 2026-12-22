import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { LegacyLibraryItem, LibraryItem } from '../../src/features/library/types'

function rawOpen(version: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('paperleaf', version)
    request.onsuccess = () => {
      request.result.close()
      resolve()
    }
    request.onerror = () => reject(request.error)
  })
}

describe('storage safety', () => {
  it('upgrades legacy items written after the v3 upgrade (by an older tab) on load', async () => {
    const { db } = await import('../../src/storage/db')
    const { loadLibrary } = await import('../../src/features/library/libraryRepository')
    await db.open()
    const book = {
      id: 'late_book',
      kind: 'book',
      bookMode: 'handwritten',
      parentId: null,
      title: 'Written by an old tab',
      order: 1024,
      favorite: true,
      tags: ['draft'],
      createdAt: 1,
      updatedAt: 2,
      lastOpenedAt: null,
      trashedAt: null,
    } as LegacyLibraryItem
    await db.items.put(book as unknown as LibraryItem)

    const items = await loadLibrary()
    const loaded = items.find((item) => item.id === 'late_book')!
    expect(loaded).toMatchObject({
      kind: 'notebook',
      structure: 'manuscript',
      writing: 'handwritten',
      favorite: true,
      tags: ['draft'],
      updatedAt: 2,
    })
    const stored = (await db.items.get('late_book')) as unknown as LegacyLibraryItem
    expect(stored.kind).toBe('notebook')
    expect('bookMode' in stored).toBe(false)
  })

  it('asks for a reload when another tab upgrades the database, then flags the newer data', async () => {
    const { db } = await import('../../src/storage/db')
    const { storageNotice } = await import('../../src/storage/storageStatus')
    await db.open()
    expect(storageNotice.value).toBeNull()

    // A newer build in another tab: Dexie closes this connection so it can proceed.
    await rawOpen(50)
    expect(storageNotice.value).toBe('changed-elsewhere')

    // This build still opens the newer database, but says it is newer.
    storageNotice.value = null
    await db.open()
    expect(storageNotice.value).toBe('newer-version')
    expect(await db.items.count()).toBeGreaterThan(0)
    db.close()
  })
})

describe('exporting a selection', () => {
  it('names the file after the first item and the count of the rest', async () => {
    const { selectionTitle } = await import('../../src/features/export/exportService')
    expect(selectionTitle(['Chapter 1'])).toBe('Chapter 1')
    expect(selectionTitle(['Chapter 1', 'Chapter 2', 'Notes'])).toBe('Chapter 1 and 2 more')
    expect(selectionTitle([])).toBe('Untitled')
  })
})

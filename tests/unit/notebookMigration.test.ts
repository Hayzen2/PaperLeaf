import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'
import { upgradeLegacyItems } from '../../src/features/library/migrate'
import type { LegacyLibraryItem } from '../../src/features/library/types'

/** Item shapes as version 2 of the database stored them, books included. */
function legacy(partial: Partial<LegacyLibraryItem> & Pick<LegacyLibraryItem, 'id' | 'kind'>) {
  return {
    parentId: null,
    title: partial.id,
    order: 1024,
    favorite: false,
    tags: [],
    createdAt: 100,
    updatedAt: 200,
    lastOpenedAt: null,
    trashedAt: null,
    ...partial,
  } as LegacyLibraryItem
}

/** A representative v2 library: one book of each mode, a notebook and Trash. */
const fixture: LegacyLibraryItem[] = [
  legacy({
    id: 'book_typed',
    kind: 'book',
    title: 'Novel',
    favorite: true,
    tags: ['fiction'],
    order: 1024,
  }),
  legacy({ id: 'ch_t1', kind: 'chapter', parentId: 'book_typed', order: 1024 }),
  legacy({ id: 'sec_t1', kind: 'section', parentId: 'ch_t1' }),
  legacy({ id: 'ch_t2', kind: 'chapter', parentId: 'book_typed', order: 2048, trashedAt: 999 }),
  legacy({
    id: 'book_hand',
    kind: 'book',
    bookMode: 'handwritten',
    order: 2048,
    pageDefaults: { template: 'grid', size: 'A5' },
  }),
  legacy({ id: 'fold_h', kind: 'folder', parentId: 'book_hand' }),
  legacy({ id: 'ch_h1', kind: 'chapter', parentId: 'fold_h' }),
  legacy({
    id: 'pg_h1',
    kind: 'page',
    parentId: 'ch_h1',
    surface: 'ink',
    page: { orientation: 'landscape' },
  }),
  legacy({ id: 'book_mixed', kind: 'book', bookMode: 'mixed', order: 3072 }),
  legacy({ id: 'ch_m1', kind: 'chapter', parentId: 'book_mixed' }),
  legacy({ id: 'pg_m1', kind: 'page', parentId: 'ch_m1', surface: 'ink' }),
  legacy({ id: 'nb', kind: 'notebook', order: 4096 }),
  legacy({ id: 'note1', kind: 'note', parentId: 'nb', tags: ['study'] }),
]

describe('legacy book migration (pure)', () => {
  const { items, changed } = upgradeLegacyItems(fixture)
  const byId = new Map(items.map((item) => [item.id, item]))

  it('turns every book into a manuscript notebook with the same id and metadata', () => {
    expect(items.some((item) => (item.kind as string) === 'book')).toBe(false)
    expect(byId.get('book_typed')).toMatchObject({
      kind: 'notebook',
      structure: 'manuscript',
      writing: 'typed',
      title: 'Novel',
      favorite: true,
      tags: ['fiction'],
      order: 1024,
      createdAt: 100,
      updatedAt: 200,
    })
    expect(byId.get('book_hand')).toMatchObject({
      structure: 'manuscript',
      writing: 'handwritten',
      pageDefaults: { template: 'grid', size: 'A5' },
    })
    expect(byId.get('book_mixed')?.writing).toBe('mixed')
    expect(items.every((item) => !('bookMode' in item))).toBe(true)
  })

  it('keeps chapters, pages, overrides, order and Trash state', () => {
    expect(items).toHaveLength(fixture.length)
    expect(byId.get('ch_t2')).toMatchObject({ parentId: 'book_typed', trashedAt: 999, order: 2048 })
    expect(byId.get('pg_h1')).toMatchObject({
      parentId: 'ch_h1',
      surface: 'ink',
      page: { orientation: 'landscape' },
    })
    expect(byId.get('note1')).toEqual(fixture.find((item) => item.id === 'note1'))
  })

  it('makes chapters of handwritten books handwritten, even inside folders', () => {
    expect(byId.get('ch_h1')?.writing).toBe('handwritten')
    expect(byId.get('ch_m1')?.writing).toBeUndefined()
    expect(byId.get('ch_t1')?.writing).toBeUndefined()
  })

  it('changes only what needs changing and is idempotent', () => {
    expect(changed.map((item) => item.id).sort()).toEqual(
      ['book_hand', 'book_mixed', 'book_typed', 'ch_h1'].sort(),
    )
    const again = upgradeLegacyItems(items)
    expect(again.changed).toHaveLength(0)
    expect(again.items).toEqual(items)
  })
})

describe('IndexedDB migration v2 → v3', () => {
  it('upgrades a stored library in place without touching documents or versions', async () => {
    const old = new Dexie('paperleaf')
    old.version(2).stores({
      documents: 'id, updatedAt',
      items: 'id, parentId, kind, updatedAt, lastOpenedAt, trashedAt',
      versions: '++id, documentId, createdAt',
      models: 'id',
    })
    await old.open()
    await old.table('items').bulkPut(fixture)
    await old.table('documents').bulkPut([
      { id: 'ch_t1', title: 'ch_t1', content: { type: 'doc', content: [] }, updatedAt: 200 },
      {
        id: 'pg_h1',
        title: 'pg_h1',
        content: { type: 'doc', content: [{ type: 'inkBlock', attrs: { strokes: ['s1'] } }] },
        updatedAt: 200,
      },
    ])
    await old.table('versions').add({ documentId: 'pg_h1', createdAt: 150, content: {} })
    old.close()

    const { db } = await import('../../src/storage/db')
    await db.open()
    expect(db.verno).toBe(5)
    const book = await db.items.get('book_hand')
    expect(book).toMatchObject({
      kind: 'notebook',
      structure: 'manuscript',
      writing: 'handwritten',
    })
    expect(await db.items.where('kind').equals('book').count()).toBe(0)
    expect((await db.items.get('ch_h1'))?.writing).toBe('handwritten')
    expect(await db.items.count()).toBe(fixture.length)
    const page = await db.documents.get('pg_h1')
    expect(page?.content.content?.[0]?.attrs?.strokes).toEqual(['s1'])
    expect(await db.versions.where('documentId').equals('pg_h1').count()).toBe(1)
    db.close()
  })
})

describe('older backups', () => {
  it('upgrade books to manuscripts when parsed', async () => {
    const { parseBackup } = await import('../../src/features/export/exportService')
    const backup = parseBackup(
      JSON.stringify({
        format: 'paperleaf-backup',
        version: 1,
        createdAt: 1,
        items: fixture,
        documents: [],
        versions: [],
      }),
    )
    expect(backup.items.find((item) => item.id === 'book_typed')).toMatchObject({
      kind: 'notebook',
      structure: 'manuscript',
    })
    expect(backup.items.find((item) => item.id === 'ch_h1')?.writing).toBe('handwritten')
  })
})

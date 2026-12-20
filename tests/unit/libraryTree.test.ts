import { describe, expect, it } from 'vitest'
import type { LibraryItem } from '../../src/features/library/types'
import {
  canContain,
  copyTitle,
  flattenTree,
  indexItems,
  isHidden,
  matchesQuery,
  moveError,
  normalizeQuery,
  normalizeTag,
  reorder,
} from '../../src/features/library/tree'

function item(
  id: string,
  kind: LibraryItem['kind'],
  parentId: string | null,
  order: number,
  extra: Partial<LibraryItem> = {},
): LibraryItem {
  return {
    id,
    kind,
    parentId,
    title: id,
    order,
    favorite: false,
    tags: [],
    createdAt: 0,
    updatedAt: 0,
    lastOpenedAt: null,
    trashedAt: null,
    ...extra,
  }
}

const items = [
  item('book', 'notebook', null, 1024, { structure: 'manuscript' }),
  item('ch1', 'chapter', 'book', 1024),
  item('ch2', 'chapter', 'book', 2048),
  item('sec', 'section', 'ch1', 1024),
  item('nb', 'notebook', null, 2048),
  item('note', 'note', 'nb', 1024, {
    tags: ['physics', 'lecture'],
    excerpt: 'Momentum is conserved',
  }),
]

describe('library containment', () => {
  it('follows the unified note, notebook and folder rules', () => {
    expect(canContain(null, 'notebook')).toBe(true)
    expect(canContain(null, 'note')).toBe(true)
    expect(canContain(null, 'folder')).toBe(true)
    expect(canContain(null, 'chapter')).toBe(false)
    expect(canContain(null, 'page')).toBe(false)
    // Notebooks hold loose notes and ordered chapters alike.
    expect(canContain('notebook', 'chapter')).toBe(true)
    expect(canContain('notebook', 'note')).toBe(true)
    expect(canContain('folder', 'chapter')).toBe(true)
    expect(canContain('chapter', 'section')).toBe(true)
    // Notes hold their pages, so a standalone note can have handwritten pages.
    expect(canContain('note', 'page')).toBe(true)
    expect(canContain('note', 'note')).toBe(false)
    expect(canContain('notebook', 'notebook')).toBe(false)
  })

  it('rejects moves into descendants and invalid parents', () => {
    const index = indexItems(items)
    expect(moveError(index, 'book', 'sec')).toMatch(/own children/)
    expect(moveError(index, 'book', 'book')).toMatch(/itself/)
    expect(moveError(index, 'ch1', 'nb')).toBeNull()
    expect(moveError(index, 'ch1', null)).toMatch(/cannot hold/)
    expect(moveError(index, 'nb', 'book')).toMatch(/cannot hold/)
    expect(moveError(index, 'note', null)).toBeNull()
  })

  it('reorders siblings with spaced orders', () => {
    const index = indexItems(items)
    const changes = reorder(index, 'ch2', 'book', 0)
    expect(changes.get('ch2')).toBe(1024)
    expect(changes.get('ch1')).toBe(2048)
  })
})

describe('library tree view', () => {
  it('flattens only expanded branches and hides trashed descendants', () => {
    const trashed = items.map((i) => (i.id === 'ch1' ? { ...i, trashedAt: 1 } : i))
    const index = indexItems(trashed)
    const rows = flattenTree(index, new Set(['book', 'ch1']))
    expect(rows.map((r) => r.item.id)).toEqual(['book', 'ch2', 'nb'])
    expect(isHidden(index, 'sec')).toBe(true)
  })

  it('matches title, excerpt and #tag queries', () => {
    const note = items.find((i) => i.id === 'note')!
    expect(matchesQuery(note, normalizeQuery('momentum'))).toBe(true)
    expect(matchesQuery(note, normalizeQuery('#phys'))).toBe(true)
    expect(matchesQuery(note, normalizeQuery('#history'))).toBe(false)
  })

  it('normalizes tags and builds unique copy titles', () => {
    expect(normalizeTag('  #Reading List ')).toBe('reading-list')
    expect(copyTitle('Draft', ['Draft', 'Draft (copy)'])).toBe('Draft (copy 2)')
    expect(copyTitle('Draft (copy)', [])).toBe('Draft (copy)')
  })
})

describe('sample library', () => {
  it('is labelled and carries word counts for its documents', async () => {
    const { buildSampleLibrary } = await import('../../src/features/library/sampleLibrary')
    const { items, documents } = buildSampleLibrary(1_000_000)
    expect(items.every((i) => i.sample && i.tags.includes('sample'))).toBe(true)
    for (const doc of documents) {
      const meta = items.find((i) => i.id === doc.id)!
      // Handwritten notes and pages hold strokes, not words.
      if (meta.writing === 'handwritten' || meta.surface === 'ink') continue
      expect(meta.words).toBeGreaterThan(0)
    }
  })

  it('uses the unified model: a manuscript notebook and a handwritten note', async () => {
    const { buildSampleLibrary } = await import('../../src/features/library/sampleLibrary')
    const { items } = buildSampleLibrary(1_000_000)
    expect(items.some((i) => (i.kind as string) === 'book')).toBe(false)
    const manuscript = items.find((i) => i.id === 'sample_book')!
    expect(manuscript).toMatchObject({ kind: 'notebook', structure: 'manuscript' })
    expect(items.filter((i) => i.parentId === manuscript.id && i.kind === 'chapter')).toHaveLength(
      3,
    )
    const exercises = items.find((i) => i.title === 'Exercises')!
    expect(exercises).toMatchObject({ kind: 'note', writing: 'handwritten' })
    expect(items.some((i) => i.parentId === exercises.id && i.surface === 'ink')).toBe(true)
  })
})

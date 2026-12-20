import type { LegacyLibraryItem, LibraryItem, WritingMode } from './types'

/**
 * Upgrades library items written by earlier versions. Pure and idempotent:
 * current items pass through unchanged, so it is safe to run on every
 * database upgrade and every restored backup.
 *
 * - A `book` becomes a notebook with the manuscript structure. Its book mode
 *   becomes the notebook's default writing mode; ids, order, timestamps,
 *   tags, favourites, Trash state and paper defaults are kept.
 * - A chapter of a handwritten book becomes a handwritten chapter, so it
 *   still opens as a page stack now that the choice belongs to the document.
 */
export function upgradeLegacyItems(items: readonly LegacyLibraryItem[]): {
  items: LibraryItem[]
  changed: LibraryItem[]
} {
  const books = new Map<string, WritingMode>()
  for (const item of items) {
    if (item.kind === 'book') books.set(item.id, legacyMode(item.bookMode))
  }
  const handwrittenBook = (id: string | null) => id !== null && books.get(id) === 'handwritten'
  const byId = new Map(items.map((item) => [item.id, item]))
  /** The nearest legacy book above an item (chapters may sit in folders). */
  const bookAbove = (item: LegacyLibraryItem): string | null => {
    const seen = new Set<string>()
    let parentId = item.parentId
    while (parentId && !seen.has(parentId)) {
      if (books.has(parentId)) return parentId
      seen.add(parentId)
      parentId = byId.get(parentId)?.parentId ?? null
    }
    return null
  }

  const changed: LibraryItem[] = []
  const out = items.map((item): LibraryItem => {
    if (item.kind === 'book') {
      const { bookMode, ...rest } = item
      const upgraded: LibraryItem = {
        ...rest,
        kind: 'notebook',
        structure: 'manuscript',
        writing: legacyMode(bookMode),
        manuscript: { cover: true, contents: true, pageNumbers: true },
      }
      changed.push(upgraded)
      return upgraded
    }
    if ('bookMode' in item) {
      // Stray field on a non-book item: drop it.
      const { bookMode: _drop, ...rest } = item
      void _drop
      const upgraded = rest as LibraryItem
      changed.push(upgraded)
      return upgraded
    }
    if (item.kind === 'chapter' && !item.writing && handwrittenBook(bookAbove(item))) {
      const upgraded: LibraryItem = { ...(item as LibraryItem), writing: 'handwritten' }
      changed.push(upgraded)
      return upgraded
    }
    return item as LibraryItem
  })
  return { items: out, changed }
}

function legacyMode(mode: unknown): WritingMode {
  return mode === 'handwritten' || mode === 'mixed' ? mode : 'typed'
}

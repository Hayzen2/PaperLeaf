import type { LibraryItem } from '../../../src/features/library/types'

/** A library row with sensible defaults for tests. */
export function item(
  id: string,
  parentId: string | null,
  kind: LibraryItem['kind'] = 'note',
  extra: Partial<LibraryItem> = {},
): LibraryItem {
  return {
    id,
    kind,
    parentId,
    title: id,
    order: 1024,
    favorite: false,
    tags: [],
    createdAt: 1,
    updatedAt: 1,
    lastOpenedAt: null,
    trashedAt: null,
    ...extra,
  }
}

export function rowsOf(items: LibraryItem[]): Map<string, LibraryItem> {
  return new Map(items.map((row) => [row.id, row]))
}

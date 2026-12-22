import { canContain, childKindsFor, type LibraryIndex } from '../libraryTree'
import { type ItemKind, kindLabels, type LibraryItem } from '../types'
import { storedView, topLevelStored } from './storedHierarchy'

/** Selected ids whose in-memory ancestors include no other selected id. */
export function topLevel(index: LibraryIndex, ids: readonly string[]): string[] {
  const view = storedView(index.byId)
  return topLevelStored(view, ids).tops
}

export interface DestinationPlan {
  root: boolean
  items: LibraryItem[]
}

/**
 * Places that can take all items together. Leaves out places inside the moved items and
 * places where every item already is.
 */
export function destinations(index: LibraryIndex, tops: readonly LibraryItem[]): DestinationPlan {
  if (!tops.length) return { root: false, items: [] }
  const view = storedView(index.byId)
  const topIds = new Set(tops.map((item) => item.id))
  const kinds = [...new Set(tops.map((item) => item.kind))]
  const items: LibraryItem[] = []
  for (const item of index.byId.values()) {
    if (!childKindsFor(item.kind).length) continue
    if (topIds.has(item.id)) continue
    if (!kinds.every((kind) => canContain(item.kind, kind))) continue
    if (tops.every((top) => top.parentId === item.id)) continue
    if (view.status(item.id) !== 'visible') continue
    if (view.chain(item.id).some((id) => topIds.has(id))) continue
    items.push(item)
  }
  const root =
    kinds.every((kind) => canContain(null, kind)) && !tops.every((top) => top.parentId === null)
  return { root, items }
}

const pluralLabels: Record<ItemKind, string> = {
  notebook: 'notebooks',
  folder: 'folders',
  note: 'notes',
  page: 'pages',
  chapter: 'chapters',
  section: 'sections',
}

/** Explains why no single place can hold all these kinds, or returns null when one can. */
export function kindConflict(kinds: readonly ItemKind[]): string | null {
  const unique = [...new Set(kinds)]
  const parents: (ItemKind | null)[] = [null, ...(Object.keys(kindLabels) as ItemKind[])]
  if (parents.some((parent) => unique.every((kind) => canContain(parent, kind)))) return null
  const names = unique.map((kind) => pluralLabels[kind])
  const list =
    names.length <= 2
      ? names.join(' and ')
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return `${list[0]!.toUpperCase()}${list.slice(1)} cannot be moved to the same place.`
}

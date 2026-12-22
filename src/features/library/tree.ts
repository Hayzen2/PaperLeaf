import { compareOrders, STEP, validOrder } from './order'
import type { ItemKind, LibraryItem } from './types'

/** Pure library tree operations. No storage access; unit tested. */

/**
 * What each kind may hold. Notebooks take loose notes and pages as well as
 * ordered chapters, so a manuscript is just a notebook used for chapters.
 * Notes and chapters hold their pages (full handwritten pages included).
 */
const allowedChildren: Record<ItemKind | 'root', readonly ItemKind[]> = {
  root: ['notebook', 'folder', 'note'],
  notebook: ['chapter', 'note', 'page', 'folder'],
  folder: ['folder', 'note', 'page', 'chapter'],
  chapter: ['section', 'page'],
  note: ['page'],
  section: [],
  page: [],
}

export function canContain(parent: ItemKind | null, child: ItemKind): boolean {
  return allowedChildren[parent ?? 'root'].includes(child)
}

export function childKindsFor(parent: ItemKind | null): readonly ItemKind[] {
  return allowedChildren[parent ?? 'root']
}

export interface LibraryIndex {
  byId: Map<string, LibraryItem>
  children: Map<string | null, LibraryItem[]>
}

export function indexItems(items: readonly LibraryItem[]): LibraryIndex {
  const byId = new Map<string, LibraryItem>()
  const children = new Map<string | null, LibraryItem[]>()
  for (const item of items) byId.set(item.id, item)
  for (const item of items) {
    // Orphans (parent deleted) surface at the root rather than disappearing.
    const parent = item.parentId && byId.has(item.parentId) ? item.parentId : null
    const list = children.get(parent)
    if (list) list.push(item)
    else children.set(parent, [item])
  }
  for (const list of children.values()) list.sort(compareSiblings)
  return { byId, children }
}

export function compareSiblings(a: LibraryItem, b: LibraryItem): number {
  return (
    compareOrders(a.order, b.order) ||
    a.title.localeCompare(b.title, 'en') ||
    a.id.localeCompare(b.id)
  )
}

/** True when the item or any ancestor is in the Trash. */
export function isHidden(index: LibraryIndex, id: string): boolean {
  let current = index.byId.get(id)
  const seen = new Set<string>()
  while (current && !seen.has(current.id)) {
    if (current.trashedAt) return true
    seen.add(current.id)
    current = current.parentId ? index.byId.get(current.parentId) : undefined
  }
  return false
}

export function ancestors(index: LibraryIndex, id: string): LibraryItem[] {
  const path: LibraryItem[] = []
  const seen = new Set<string>([id])
  let parentId = index.byId.get(id)?.parentId ?? null
  while (parentId && !seen.has(parentId)) {
    const parent = index.byId.get(parentId)
    if (!parent) break
    path.unshift(parent)
    seen.add(parentId)
    parentId = parent.parentId
  }
  return path
}

export function descendantIds(index: LibraryIndex, id: string): string[] {
  const out: string[] = []
  const stack = [...(index.children.get(id) ?? [])]
  while (stack.length) {
    const item = stack.pop()!
    out.push(item.id)
    stack.push(...(index.children.get(item.id) ?? []))
  }
  return out
}

export function isDescendant(index: LibraryIndex, ancestorId: string, id: string): boolean {
  return ancestors(index, id).some((item) => item.id === ancestorId)
}

/** Validates a move; returns a reason when it is not allowed. */
export function moveError(
  index: LibraryIndex,
  id: string,
  targetParentId: string | null,
): string | null {
  const item = index.byId.get(id)
  if (!item) return 'Item not found.'
  if (targetParentId === id) return 'An item cannot contain itself.'
  if (targetParentId && isDescendant(index, id, targetParentId)) {
    return 'An item cannot move inside one of its own children.'
  }
  const parent = targetParentId ? index.byId.get(targetParentId) : null
  if (targetParentId && !parent) return 'Destination not found.'
  if (!canContain(parent?.kind ?? null, item.kind)) {
    return `${parent ? `A ${parent.kind}` : 'The library root'} cannot hold a ${item.kind}.`
  }
  return null
}

/**
 * New positions for items whose stored one cannot be used, such as text or a
 * missing value in a damaged backup. They go after their siblings, in the
 * order they are already shown. Returns only the changed items.
 */
export function repairOrders(items: readonly LibraryItem[]): LibraryItem[] {
  const broken = items.filter((item) => !validOrder(item.order))
  if (!broken.length) return []
  const last = new Map<string | null, number>()
  for (const { parentId, order } of items)
    if (validOrder(order)) last.set(parentId, Math.max(order, last.get(parentId) ?? 0))
  return broken.sort(compareSiblings).map((item) => {
    // Next to the largest usable number there is nothing after it: share it.
    const next = (last.get(item.parentId) ?? 0) + STEP
    const order = validOrder(next) ? next : Number.MAX_SAFE_INTEGER
    last.set(item.parentId, order)
    return { ...item, order }
  })
}

export function nextOrder(index: LibraryIndex, parentId: string | null): number {
  let last = 0
  for (const { order } of index.children.get(parentId) ?? [])
    if (validOrder(order) && order > last) last = order
  return last + STEP
}

export interface FlatRow {
  item: LibraryItem
  depth: number
  hasChildren: boolean
  expanded: boolean
}

/** Flattens the visible tree into rows for a virtualisable list. */
export function flattenTree(
  index: LibraryIndex,
  expanded: ReadonlySet<string>,
  parentId: string | null = null,
  depth = 0,
  out: FlatRow[] = [],
): FlatRow[] {
  for (const item of index.children.get(parentId) ?? []) {
    if (item.trashedAt) continue
    const kids = (index.children.get(item.id) ?? []).filter((child) => !child.trashedAt)
    const isOpen = expanded.has(item.id)
    out.push({ item, depth, hasChildren: kids.length > 0, expanded: isOpen })
    if (isOpen && kids.length) flattenTree(index, expanded, item.id, depth + 1, out)
  }
  return out
}

export function normalizeQuery(query: string): string[] {
  return query.toLocaleLowerCase('en').split(/\s+/).filter(Boolean)
}

/** Matches all query terms against title, tags and excerpt. `#tag` restricts to tags. */
export function matchesQuery(item: LibraryItem, terms: readonly string[]): boolean {
  if (!terms.length) return true
  const title = item.title.toLocaleLowerCase('en')
  const tags = item.tags.map((tag) => tag.toLocaleLowerCase('en'))
  const excerpt = (item.excerpt ?? '').toLocaleLowerCase('en')
  return terms.every((term) =>
    term.startsWith('#')
      ? tags.some((tag) => tag === term.slice(1) || tag.startsWith(term.slice(1)))
      : title.includes(term) || excerpt.includes(term) || tags.some((tag) => tag.includes(term)),
  )
}

export function allTags(items: readonly LibraryItem[]): { tag: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const item of items) {
    if (item.trashedAt) continue
    for (const tag of item.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

export function normalizeTag(tag: string): string {
  return tag.trim().replace(/^#+/, '').replace(/\s+/g, '-').toLocaleLowerCase('en').slice(0, 40)
}

/** A sibling-unique "Copy" title, e.g. "Draft (copy 2)". */
export function copyTitle(title: string, siblingTitles: readonly string[]): string {
  const base = title.replace(/ \(copy(?: \d+)?\)$/, '')
  const taken = new Set(siblingTitles)
  let candidate = `${base} (copy)`
  for (let n = 2; taken.has(candidate); n++) candidate = `${base} (copy ${n})`
  return candidate
}

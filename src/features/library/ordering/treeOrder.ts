import type { LibraryIndex } from '../libraryTree'
import type { LibraryItem } from '../types'

/** Sorts ids in the order the tree shows them. Ids that are not in the tree go last. */
export function treeOrder(index: LibraryIndex, ids: Iterable<string>): string[] {
  const wanted = new Set(ids)
  if (wanted.size <= 1) return [...wanted]
  const ordered: string[] = []
  const stack: LibraryItem[] = [...(index.children.get(null) ?? [])].reverse()
  const visited = new Set<string>()
  while (stack.length && ordered.length < wanted.size) {
    const item = stack.pop()!
    if (visited.has(item.id)) continue
    visited.add(item.id)
    if (wanted.has(item.id)) ordered.push(item.id)
    const kids = index.children.get(item.id)
    if (kids) for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]!)
  }
  if (ordered.length < wanted.size) {
    const placed = new Set(ordered)
    for (const id of wanted) if (!placed.has(id)) ordered.push(id)
  }
  return ordered
}

/**
 * Computed once per library change, so sorting a selection does not walk the whole tree
 * again.
 */
export function treePositions(index: LibraryIndex): Map<string, number> {
  const positions = new Map<string, number>()
  const stack: LibraryItem[] = [...(index.children.get(null) ?? [])].reverse()
  while (stack.length) {
    const item = stack.pop()!
    if (positions.has(item.id)) continue
    positions.set(item.id, positions.size)
    const kids = index.children.get(item.id)
    if (kids) for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]!)
  }
  return positions
}

/** Same result as `treeOrder`, using positions from `treePositions`. */
export function orderByPositions(positions: ReadonlyMap<string, number>, ids: Iterable<string>) {
  const placed: string[] = []
  const unplaced: string[] = []
  for (const id of ids) (positions.has(id) ? placed : unplaced).push(id)
  placed.sort((a, b) => positions.get(a)! - positions.get(b)!)
  return unplaced.length ? [...placed, ...unplaced] : placed
}

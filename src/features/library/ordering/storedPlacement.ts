import type { PaperleafDb } from '@/storage/db'
import { hasStaleRootOrder, repairRootOrder } from '@/storage/rootOrder'
import type { LibraryItem } from '../types'
import { type Placement, placeOrders } from './placement'
import { validOrder } from './positions'
import { repairPositions } from './repairPositions'

/** Stored children of `parentId` between two positions, in index order. */
function childrenBetween(database: PaperleafDb, parentId: string | null, from: number, to: number) {
  // Bounds are left out, so infinite ones cover every position.
  return parentId === null
    ? database.items.where('rootOrder').between(from, to, false, false)
    : database.items
        .where('[parentId+order]')
        .between([parentId, from], [parentId, to], false, false)
}

function childrenAt(database: PaperleafDb, parentId: string | null, order: number) {
  return parentId === null
    ? database.items.where('rootOrder').equals(order)
    : database.items.where('[parentId+order]').equals([parentId, order])
}

/**
 * Reads only the siblings near a position, because a folder can hold the whole library.
 * Without an `anchor` the position is the end of the list.
 */
async function siblingsAround(
  database: PaperleafDb,
  parentId: string | null,
  anchor: number | null,
  size: number,
) {
  const visible = (row: LibraryItem) => !row.trashedAt
  const side = async (after: boolean) => {
    const range = after
      ? childrenBetween(database, parentId, anchor!, Infinity)
      : childrenBetween(database, parentId, -Infinity, anchor ?? Infinity).reverse()
    const rows = await range.filter(visible).limit(size).toArray()
    if (rows.length < size) return { rows, complete: true }
    // The index does not sort equal positions by title, so read all of them.
    const equal = await childrenAt(database, parentId, rows.at(-1)!.order).toArray()
    return { rows: [...rows, ...equal.filter(visible)], complete: false }
  }
  const [before, level, after] = await Promise.all([
    side(false),
    anchor === null ? [] : childrenAt(database, parentId, anchor).filter(visible).toArray(),
    anchor === null ? { rows: [], complete: true } : side(true),
  ])
  const rows = [...before.rows, ...level, ...after.rows]
  return {
    siblings: [...new Map(rows.map((row) => [row.id, row])).values()],
    known: { start: before.complete, end: after.complete },
  }
}

/** Works out the orders of `targets` at the destination, from stored rows only. */
export async function placeStored(
  database: PaperleafDb,
  destination: string | null,
  targets: readonly LibraryItem[],
  placement: Placement,
) {
  let anchor: LibraryItem | undefined
  const readAnchor = async () => {
    if (placement.kind !== 'before') return
    const row = await database.items.get(placement.id)
    anchor = row && row.parentId === destination && !row.trashedAt ? row : undefined
  }
  await readAnchor()
  // A position the index cannot hold; give every such item a valid one first.
  if (anchor && !validOrder(anchor.order)) {
    await repairPositions(database.items)
    await readAnchor()
  }
  // Moved items are read too but do not count, so allow for them.
  for (let size = Math.min(targets.length, 64) + 2; ; size *= 4) {
    const read = () => siblingsAround(database, destination, anchor?.order ?? null, size)
    let { siblings, known } = await read()
    // An older app version wrote one of these without updating its index entry.
    if (
      destination === null &&
      [...siblings, ...(anchor ? [anchor] : [])].some(hasStaleRootOrder)
    ) {
      await repairRootOrder(database.items)
      ;({ siblings, known } = await read())
    }
    const placed = placeOrders(siblings, targets, placement, destination, known)
    if (!placed.incomplete) return { siblings, ...placed }
  }
}

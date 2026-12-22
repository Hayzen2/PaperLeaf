import { compareSiblings } from '../libraryTree'
import type { LibraryItem } from '../types'
import { hasSpareRoom, positionsBetween, validOrder } from './positions'

/**
 * `append` leaves items that are already in the destination where they are. `end` and
 * `before` name an exact position, so they also move those items.
 */
export type Placement = { kind: 'append' } | { kind: 'end' } | { kind: 'before'; id: string }

export interface PlaceResult {
  /** New order of each item whose order changes (targets and moved-over siblings). */
  orders: Map<string, number>
  /** The sibling named by `before` is no longer a visible child, so the items went to the end. */
  fallback: boolean
  /** The known siblings leave no room; more of them are needed to decide. */
  incomplete?: boolean
}

/**
 * Finds positions for the moved items and changes as few siblings as possible.
 *
 * `siblings` may be only the part of the list around the position; `known` says whether it
 * reaches the start and the end.
 */
export function placeOrders(
  siblings: readonly LibraryItem[],
  targets: readonly LibraryItem[],
  placement: Placement,
  destination: string | null,
  known = { start: true, end: true },
): PlaceResult {
  // An ordinary move leaves items already in the destination where they are,
  // so they stay ordinary siblings that the moved items go after.
  if (placement.kind === 'append')
    targets = targets.filter((target) => target.parentId !== destination)
  const orders = new Map<string, number>()
  const targetIds = new Set(targets.map((item) => item.id))
  const others = siblings.filter((item) => !targetIds.has(item.id)).sort(compareSiblings)
  const anchor =
    placement.kind === 'before' ? others.findIndex((item) => item.id === placement.id) : -1
  const fallback = placement.kind === 'before' && anchor < 0
  if (!targets.length) return { orders, fallback }

  if (anchor < 0) {
    // Items that already follow everything else stay where they are.
    let last = others.length ? others.at(-1)!.order : 0
    while (
      targets.length &&
      targets[0]!.parentId === destination &&
      validOrder(targets[0]!.order) &&
      targets[0]!.order > last
    ) {
      last = targets[0]!.order
      others.push(targets[0]!)
      targets = targets.slice(1)
    }
    if (!targets.length) return { orders, fallback }
  }
  const at = anchor < 0 ? others.length : anchor

  /** Tries to place the targets and the siblings from `from` up to `to` again. */
  const spread = (from: number, to: number, spare: boolean): boolean => {
    if ((from === 0 && !known.start) || (to === others.length && !known.end)) return false
    const low = from > 0 ? others[from - 1]!.order : null
    if (low !== null && !validOrder(low)) return false
    const next = others[to]?.order
    // Items without a valid position sort last and do not limit those before them.
    const high = validOrder(next) ? next : null
    const items = [...others.slice(from, at), ...targets, ...others.slice(at, to)]
    if (spare && !hasSpareRoom(low, high, items.length)) return false
    const positions = positionsBetween(low, high, items.length)
    if (!positions) return false
    items.forEach((item, i) => {
      if (item.order !== positions[i] || (targetIds.has(item.id) && item.parentId !== destination))
        orders.set(item.id, positions[i]!)
    })
    return true
  }

  // Usually there is room and only the targets change.
  if (spread(at, at, false)) return { orders, fallback }
  // Otherwise move over as few neighbours as possible, on one side if that is enough.
  for (let size = 1; ; size *= 2) {
    const from = Math.max(0, at - size)
    const to = Math.min(others.length, at + size)
    if (spread(at, to, true) || spread(from, at, true) || spread(from, to, true))
      return { orders, fallback }
    if (from === 0 && to === others.length) return { orders, fallback, incomplete: true }
  }
}

import { canContain } from '../libraryTree'
import type { LibraryItem } from '../types'

/**
 * Hierarchy rules for bulk operations. Everything here is synchronous, because waiting for
 * other work inside an IndexedDB transaction would commit it early.
 */

/**
 * `detached` items are part of a parent cycle, so no root reaches them. An item whose
 * parent is missing counts as `visible`, because the tree shows it at the root.
 */
export type StoredStatus = 'visible' | 'in-trash' | 'detached' | 'missing'

export interface StoredView {
  rows: ReadonlyMap<string, LibraryItem>
  status(id: string): StoredStatus
  /** Ancestor ids from the parent upwards; stops at a missing parent or a repeated id. */
  chain(id: string): readonly string[]
}

export function storedView(rows: ReadonlyMap<string, LibraryItem>): StoredView {
  const statuses = new Map<string, StoredStatus>()
  function status(id: string): StoredStatus {
    const known = statuses.get(id)
    if (known) return known
    let result: StoredStatus = 'visible'
    let at = rows.get(id)
    if (!at) result = 'missing'
    const seen = new Set([id])
    while (at) {
      if (at.trashedAt) {
        result = 'in-trash'
        break
      }
      const parentId = at.parentId
      if (!parentId) break
      if (seen.has(parentId)) {
        result = 'detached'
        break
      }
      seen.add(parentId)
      at = rows.get(parentId)
    }
    statuses.set(id, result)
    return result
  }
  function chain(id: string): string[] {
    const out: string[] = []
    const seen = new Set([id])
    let parentId = rows.get(id)?.parentId ?? null
    while (parentId && !seen.has(parentId) && rows.has(parentId)) {
      out.push(parentId)
      seen.add(parentId)
      parentId = rows.get(parentId)!.parentId
    }
    return out
  }
  return { rows, status, chain }
}

export interface Classified {
  visible: string[]
  deleted: string[]
  inTrash: string[]
  detached: string[]
}

/** Sorts the selected ids by stored status, keeping their order and dropping repeats. */
export function classify(view: StoredView, ids: readonly string[]): Classified {
  const out: Classified = { visible: [], deleted: [], inTrash: [], detached: [] }
  for (const id of new Set(ids)) {
    const status = view.status(id)
    if (status === 'visible') out.visible.push(id)
    else if (status === 'missing') out.deleted.push(id)
    else if (status === 'in-trash') out.inTrash.push(id)
    else out.detached.push(id)
  }
  return out
}

/**
 * Separates items that move themselves from items carried along inside another selected
 * item.
 */
export function topLevelStored(
  view: StoredView,
  visibleIds: readonly string[],
): { tops: string[]; carried: string[] } {
  const selected = new Set(visibleIds)
  const tops: string[] = []
  const carried: string[] = []
  for (const id of visibleIds) {
    if (view.chain(id).some((ancestor) => selected.has(ancestor))) carried.push(id)
    else tops.push(id)
  }
  return { tops, carried }
}

/** Why moving `id` into `destination` would break the hierarchy, or null when it is allowed. */
export function moveRuleStored(
  view: StoredView,
  id: string,
  destination: string | null,
): string | null {
  const item = view.rows.get(id)
  if (!item) return 'Item not found.'
  if (destination === id) return 'An item cannot contain itself.'
  if (destination && view.chain(destination).includes(id))
    return 'An item cannot move inside one of its own children.'
  const parent = destination ? view.rows.get(destination) : undefined
  if (destination && !parent) return 'The destination no longer exists.'
  if (!canContain(parent?.kind ?? null, item.kind))
    return `${parent ? `A ${parent.kind}` : 'The library root'} cannot hold a ${item.kind}.`
  return null
}

/** Why a destination with this stored status cannot take items. */
export function destinationRefusal(status: StoredStatus): string {
  if (status === 'missing') return 'The destination no longer exists.'
  if (status === 'in-trash') return 'The destination is in the Trash.'
  return 'The destination is no longer in the library.'
}

/** Restored items that stay hidden because a parent was moved to the Trash later. */
export function stillHidden(view: StoredView, revertedIds: readonly string[]): string[] {
  return revertedIds.filter((id) =>
    view.chain(id).some((ancestor) => {
      const row = view.rows.get(ancestor)
      return Boolean(row?.trashedAt) && !revertedIds.includes(ancestor)
    }),
  )
}

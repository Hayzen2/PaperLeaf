import { db, session, type PaperleafDb } from '../../storage/db'
import { guardedWrite } from '../../storage/guardedWrite'
import {
  applyTagChange,
  classify,
  combinedCheck,
  destinationRefusal,
  equalValue,
  moveRuleStored,
  placeOrders,
  readField,
  sameList,
  stamped,
  stillHidden,
  storedView,
  topLevelStored,
  writeField,
  type Placement,
  type TagChange,
  type UndoEntry,
} from './bulk'
import { childKindsFor } from './tree'
import type { LibraryItem, StampedField } from './types'

/**
 * Checked library transactions for moves, tags, favourites, Trash and their
 * Undo. Each call is one guarded IndexedDB transaction over `items` only:
 * it re-reads the selected rows and their ancestors, re-checks every rule on
 * the stored data and computes every write from stored values, so a change
 * made by another tab (or a stale view in this one) can never be overwritten
 * or combined into a cycle. Documents and versions are outside the
 * transaction, so no body is ever read or written here.
 *
 * Callers pass every originally selected id. Which items are top-level, and
 * which are skipped, is decided here on stored data, not from memory.
 */

/** The operation would break the hierarchy; nothing was written. */
export class BulkRefused extends Error {}

/** Some Undo entries changed since the operation; nothing was written. */
export class UndoConflict extends Error {
  constructor(
    readonly conflicts: string[],
    /** Entries that could still be undone. */
    readonly safe: number,
  ) {
    super('Changed since')
  }
}

export interface BulkOutcome {
  /** Selected items written by this operation. */
  changed: string[]
  /** Selected items inside another selected item; they move or go to the Trash with it. */
  carried: string[]
  /** Selected items already in place or already holding the value; not written. */
  unchanged: string[]
  skipped: { deleted: string[]; inTrash: string[]; detached: string[] }
  /** Unselected siblings whose order changed to make room for a drop. */
  reordered: string[]
  /** The sibling named as the drop position was gone, so the item went to the end. */
  note?: 'insertion-target-moved'
}

export interface UndoRecord {
  opId: string
  field: StampedField
  /** Shown in the result toast, e.g. "Moved 12 items to ‘Archive’". */
  label: string
  /** Only rows this operation wrote. */
  entries: UndoEntry[]
}

export interface CheckedResult {
  outcome: BulkOutcome
  entries: UndoEntry[]
}

export interface UndoResult {
  reverted: string[]
  conflicts: string[]
  /** Trash Undo only: restored items still hidden under an ancestor in the Trash. */
  stillHidden: string[]
}

/**
 * Loads the given rows and all their ancestors, one `bulkGet` per tree
 * level. Each id is read at most once, so a stored cycle ends the loop, and
 * only item records are read.
 */
export async function loadChains(
  database: PaperleafDb,
  ids: readonly string[],
): Promise<Map<string, LibraryItem>> {
  const rows = new Map<string, LibraryItem>()
  const requested = new Set(ids)
  let wanted = [...requested]
  while (wanted.length) {
    const found = await database.items.bulkGet(wanted)
    const next: string[] = []
    for (const row of found) {
      if (!row) continue
      rows.set(row.id, row)
      if (row.parentId && !requested.has(row.parentId)) {
        requested.add(row.parentId)
        next.push(row.parentId)
      }
    }
    wanted = next
  }
  return rows
}

/**
 * Stored children of a destination that are not in the Trash. Root items
 * have no indexed parent, so they are found another way (see `rootRows`).
 */
export async function storedChildren(
  database: PaperleafDb,
  destination: string | null,
): Promise<LibraryItem[]> {
  const rows = destination
    ? await database.items.where('parentId').equals(destination).toArray()
    : await rootRows(database)
  return rows.filter((row) => !row.trashedAt)
}

/**
 * Items at the library root. IndexedDB does not index a null parent, so the
 * root cannot be queried directly. Reading only keys (every id, and the ids
 * that have a parent) and then the root rows avoids loading every record of
 * a large library, which a scan of root-capable kinds would do.
 */
async function rootRows(database: PaperleafDb): Promise<LibraryItem[]> {
  const [all, parented] = await Promise.all([
    database.items.toCollection().primaryKeys(),
    database.items.orderBy('parentId').primaryKeys(),
  ])
  const withParent = new Set(parented)
  const rows = await database.items.bulkGet(all.filter((id) => !withParent.has(id)))
  const rootKinds = childKindsFor(null)
  return rows.filter(
    (row): row is LibraryItem => !!row && row.parentId === null && rootKinds.includes(row.kind),
  )
}

function emptyOutcome(): BulkOutcome {
  return { changed: [], carried: [], unchanged: [], skipped: skippedOf(), reordered: [] }
}

function skippedOf(
  classified = { deleted: [], inTrash: [], detached: [] } as {
    deleted: string[]
    inTrash: string[]
    detached: string[]
  },
) {
  return {
    deleted: classified.deleted,
    inTrash: classified.inTrash,
    detached: classified.detached,
  }
}

/**
 * Moves the selection to `destination`. Only top-level selected items move;
 * items inside them come along unchanged. The whole move is refused when
 * the destination is gone, hidden, cannot hold an item or lies inside a
 * moving item, so no partial move or cycle is ever committed.
 */
export function moveChecked(
  opId: string,
  selectedIds: readonly string[],
  destination: string | null,
  placement: Placement = { kind: 'append' },
  database: PaperleafDb = db,
): Promise<CheckedResult> {
  return guardedWrite(
    [database.items],
    async () => {
      const rows = await loadChains(
        database,
        destination ? [...selectedIds, destination] : selectedIds,
      )
      const view = storedView(rows)
      if (destination) {
        const status = view.status(destination)
        if (status !== 'visible') throw new BulkRefused(destinationRefusal(status))
      }
      const classified = classify(view, selectedIds)
      const { tops, carried } = topLevelStored(view, classified.visible)
      for (const id of tops) {
        const reason = moveRuleStored(view, id, destination)
        if (reason) throw new BulkRefused(reason)
      }
      const siblings = await storedChildren(database, destination)
      const topRows = tops.map((id) => rows.get(id)!)
      const { orders, fallback } = placeOrders(siblings, topRows, placement, destination)
      const outcome = { ...emptyOutcome(), carried, skipped: skippedOf(classified) }
      if (fallback) outcome.note = 'insertion-target-moved' as const
      const writes: LibraryItem[] = []
      const entries: UndoEntry[] = []
      const write = (row: LibraryItem, parentId: string | null, order: number) => {
        const next = stamped({ ...row, parentId, order }, 'place', opId)
        writes.push(next)
        entries.push({ id: row.id, before: readField(row, 'place'), after: { parentId, order } })
      }
      const topIds = new Set(tops)
      for (const row of topRows) {
        const order = orders.get(row.id)
        if (row.parentId === destination && order === undefined) {
          outcome.unchanged.push(row.id)
          continue
        }
        write(row, destination, order ?? row.order)
        outcome.changed.push(row.id)
      }
      // Siblings renumbered to make room are written with their own stamp too.
      const siblingRows = new Map(siblings.map((row) => [row.id, row]))
      for (const [id, order] of orders) {
        if (topIds.has(id)) continue
        const row = siblingRows.get(id)!
        write(row, row.parentId, order)
        outcome.reordered.push(id)
      }
      if (writes.length) await database.items.bulkPut(writes)
      return { outcome, entries }
    },
    session,
    database,
  )
}

/**
 * Applies tag additions and removals to each selected item's stored tags.
 * Only items whose tag list changes are written, with a new `updatedAt`.
 */
export function tagsChecked(
  opId: string,
  selectedIds: readonly string[],
  change: TagChange,
  database: PaperleafDb = db,
  now = Date.now(),
): Promise<CheckedResult> {
  return guardedWrite(
    [database.items],
    async () => {
      const rows = await loadChains(database, selectedIds)
      const classified = classify(storedView(rows), selectedIds)
      const outcome = { ...emptyOutcome(), skipped: skippedOf(classified) }
      const writes: LibraryItem[] = []
      const entries: UndoEntry[] = []
      for (const id of classified.visible) {
        const row = rows.get(id)!
        const next = applyTagChange(row.tags, change)
        if (sameList(next, row.tags)) {
          outcome.unchanged.push(id)
          continue
        }
        writes.push(stamped({ ...row, tags: next, updatedAt: now }, 'tags', opId))
        entries.push({ id, before: [...row.tags], after: next })
        outcome.changed.push(id)
      }
      if (writes.length) await database.items.bulkPut(writes)
      return { outcome, entries }
    },
    session,
    database,
  )
}

/** Writes an explicit favourite value to each selected item that does not have it. */
export function favouriteChecked(
  opId: string,
  selectedIds: readonly string[],
  value: boolean,
  database: PaperleafDb = db,
): Promise<CheckedResult> {
  return guardedWrite(
    [database.items],
    async () => {
      const rows = await loadChains(database, selectedIds)
      const classified = classify(storedView(rows), selectedIds)
      const outcome = { ...emptyOutcome(), skipped: skippedOf(classified) }
      const writes: LibraryItem[] = []
      const entries: UndoEntry[] = []
      for (const id of classified.visible) {
        const row = rows.get(id)!
        if (row.favorite === value) {
          outcome.unchanged.push(id)
          continue
        }
        writes.push(stamped({ ...row, favorite: value }, 'favorite', opId))
        entries.push({ id, before: row.favorite, after: value })
        outcome.changed.push(id)
      }
      if (writes.length) await database.items.bulkPut(writes)
      return { outcome, entries }
    },
    session,
    database,
  )
}

/** Moves the top-level selected items to the Trash; their contents go with them. */
export function trashChecked(
  opId: string,
  selectedIds: readonly string[],
  database: PaperleafDb = db,
  now = Date.now(),
): Promise<CheckedResult> {
  return guardedWrite(
    [database.items],
    async () => {
      const rows = await loadChains(database, selectedIds)
      const view = storedView(rows)
      const classified = classify(view, selectedIds)
      const { tops, carried } = topLevelStored(view, classified.visible)
      const outcome = { ...emptyOutcome(), carried, skipped: skippedOf(classified) }
      const writes: LibraryItem[] = []
      const entries: UndoEntry[] = []
      for (const id of tops) {
        const row = rows.get(id)!
        writes.push(stamped({ ...row, trashedAt: now }, 'trash', opId))
        entries.push({ id, before: row.trashedAt, after: now })
        outcome.changed.push(id)
      }
      if (writes.length) await database.items.bulkPut(writes)
      return { outcome, entries }
    },
    session,
    database,
  )
}

/**
 * Reverts an operation. An entry is reverted only if its stamp still names
 * the operation and its stored value is still the one the operation wrote;
 * for moves, the combined result of all reverted entries must also be a
 * valid hierarchy. In `all` mode any conflict writes nothing and throws
 * `UndoConflict`; `others` re-checks everything on fresh rows and reverts
 * only the entries that still pass. Reverted rows get the Undo's own stamp,
 * so repeating the Undo finds nothing to revert.
 */
export function undoChecked(
  record: UndoRecord,
  undoId: string,
  mode: 'all' | 'others',
  database: PaperleafDb = db,
  now = Date.now(),
): Promise<UndoResult> {
  return guardedWrite(
    [database.items],
    async () => {
      const ids = record.entries.map((entry) => entry.id)
      const parents =
        record.field === 'place'
          ? record.entries.flatMap((entry) => {
              const parentId = (entry.before as { parentId: string | null }).parentId
              return parentId ? [parentId] : []
            })
          : []
      const rows = await loadChains(database, [...ids, ...parents])
      const view = storedView(rows)
      let candidates = record.entries.filter((entry) => {
        const stored = rows.get(entry.id)
        return (
          stored !== undefined &&
          stored.stamps?.[record.field] === record.opId &&
          equalValue(record.field, readField(stored, record.field), entry.after)
        )
      })
      if (record.field === 'place') candidates = combinedCheck(view, candidates)
      const safe = new Set(candidates.map((entry) => entry.id))
      const conflicts = ids.filter((id) => !safe.has(id))
      if (conflicts.length && mode === 'all') throw new UndoConflict(conflicts, candidates.length)
      const writes = candidates.map((entry) => {
        const row = rows.get(entry.id)!
        const next: LibraryItem = {
          ...row,
          ...writeField(record.field, entry.before),
          ...(record.field === 'tags' ? { updatedAt: now } : {}),
        }
        return stamped(next, record.field, undoId)
      })
      if (writes.length) await database.items.bulkPut(writes)
      const reverted = candidates.map((entry) => entry.id)
      let hidden: string[] = []
      if (record.field === 'trash') {
        const after = new Map(rows)
        for (const row of writes) after.set(row.id, row)
        hidden = stillHidden(storedView(after), reverted)
      }
      return { reverted, conflicts, stillHidden: hidden }
    },
    session,
    database,
  )
}

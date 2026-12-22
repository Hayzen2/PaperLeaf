import { db, type PaperleafDb, session } from '@/storage/db'
import { guardedWrite } from '@/storage/guardedWrite'
import type { Placement } from '../ordering/placement'
import type { LibraryItem, StampedField } from '../types'
import { placeStored } from '../ordering/storedPlacement'
import { applyTagChange, sameList, type TagChange } from './tagChanges'
import {
  classify,
  type Classified,
  destinationRefusal,
  moveRuleStored,
  stillHidden,
  storedView,
  topLevelStored,
} from './storedHierarchy'
import { validateCombinedUndoMoves } from './undoMoves'
import { equalValue, readField, stamped, type UndoEntry, writeField } from './undoFields'

/**
 * Bulk changes to the library and their Undo. Each call is one transaction that
 * re-reads the stored rows and checks every rule on them, so it can never
 * overwrite another tab's change or save an invalid hierarchy.
 *
 * Callers pass every selected id; which of them change is decided here.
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
 * Loads rows and all their ancestors, one read per tree level. Each id is read
 * once, so a cycle in the stored data cannot loop forever.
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

function newOutcome(classified: Classified, carried: string[] = []): BulkOutcome {
  const { deleted, inTrash, detached } = classified
  return {
    changed: [],
    carried,
    unchanged: [],
    skipped: { deleted, inTrash, detached },
    reordered: [],
  }
}

/**
 * Moves the top-level selected items; items inside them come along. If any move
 * is not allowed, nothing is written.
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
      const topRows = tops.map((id) => rows.get(id)!)
      const { siblings, orders, fallback } = await placeStored(
        database,
        destination,
        topRows,
        placement,
      )
      const outcome = newOutcome(classified, carried)
      if (fallback) outcome.note = 'insertion-target-moved'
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

/** Changes one field of each visible selected item. `change` returns null to leave a row alone. */
function changeVisibleItems(
  opId: string,
  selectedIds: readonly string[],
  field: StampedField,
  change: (row: LibraryItem) => Partial<LibraryItem> | null,
  database: PaperleafDb,
): Promise<CheckedResult> {
  return guardedWrite(
    [database.items],
    async () => {
      const rows = await loadChains(database, selectedIds)
      const classified = classify(storedView(rows), selectedIds)
      const outcome = newOutcome(classified)
      const writes: LibraryItem[] = []
      const entries: UndoEntry[] = []
      for (const id of classified.visible) {
        const row = rows.get(id)!
        const changes = change(row)
        if (!changes) {
          outcome.unchanged.push(id)
          continue
        }
        const next = { ...row, ...changes }
        writes.push(stamped(next, field, opId))
        entries.push({ id, before: readField(row, field), after: readField(next, field) })
        outcome.changed.push(id)
      }
      if (writes.length) await database.items.bulkPut(writes)
      return { outcome, entries }
    },
    session,
    database,
  )
}

/** Adds and removes tags on the stored tags of each selected item. */
export function tagsChecked(
  opId: string,
  selectedIds: readonly string[],
  change: TagChange,
  database: PaperleafDb = db,
  now = Date.now(),
): Promise<CheckedResult> {
  const changeTags = (row: LibraryItem) => {
    const tags = applyTagChange(row.tags, change)
    return sameList(tags, row.tags) ? null : { tags, updatedAt: now }
  }
  return changeVisibleItems(opId, selectedIds, 'tags', changeTags, database)
}

/** Sets the favourite value on each selected item that does not have it yet. */
export function favouriteChecked(
  opId: string,
  selectedIds: readonly string[],
  value: boolean,
  database: PaperleafDb = db,
): Promise<CheckedResult> {
  const setFavourite = (row: LibraryItem) => (row.favorite === value ? null : { favorite: value })
  return changeVisibleItems(opId, selectedIds, 'favorite', setFavourite, database)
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
      const outcome = newOutcome(classified, carried)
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
 * Reverts only fields that still hold the value and stamp of the operation, so
 * later changes are kept. Any conflict stops `all`; `others` reverts the
 * entries that are still safe.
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
      if (record.field === 'place') candidates = validateCombinedUndoMoves(view, candidates)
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

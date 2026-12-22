import { hasSpareRoom, positionsBetween, validOrder } from './order'
import { canContain, childKindsFor, compareSiblings, normalizeTag, type LibraryIndex } from './tree'
import { kindLabels, type ItemKind, type LibraryItem, type StampedField } from './types'

/**
 * Pure planning for operations on several library items: hierarchy checks on
 * stored rows, top-level items, destinations, tag and favourite summaries,
 * sibling ordering and Undo validation. No Vue, Pinia or storage access, and
 * everything is synchronous, so the same code runs in memory (to build the
 * dialogs) and inside an IndexedDB transaction (to re-check stored rows)
 * without ever letting that transaction commit early.
 */

// ---- Stored hierarchy ----------------------------------------------------------------

/**
 * - `visible`: shown in the library. An item whose parent row is missing
 *   counts as visible at the root, as the tree shows it.
 * - `in-trash`: the item or one of its ancestors is in the Trash.
 * - `detached`: walking up from the item repeats an id (a cycle written by
 *   an older build or another bug). No root reaches it, so it is not shown.
 * - `missing`: no row.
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
 * Splits visible selected ids into top-level items (no selected ancestor)
 * and carried items (inside a selected item, so they move or go to the
 * Trash with it and are not written themselves).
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

// ---- In-memory planning (dialogs, toolbars, export order) ----------------------------

/** Selected ids whose in-memory ancestors include no other selected id. */
export function topLevel(index: LibraryIndex, ids: readonly string[]): string[] {
  const view = storedView(index.byId)
  return topLevelStored(view, ids).tops
}

/**
 * Ids in library tree order: a depth-first walk over the sorted tree. Ids
 * the walk never reaches (detached or missing) keep their relative order at
 * the end. For a selection within one folder this equals the folder order.
 */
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
 * Position of every item reachable from the library root in tree order
 * (depth first, siblings in order). Computing it once per library change
 * lets a selection be ordered without walking the whole tree again.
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

export interface DestinationPlan {
  /** The library root can take every top-level item. */
  root: boolean
  /** Visible containers that can take every top-level item. */
  items: LibraryItem[]
}

/**
 * Where the top-level selected items can move together. Never offers a
 * selected item, anything inside one, an item in the Trash, a detached
 * item, a container that cannot hold one of the kinds, or the place where
 * every item already is (that move would change nothing).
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

/**
 * Explains a selection whose kinds no container (nor the root) can hold
 * together, e.g. "Pages and notebooks cannot be moved to the same place."
 * Returns null when some kind of container could hold them all.
 */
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

// ---- Tags ---------------------------------------------------------------------------

export interface TagSummaryRow {
  /** Normalized tag. */
  tag: string
  /** Selected items holding it, in any spelling. */
  on: number
  /** Selected item count. */
  of: number
}

export function tagSummary(items: readonly LibraryItem[]): TagSummaryRow[] {
  const counts = new Map<string, number>()
  for (const item of items) {
    const seen = new Set<string>()
    for (const raw of item.tags) {
      const tag = normalizeTag(raw)
      if (!tag || seen.has(tag)) continue
      seen.add(tag)
      counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .map(([tag, on]) => ({ tag, on, of: items.length }))
    .sort((a, b) => b.on - a.on || a.tag.localeCompare(b.tag, 'en'))
}

export type TagChoice = 'leave' | 'add' | 'remove'

export interface TagRow extends TagSummaryRow {
  choice: TagChoice
}

/**
 * Rows for the tag dialog: every tag on a selected item, plus every tag the
 * user made a choice for, even if no selected item holds it any more. The
 * user's choices are kept as the summary changes when items reload.
 */
export function tagRows(
  summary: readonly TagSummaryRow[],
  choices: ReadonlyMap<string, TagChoice>,
  of: number,
): TagRow[] {
  const rows: TagRow[] = summary.map((row) => ({ ...row, choice: choices.get(row.tag) ?? 'leave' }))
  const listed = new Set(summary.map((row) => row.tag))
  for (const [tag, choice] of choices) {
    if (!listed.has(tag) && choice !== 'leave') rows.push({ tag, on: 0, of, choice })
  }
  return rows
}

export interface TagChange {
  /** Normalized tags to add. */
  add: ReadonlySet<string>
  /** Normalized tags to remove; disjoint from `add`. */
  remove: ReadonlySet<string>
}

export function tagChangeFrom(choices: ReadonlyMap<string, TagChoice>): TagChange {
  const add = new Set<string>()
  const remove = new Set<string>()
  for (const [tag, choice] of choices) {
    if (choice === 'add') add.add(tag)
    else if (choice === 'remove') remove.add(tag)
  }
  return { add, remove }
}

/**
 * Stored tags after a change. Tags are compared by normalized form, so
 * adding never creates a second copy and removing removes every spelling.
 * Each normalized tag is kept once, at its first position and spelling, so
 * duplicates an item already held disappear whenever the item is written.
 * Tags the change does not name (including ones another tab added) stay.
 */
export function applyTagChange(stored: readonly string[], change: TagChange): string[] {
  const seen = new Set<string>()
  const next: string[] = []
  for (const tag of stored) {
    const key = normalizeTag(tag)
    if (!key || change.remove.has(key) || seen.has(key)) continue
    seen.add(key)
    next.push(tag)
  }
  for (const tag of change.add) {
    if (seen.has(tag)) continue
    seen.add(tag)
    next.push(tag)
  }
  return next
}

export function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i])
}

// ---- Favourites ----------------------------------------------------------------------

export function favouriteSummary(items: readonly LibraryItem[]): { on: number; of: number } {
  return { on: items.filter((item) => item.favorite).length, of: items.length }
}

// ---- Ordering ------------------------------------------------------------------------

/**
 * Where moved items go among the destination's children:
 * - `append`: after the existing children. Items already directly inside
 *   the destination are left where they are (an ordinary move to the same
 *   place changes nothing).
 * - `end`: an explicit drop at the end. Items already inside the
 *   destination are moved to the end unless they are already last.
 * - `before`: an explicit drop before a sibling.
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
 * Orders for `targets` (in the order given) among `siblings`, the stored
 * children of the destination that are not in the Trash. Targets already in
 * the destination may appear in `siblings`. Only stored rows are used.
 *
 * `siblings` may be only a part of the list around the position, without gaps.
 * `known` says whether that part reaches the start and the end of the list.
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

// ---- Undo ----------------------------------------------------------------------------

export interface Place {
  parentId: string | null
  order: number
}

export type FieldValue = boolean | string[] | number | null | Place

export interface UndoEntry {
  id: string
  /** Value before the operation. */
  before: FieldValue
  /** Value the operation wrote. */
  after: FieldValue
}

export function readField(row: LibraryItem, field: StampedField): FieldValue {
  switch (field) {
    case 'favorite':
      return row.favorite
    case 'tags':
      return [...row.tags]
    case 'trash':
      return row.trashedAt
    case 'place':
      return { parentId: row.parentId, order: row.order }
  }
}

export function writeField(field: StampedField, value: FieldValue): Partial<LibraryItem> {
  switch (field) {
    case 'favorite':
      return { favorite: value as boolean }
    case 'tags':
      return { tags: [...(value as string[])] }
    case 'trash':
      return { trashedAt: value as number | null }
    case 'place': {
      const place = value as Place
      return { parentId: place.parentId, order: place.order }
    }
  }
}

export function equalValue(field: StampedField, a: FieldValue, b: FieldValue): boolean {
  if (field === 'tags') return sameList(a as string[], b as string[])
  if (field === 'place') {
    const x = a as Place
    const y = b as Place
    return x.parentId === y.parentId && x.order === y.order
  }
  return a === b
}

/** A copy of the row with one field's stamp set and the other stamps kept. */
export function stamped(row: LibraryItem, field: StampedField, opId: string): LibraryItem {
  return { ...row, stamps: { ...row.stamps, [field]: opId } }
}

/**
 * Key-path stamp updates (`'stamps.place': id`) for every stamped field a
 * patch changes, so an ordinary write such as restoring from the Trash also
 * tells Undo records that the field changed. Dexie sets one stamp this way
 * and keeps the others without reading the row first.
 */
export function stampChanges(
  changes: Partial<LibraryItem>,
  opId: string,
): Partial<LibraryItem> & Record<string, unknown> {
  const out: Partial<LibraryItem> & Record<string, unknown> = { ...changes }
  if ('favorite' in changes) out['stamps.favorite'] = opId
  if ('tags' in changes) out['stamps.tags'] = opId
  if ('parentId' in changes || 'order' in changes) out['stamps.place'] = opId
  if ('trashedAt' in changes) out['stamps.trash'] = opId
  return out
}

/**
 * Which move reversions can be applied together. The check builds the
 * hierarchy that would result from applying every candidate at once, so two
 * reversions that are each valid alone but close a loop together are both
 * found. A candidate is unsafe when its item would lie on a cycle, or its
 * original parent is missing, cannot hold it, or is (inside) an item in the
 * Trash or a detached item.
 *
 * Each round first removes candidates that are unsafe on their own, before
 * their walk reaches another candidate, because a candidate that only
 * failed by passing through one of those may be safe once it is gone. When
 * every unsafe candidate fails only through other candidates (a loop formed
 * by the combination), all of them are removed. The set only shrinks, so
 * the loop ends.
 */
export function combinedCheck(view: StoredView, candidates: readonly UndoEntry[]): UndoEntry[] {
  let kept = [...candidates]
  for (;;) {
    const parent = new Map<string, string | null>()
    for (const row of view.rows.values()) parent.set(row.id, row.parentId)
    for (const entry of kept) parent.set(entry.id, (entry.before as Place).parentId)
    const keptIds = new Set(kept.map((entry) => entry.id))
    const direct = new Set<string>()
    const combined = new Set<string>()
    for (const entry of kept) {
      const item = view.rows.get(entry.id)
      const target = (entry.before as Place).parentId
      const holder = target === null ? null : view.rows.get(target)
      if (!item || holder === undefined || !canContain(holder?.kind ?? null, item.kind)) {
        direct.add(entry.id)
        continue
      }
      const seen = new Set([entry.id])
      let throughOther = false
      for (let at = parent.get(entry.id) ?? null; at !== null; at = parent.get(at) ?? null) {
        const row = view.rows.get(at)
        const unsafe = seen.has(at) || Boolean(row?.trashedAt)
        if (unsafe) {
          ;(throughOther ? combined : direct).add(entry.id)
          break
        }
        if (!row) break
        seen.add(at)
        if (keptIds.has(at)) throughOther = true
      }
    }
    const remove = direct.size ? direct : combined
    if (!remove.size) return kept
    kept = kept.filter((entry) => !remove.has(entry.id))
  }
}

/**
 * Items that Undo of a Trash brings back but that stay hidden, because an
 * ancestor was moved to the Trash afterwards.
 */
export function stillHidden(view: StoredView, revertedIds: readonly string[]): string[] {
  return revertedIds.filter((id) =>
    view.chain(id).some((ancestor) => {
      const row = view.rows.get(ancestor)
      return Boolean(row?.trashedAt) && !revertedIds.includes(ancestor)
    }),
  )
}

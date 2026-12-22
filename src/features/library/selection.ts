/**
 * Pure selection model shared by the library browser and the library tree.
 * No Vue, Pinia or storage access, so every rule is unit tested directly.
 *
 * Every function returns a new state and never changes its input, so a
 * store can keep the state in a shallow ref and Vue sees each change.
 */
export type Surface = 'browser' | 'tree'

export interface SelectionState {
  /** Selected item ids. */
  ids: ReadonlySet<string>
  /** Start of Shift ranges: the last item toggled without Shift. */
  anchor: string | null
}

/** Ids a surface shows right now, in its display order. */
export type ShownOrder = readonly string[]

export const emptySelection: SelectionState = { ids: new Set(), anchor: null }

/** Adds or removes one item and makes it the anchor of the next range. */
export function toggle(state: SelectionState, id: string): SelectionState {
  const ids = new Set(state.ids)
  if (ids.has(id)) ids.delete(id)
  else ids.add(id)
  return { ids, anchor: id }
}

/**
 * Adds every item between the anchor and `id`, in the order of the surface
 * that was clicked. Ranges only add. When the anchor is not shown in that
 * surface (for example it was set in the other surface), there is no range
 * to take, so the clicked item is toggled and becomes the anchor instead.
 */
export function range(state: SelectionState, id: string, shown: ShownOrder): SelectionState {
  const from = state.anchor === null ? -1 : shown.indexOf(state.anchor)
  const to = shown.indexOf(id)
  if (from < 0 || to < 0) return toggle(state, id)
  const ids = new Set(state.ids)
  const [start, end] = from < to ? [from, to] : [to, from]
  for (let i = start; i <= end; i++) ids.add(shown[i]!)
  return { ids, anchor: state.anchor }
}

/** Adds every selectable item of a surface. Items already selected stay selected. */
export function selectAll(state: SelectionState, selectable: ShownOrder): SelectionState {
  if (selectable.every((id) => state.ids.has(id))) return state
  const ids = new Set(state.ids)
  for (const id of selectable) ids.add(id)
  return { ids, anchor: state.anchor }
}

/**
 * Removes only the items a surface shows. Selected items that are not shown
 * there (in another folder, a collapsed node or outside a search) stay.
 */
export function deselectShown(state: SelectionState, shown: ShownOrder): SelectionState {
  const ids = new Set(state.ids)
  for (const id of shown) ids.delete(id)
  const anchor = state.anchor !== null && ids.has(state.anchor) ? state.anchor : null
  return { ids, anchor }
}

/**
 * Drops ids for which `keep` is false, for example items that were deleted
 * or moved to Trash. Returns the same state when nothing is dropped, so a
 * watcher can skip the update.
 */
export function prune(state: SelectionState, keep: (id: string) => boolean): SelectionState {
  let ids: Set<string> | null = null
  for (const id of state.ids) {
    if (keep(id)) continue
    ids ??= new Set(state.ids)
    ids.delete(id)
  }
  const anchorGone = state.anchor !== null && !keep(state.anchor)
  if (!ids && !anchorGone) return state
  return { ids: ids ?? state.ids, anchor: anchorGone ? null : state.anchor }
}

/** How many selected items a surface does not show. */
export function notShownCount(state: SelectionState, shown: ReadonlySet<string>): number {
  let count = 0
  for (const id of state.ids) if (!shown.has(id)) count++
  return count
}

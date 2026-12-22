import { defineStore } from 'pinia'
import { computed, ref, shallowReactive, shallowRef, watch } from 'vue'
import { storageNotice } from '../../storage/storageStatus'
import { useDocumentStore } from '../documents/documentStore'
import { useWorkspaceStore } from '../workspace/workspaceStore'
import { favouriteSummary, orderByPositions, storedView, treePositions } from './bulk'
import { useLibraryStore } from './libraryStore'
import {
  deselectShown as deselectShownIn,
  emptySelection,
  notShownCount,
  prune,
  range as rangeIn,
  selectAll as selectAllIn,
  toggle as toggleIn,
  type SelectionState,
  type ShownOrder,
  type Surface,
} from './selection'

type CheckState = boolean | 'indeterminate'

/** What a mounted surface shows right now, read lazily so it stays reactive. */
export interface SurfaceSource {
  /** Every item the surface shows, in display order (the whole list, not only rendered rows). */
  shown: () => ShownOrder
  /** What "select all" adds: the shown items, or only search matches in the tree. */
  selectable: () => ShownOrder
}

const editableTarget =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]'

/**
 * The library selection of this tab, shared by the browser and the tree.
 * It holds item ids only and lives in memory: it is never saved and never
 * shared with other tabs. Items leave it when they stop being visible.
 */
export const useSelectionStore = defineStore('librarySelection', () => {
  const library = useLibraryStore()
  const documents = useDocumentStore()
  const workspace = useWorkspaceStore()
  const state = shallowRef<SelectionState>(emptySelection)
  const surfaces = shallowReactive(new Map<Surface, SurfaceSource>())
  /** Polite announcement of items that left the selection because of another tab. */
  const announcement = ref('')
  /**
   * Ids this tab removes on purpose (its own Trash), so their removal is
   * reported by that operation's message instead of the announcement.
   */
  const quiet = new Set<string>()

  const ids = computed(() => state.value.ids)
  const count = computed(() => state.value.ids.size)
  /** Bulk actions stop when the tab must reload; the selection is cleared then. */
  const blocked = computed(
    () =>
      documents.stopped ||
      storageNotice.value === 'reload-needed' ||
      storageNotice.value === 'changed-elsewhere',
  )

  function has(id: string): boolean {
    return state.value.ids.has(id)
  }

  function register(surface: Surface, source: SurfaceSource): () => void {
    surfaces.set(surface, source)
    return () => {
      if (surfaces.get(surface) === source) surfaces.delete(surface)
    }
  }

  function shown(surface: Surface): ShownOrder {
    return surfaces.get(surface)?.shown() ?? []
  }

  // A surface returns the same array until what it shows changes, so its set is built once.
  const shownSets = new WeakMap<ShownOrder, ReadonlySet<string>>()
  function shownSet(surface: Surface): ReadonlySet<string> {
    const list = shown(surface)
    let set = shownSets.get(list)
    if (!set) shownSets.set(list, (set = new Set(list)))
    return set
  }

  /** Selected items the surface does not show (in other folders, collapsed or filtered out). */
  function notShown(surface: Surface): number {
    return notShownCount(state.value, shownSet(surface))
  }

  // Positions change only with the library; ordering a selection then costs a
  // sort of the selected ids, not a walk over the whole tree.
  const positions = computed(() => treePositions(library.index))
  const ordered = computed(() => orderByPositions(positions.value, state.value.ids))
  /**
   * How many selected items are favourites, computed once for both toolbars.
   * Reads the index map directly: a large selection would otherwise make
   * thousands of tracked store lookups on every change.
   */
  const favourites = computed(() => {
    const byId = library.index.byId
    const items = []
    for (const id of state.value.ids) {
      const item = byId.get(id)
      if (item) items.push(item)
    }
    return favouriteSummary(items)
  })
  /** All selected ids in library tree order, for operations and export. */
  function orderedIds(): string[] {
    return ordered.value
  }

  function toggle(id: string) {
    state.value = toggleIn(state.value, id)
  }
  function range(id: string, surface: Surface) {
    state.value = rangeIn(state.value, id, shown(surface))
  }
  function selectAll(surface: Surface) {
    state.value = selectAllIn(state.value, surfaces.get(surface)?.selectable() ?? [])
  }
  function deselectShown(surface: Surface) {
    state.value = deselectShownIn(state.value, shown(surface))
  }
  // The "Select all" state is read by the surface header and by its toolbar.
  // Both get the same answer until the selection or the surface's lists change,
  // so it is worked out once per change instead of scanning every shown id twice.
  const checkStates = new Map<
    Surface,
    { state: SelectionState; shown: ShownOrder; selectable: ShownOrder; value: CheckState }
  >()
  /** `true` when every selectable item is selected, 'indeterminate' when some shown ones are. */
  function selectAllState(surface: Surface): CheckState {
    const current = state.value
    const source = surfaces.get(surface)
    const shownList = source?.shown() ?? []
    const selectable = source?.selectable() ?? []
    const cached = checkStates.get(surface)
    if (cached?.state === current && cached.shown === shownList && cached.selectable === selectable)
      return cached.value
    const selected = current.ids
    const value: CheckState =
      selectable.length > 0 && selectable.every((id) => selected.has(id))
        ? true
        : shownList.some((id) => selected.has(id))
          ? 'indeterminate'
          : false
    checkStates.set(surface, { state: current, shown: shownList, selectable, value })
    return value
  }
  /** Whether every selectable item of the surface is selected (for "Select all"). */
  function allSelected(surface: Surface): boolean {
    return selectAllState(surface) === true
  }
  function clear() {
    if (state.value.ids.size || state.value.anchor) state.value = emptySelection
  }

  /** Marks ids that this tab is about to remove itself, so no announcement repeats it. */
  function expectRemoval(removed: Iterable<string>) {
    for (const id of removed) quiet.add(id)
  }

  // Items leave the selection when they stop being visible: deleted, in the
  // Trash, inside an item in the Trash, or detached by a cycle. Items that are
  // moved, renamed or tagged elsewhere stay selected.
  watch(
    () => library.items,
    () => {
      if (!state.value.ids.size && state.value.anchor === null) return
      const view = storedView(library.index.byId)
      const before = state.value.ids
      const next = prune(state.value, (id) => view.status(id) === 'visible')
      if (next === state.value) return
      state.value = next
      const removed = [...before].filter((id) => !next.ids.has(id))
      const reported = removed.filter((id) => !quiet.has(id))
      for (const id of removed) quiet.delete(id)
      if (reported.length) {
        const n = reported.length
        announcement.value = `${n} selected ${n === 1 ? 'item is' : 'items are'} no longer in the library`
      }
    },
  )
  watch(blocked, (stop) => stop && clear())
  watch(() => library.generation, clear)

  // One document-level Esc handler for both surfaces. Menus, dialogs and
  // popovers handle Esc first; text fields and the editor keep it.
  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented || !state.value.ids.size) return
    // Leaving distraction-free mode takes Esc first.
    if (workspace.zen) return
    const target = event.target as Element | null
    if (target?.closest?.(editableTarget)) return
    clear()
    event.preventDefault()
  }
  if (typeof document !== 'undefined') document.addEventListener('keydown', onKeydown)

  return {
    state,
    ids,
    count,
    blocked,
    announcement,
    has,
    register,
    shown,
    notShown,
    orderedIds,
    favourites,
    toggle,
    range,
    selectAll,
    deselectShown,
    allSelected,
    selectAllState,
    clear,
    expectRemoval,
    onKeydown,
  }
})

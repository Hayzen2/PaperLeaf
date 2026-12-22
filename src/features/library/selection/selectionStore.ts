import { defineStore } from 'pinia'
import { computed, ref, shallowReactive, shallowRef, watch } from 'vue'
import { storageNotice } from '@/storage/storageStatus'
import { useDocumentStore } from '@/features/documents/documentStore'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import { favouriteSummary } from '../libraryTree'
import { orderByPositions, treePositions } from '../ordering/treeOrder'
import { storedView } from '../bulk/storedHierarchy'
import { useLibraryStore } from '../state/libraryStore'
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
} from './selectionModel'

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
 * The selection shared by the library browser and tree. It is never saved or shared with
 * other tabs.
 */
export const useSelectionStore = defineStore('librarySelection', () => {
  const library = useLibraryStore()
  const documents = useDocumentStore()
  const workspace = useWorkspaceStore()
  const state = shallowRef<SelectionState>(emptySelection)
  const surfaces = shallowReactive(new Map<Surface, SurfaceSource>())
  /** Polite announcement of items that left the selection because of another tab. */
  const announcement = ref('')
  /** Items this tab moves to the Trash itself, which need no separate announcement. */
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

  // Positions are computed once per library change, so ordering a selection only sorts its
  // own ids.
  const positions = computed(() => treePositions(library.index))
  const ordered = computed(() => orderByPositions(positions.value, state.value.ids))
  /**
   * Reads the map directly, because thousands of tracked store lookups would make large
   * selections slow.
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
  // The header and the toolbar both need this value, so it is cached until something
  // changes.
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

  // Deselect items that are no longer visible. Items moved, renamed or tagged elsewhere
  // stay selected.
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

  // Esc clears the selection from either surface. Menus and dialogs use it first, and text
  // fields and the editor keep it.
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

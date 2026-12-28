<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { ChevronRight, MoreHorizontal, Star } from '@lucide/vue'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useLibraryStore } from '../state/libraryStore'
import SelectCheckbox from './SelectCheckbox.vue'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import { useLibraryActions } from '../composables/useLibraryActions'
import { useItemActions } from '../composables/useItemActions'
import { useTreeDragAndDrop } from '../composables/useTreeDragAndDrop'
import {
  flattenTree,
  matchesQuery,
  normalizeQuery,
  ancestors,
  isHidden,
  type FlatRow,
} from '../libraryTree'
import { isDocumentKind, itemLabel, type LibraryItem } from '../types'
import ItemIcon from './ItemIcon.vue'
import ActionMenuItems from './ActionMenuItems.vue'
import { useSelectionStore } from '../selection/selectionStore'
import { useBulkStore } from '../bulk/bulkStore'

const props = defineProps<{ query: string }>()

const library = useLibraryStore()
const workspace = useWorkspaceStore()
const actions = useLibraryActions()
const selection = useSelectionStore()
const bulk = useBulkStore()

const coarse = useMediaQuery('(pointer: coarse)')
const rowH = computed(() => (coarse.value ? 40 : 30))
const terms = computed(() => normalizeQuery(props.query))

const focusedId = ref<string | null>(null)
const renamingId = ref<string | null>(null)
const renameDraft = ref('')
let renameExpected = ''

/** Items matching the search; null when not searching. */
const matches = computed(() =>
  terms.value.length
    ? library.visibleItems.filter((item) => matchesQuery(item, terms.value))
    : null,
)
/** Rows to show: the expanded tree, or every match with its ancestors when searching. */
const rows = computed<FlatRow[]>(() => {
  if (!matches.value) return flattenTree(library.index, library.expanded)
  const include = new Set<string>()
  for (const item of matches.value) {
    include.add(item.id)
    for (const ancestor of ancestors(library.index, item.id)) include.add(ancestor.id)
  }
  // Another tab can change the item so it no longer matches. Keep it until the rename ends.
  if (renamingId.value) {
    include.add(renamingId.value)
    for (const ancestor of ancestors(library.index, renamingId.value)) include.add(ancestor.id)
  }
  const all = flattenTree(library.index, new Set(include))
  return all.filter((row) => include.has(row.item.id))
})

const contextItem = shallowRef<LibraryItem | null>(null)
const listEl = ref<HTMLElement>()

const tabbableId = computed(() => {
  if (focusedId.value && rows.value.some((row) => row.item.id === focusedId.value))
    return focusedId.value
  if (workspace.activeId && rows.value.some((row) => row.item.id === workspace.activeId))
    return workspace.activeId
  return rows.value[0]?.item.id ?? null
})

/** True from choosing Rename in a menu until that menu is gone. */
let menuClosing = false
const menuFor = useItemActions({ rename: (item) => startRename(item, true) })

// While searching, "select all" takes only the matches, not the ancestors shown
// to give them context.
const rowIds = computed(() => rows.value.map((row) => row.item.id))
const matchIds = computed(() => {
  if (!matches.value) return rowIds.value
  const matched = new Set(matches.value.map((item) => item.id))
  return rowIds.value.filter((id) => matched.has(id))
})
onBeforeUnmount(
  selection.register('tree', { shown: () => rowIds.value, selectable: () => matchIds.value }),
)
const selecting = computed(() => selection.count > 0)

function addToSelection(id: string | undefined) {
  if (id && !selection.has(id)) selection.toggle(id)
}

/** Trashes the selection when the focused row is part of it, otherwise only that row. */
function trashFrom(row: FlatRow) {
  if (selection.has(row.item.id)) {
    void bulk.trash(selection.orderedIds(), { notShown: selection.notShown('tree') })
  } else void actions.trash(row.item.id)
}

function onTreeKey(event: KeyboardEvent) {
  if (event.key.toLowerCase() !== 'a' || !(event.ctrlKey || event.metaKey) || event.altKey) return
  if ((event.target as Element | null)?.closest('input, textarea')) return
  event.preventDefault()
  selection.selectAll('tree')
}

// Clearing the selection removes the toolbar. If it had focus, move focus into the
// tree; clearing from the browser's own toolbar leaves focus there.
watch(
  () => selection.count === 0,
  async (empty) => {
    if (!empty || !document.activeElement?.closest('.selection-toolbar[data-surface="tree"]'))
      return
    await nextTick()
    if (!document.activeElement || document.activeElement === document.body)
      void focusRow(tabbableId.value)
  },
)

const scrollTop = ref(0)
const viewport = ref(600)
const virtual = computed(() => rows.value.length > 150)
const windowRows = computed(() => {
  if (!virtual.value) return { start: 0, rows: rows.value, padTop: 0, padBottom: 0 }
  const start = Math.max(0, Math.floor(scrollTop.value / rowH.value) - 10)
  const end = Math.min(
    rows.value.length,
    Math.ceil((scrollTop.value + viewport.value) / rowH.value) + 10,
  )
  return {
    start,
    rows: rows.value.slice(start, end),
    padTop: start * rowH.value,
    padBottom: (rows.value.length - end) * rowH.value,
  }
})
function onScroll(event: Event) {
  const el = event.target as HTMLElement
  scrollTop.value = el.scrollTop
  viewport.value = el.clientHeight
}

function onRowClick(event: MouseEvent, row: FlatRow) {
  focusedId.value = row.item.id
  if (event.shiftKey) selection.range(row.item.id, 'tree')
  else if (event.ctrlKey || event.metaKey) selection.toggle(row.item.id)
  else activate(row)
}

function onCheck(event: MouseEvent, row: FlatRow) {
  focusedId.value = row.item.id
  if (event.shiftKey) selection.range(row.item.id, 'tree')
  else selection.toggle(row.item.id)
}

function activate(row: FlatRow) {
  focusedId.value = row.item.id
  if (isDocumentKind(row.item.kind)) void workspace.openDocument(row.item.id)
  if (row.hasChildren && !isDocumentKind(row.item.kind))
    library.setExpanded(row.item.id, !row.expanded)
}

function toggle(row: FlatRow) {
  library.setExpanded(row.item.id, !row.expanded)
}

/** In a large library only the rows near the viewport exist, so scroll before using one. */
function scrollToRow(id: string) {
  const index = rows.value.findIndex((row) => row.item.id === id)
  if (virtual.value && listEl.value && index >= 0) {
    const top = index * rowH.value
    if (top < listEl.value.scrollTop) listEl.value.scrollTop = top
    else if (top + rowH.value > listEl.value.scrollTop + listEl.value.clientHeight) {
      listEl.value.scrollTop = top - listEl.value.clientHeight + rowH.value
    }
  }
}

async function focusRow(id: string | null | undefined) {
  if (!id) return
  focusedId.value = id
  scrollToRow(id)
  await nextTick()
  listEl.value?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"]`)?.focus()
}

function onKey(event: KeyboardEvent, row: FlatRow) {
  if (renamingId.value) return
  const index = rows.value.findIndex((r) => r.item.id === row.item.id)
  switch (event.key) {
    case 'ArrowDown':
    case 'ArrowUp': {
      event.preventDefault()
      const next = rows.value[index + (event.key === 'ArrowDown' ? 1 : -1)]?.item.id
      // Shift+Arrow extends the selection with each row focus moves to.
      if (event.shiftKey && next) {
        addToSelection(row.item.id)
        addToSelection(next)
      }
      void focusRow(next)
      break
    }
    case 'Home':
      event.preventDefault()
      void focusRow(rows.value[0]?.item.id)
      break
    case 'End':
      event.preventDefault()
      void focusRow(rows.value[rows.value.length - 1]?.item.id)
      break
    case 'ArrowRight':
      event.preventDefault()
      if (row.hasChildren && !row.expanded) toggle(row)
      else if (row.expanded) void focusRow(rows.value[index + 1]?.item.id)
      break
    case 'ArrowLeft':
      event.preventDefault()
      if (row.expanded) toggle(row)
      else void focusRow(row.item.parentId)
      break
    case 'Enter':
      event.preventDefault()
      activate(row)
      break
    case ' ':
      // Space selects; Enter opens. Shift+Space selects the range from the last toggled row.
      event.preventDefault()
      if (event.shiftKey) selection.range(row.item.id, 'tree')
      else selection.toggle(row.item.id)
      break
    case 'F2':
      event.preventDefault()
      startRename(row.item)
      break
    case 'Delete':
      event.preventDefault()
      trashFrom(row)
      break
  }
}

function renameInput() {
  return listEl.value?.querySelector<HTMLInputElement>('input[data-rename]')
}

function startRename(item: LibraryItem, fromMenu = false) {
  menuClosing = fromMenu
  renamingId.value = item.id
  renameExpected = item.title
  renameDraft.value = item.title
  // A menu takes focus straight back until it has closed, which is at the end of this task.
  if (fromMenu) setTimeout(focusRename)
  else void nextTick(focusRename)
}

function focusRename() {
  const input = renameInput()
  if (input === document.activeElement) return
  input?.focus()
  input?.select()
}

/** A menu that has faded out returns focus to its row, where Delete would trash the item being renamed. */
function onMenuGone(event: Event) {
  if (menuClosing) event.preventDefault()
  menuClosing = false
  // Moving the pointer over the fading menu can take focus away again.
  focusRename()
}

async function commitRename() {
  const id = renamingId.value
  if (!id) return
  renamingId.value = null
  const item = library.get(id)
  if (item && renameDraft.value.trim() && renameDraft.value !== renameExpected) {
    await actions.rename(id, renameDraft.value, renameExpected)
  }
  void focusRow(id)
}

function cancelRename() {
  const id = renamingId.value
  renamingId.value = null
  void focusRow(id)
}

/** The browser removes focus from a row while it is moved. That does not end a rename. */
let redrawing = false

function onRenameBlur() {
  if (!redrawing && !menuClosing) void commitRename()
}

// A move or an update from another tab can redraw the row the user is working in. Runs
// before the redraw and puts focus back after it.
watch(rows, async () => {
  if (redrawing) return
  const focused = document.activeElement
  const hadFocus = focused instanceof HTMLElement && !!listEl.value?.contains(focused)
  const id = renamingId.value
  if (id && (!library.get(id) || isHidden(library.index, id))) {
    // The item is gone or in the Trash, so there is nothing left to name.
    renamingId.value = null
    if (hadFocus) void focusRow(tabbableId.value)
    return
  }
  // The item may have moved into a closed folder.
  if (id && !rows.value.some((row) => row.item.id === id)) library.reveal(id)
  if (!hadFocus) return

  const input = renameInput()
  const caret = input && input === focused ? [input.selectionStart, input.selectionEnd] : null
  redrawing = true
  await nextTick()
  if (caret && id && !renameInput()) {
    scrollToRow(id)
    // The scroll event comes later, but the row is needed now.
    scrollTop.value = listEl.value?.scrollTop ?? 0
    await nextTick()
  }
  redrawing = false
  if (document.activeElement !== document.body) {
    // Something else took focus, for example a dialog. That ends a rename as usual.
    if (caret && document.activeElement !== renameInput()) void commitRename()
    return
  }
  if (!caret) return focused.focus({ preventScroll: true })
  renameInput()?.focus()
  renameInput()?.setSelectionRange(caret[0]!, caret[1]!)
})

const { dragId, drop, onDragStart, onDragOver, onDragLeave, onDrop, onDragEnd } =
  useTreeDragAndDrop()

watch(
  () => workspace.activeId,
  (id) => {
    if (id) focusedId.value = id
  },
)
</script>

<template>
  <ContextMenu>
    <ContextMenuTrigger as-child>
      <div
        ref="listEl"
        class="tree-scroll"
        role="tree"
        aria-label="Library"
        aria-multiselectable="true"
        :data-selecting="selecting || undefined"
        :aria-busy="library.status === 'loading'"
        @scroll.passive="onScroll"
        @keydown="onTreeKey"
      >
        <div v-if="library.status === 'loading'" class="space-y-1 px-2 py-1" aria-hidden="true">
          <div v-for="n in 8" :key="n" class="flex h-[30px] items-center gap-2 px-2">
            <span class="size-4 rounded-sm bg-sidebar-accent/70" />
            <span
              class="h-3 rounded-sm bg-sidebar-accent/70"
              :style="{ width: `${40 + ((n * 37) % 45)}%` }"
            />
          </div>
        </div>
        <template v-else>
          <div :style="{ height: `${windowRows.padTop}px` }" aria-hidden="true" />
          <div
            v-for="row in windowRows.rows"
            :key="row.item.id"
            role="treeitem"
            class="tree-row group/row"
            :data-row-id="row.item.id"
            :data-active="workspace.activeId === row.item.id || undefined"
            :data-selected="selection.has(row.item.id) || undefined"
            :data-drop="drop?.id === row.item.id ? (drop.valid ? drop.zone : 'invalid') : undefined"
            :data-dragging="dragId === row.item.id || undefined"
            :aria-level="row.depth + 1"
            :aria-expanded="row.hasChildren ? row.expanded : undefined"
            :aria-selected="selection.has(row.item.id)"
            :aria-current="workspace.activeId === row.item.id ? 'page' : undefined"
            :aria-label="`${row.item.title}, ${itemLabel(row.item)}${row.item.favorite ? ', favourite' : ''}`"
            :tabindex="tabbableId === row.item.id ? 0 : -1"
            :draggable="renamingId !== row.item.id"
            :style="{ paddingLeft: `${0.375 + row.depth * 0.875}rem` }"
            @click="onRowClick($event, row)"
            @keydown="onKey($event, row)"
            @focus="focusedId = row.item.id"
            @contextmenu="contextItem = row.item"
            @dragstart="onDragStart($event, row)"
            @dragover="onDragOver($event, row)"
            @dragleave="onDragLeave(row)"
            @drop="onDrop($event, row)"
            @dragend="onDragEnd"
          >
            <button
              v-if="row.hasChildren"
              type="button"
              class="tree-chevron"
              tabindex="-1"
              :aria-label="row.expanded ? 'Collapse' : 'Expand'"
              @click.stop="toggle(row)"
            >
              <ChevronRight
                class="size-3.5"
                :class="{ 'rotate-90': row.expanded }"
                aria-hidden="true"
              />
            </button>
            <span v-else class="w-5 flex-none" aria-hidden="true" />
            <!-- The checkbox and the icon share one slot, so selecting never shifts the row. -->
            <span class="tree-slot">
              <ItemIcon
                class="tree-icon"
                :kind="row.item.kind"
                :item="row.item"
                :open="row.expanded"
              />
              <SelectCheckbox
                class="tree-check"
                tabindex="-1"
                :checked="selection.has(row.item.id)"
                :aria-label="`Select ${row.item.title}`"
                @click.stop="onCheck($event, row)"
              />
            </span>
            <input
              v-if="renamingId === row.item.id"
              v-model="renameDraft"
              data-rename
              class="tree-rename"
              aria-label="New name"
              maxlength="200"
              @click.stop
              @keydown.enter.prevent="commitRename"
              @keydown.escape.prevent="cancelRename"
              @blur="onRenameBlur"
            />
            <span v-else class="tree-title">{{ row.item.title }}</span>
            <Star v-if="row.item.favorite" class="tree-fav" aria-hidden="true" />
            <DropdownMenu>
              <DropdownMenuTrigger as-child>
                <button
                  type="button"
                  class="tree-more"
                  tabindex="-1"
                  :aria-label="`More actions for ${row.item.title}`"
                  @click.stop
                  @keydown.stop
                >
                  <MoreHorizontal class="size-4" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                side="right"
                class="w-52"
                @close-auto-focus="onMenuGone"
              >
                <ActionMenuItems :actions="menuFor(row.item)" variant="dropdown" />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div :style="{ height: `${windowRows.padBottom}px` }" aria-hidden="true" />
          <p
            v-if="!rows.length && terms.length"
            class="px-4 py-6 text-center text-xs text-sidebar-muted"
          >
            Nothing matches “{{ query }}”.
          </p>
        </template>
      </div>
    </ContextMenuTrigger>
    <ContextMenuContent v-if="contextItem" class="w-52" @close-auto-focus="onMenuGone">
      <ActionMenuItems :actions="menuFor(contextItem)" variant="context" />
    </ContextMenuContent>
  </ContextMenu>
</template>

<style scoped>
.tree-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0.125rem 0.375rem 0.75rem;
}
.tree-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.25rem;
  height: 30px;
  padding-right: 0.25rem;
  border-radius: calc(var(--radius) - 1px);
  font-size: 0.8125rem;
  color: var(--sidebar-foreground);
  cursor: default;
  user-select: none;
  transition: background-color var(--dur-fast) var(--ease-out);
}
.tree-row:hover {
  background: color-mix(in srgb, var(--sidebar-accent) 55%, transparent);
}
.tree-row[data-active] {
  background: var(--sidebar-accent);
  font-weight: 500;
}
.tree-row:focus-visible {
  outline: 2px solid var(--sidebar-ring);
  outline-offset: -2px;
}
.tree-row[data-dragging] {
  opacity: 0.45;
}
.tree-row[data-drop='inside'] {
  background: var(--selected);
  outline: 1px dashed var(--primary);
  outline-offset: -1px;
}
.tree-row[data-drop='before']::after,
.tree-row[data-drop='after']::after {
  content: '';
  position: absolute;
  left: 1.5rem;
  right: 0.25rem;
  height: 2px;
  background: var(--primary);
  border-radius: 2px;
}
.tree-row[data-drop='before']::after {
  top: -1px;
}
.tree-row[data-drop='after']::after {
  bottom: -1px;
}
.tree-row[data-drop='invalid'] {
  cursor: no-drop;
}
.tree-chevron {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 1.25rem;
  height: 1.25rem;
  border-radius: 3px;
  color: var(--sidebar-muted);
}
.tree-chevron svg {
  transition: transform var(--dur) var(--ease-out);
}
.tree-chevron:hover {
  background: var(--hover);
}
.tree-title {
  flex: 1;
  min-width: 0;
  margin-left: 0.25rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tree-rename {
  flex: 1;
  min-width: 0;
  height: 1.5rem;
  margin-left: 0.25rem;
  padding: 0 0.3rem;
  border: 1px solid var(--ring);
  border-radius: 3px;
  background: var(--paper);
  font: inherit;
  outline: none;
}
/* Selected rows: a leading bar and a tint, distinct from the active row's weight. */
.tree-row[data-selected] {
  background: var(--selection);
  box-shadow: inset 2px 0 0 var(--primary);
}
.tree-row[data-selected][data-active] {
  background: var(--sidebar-accent);
}
.tree-slot {
  position: relative;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
}
.tree-slot :deep(.tree-check) {
  position: absolute;
  opacity: 0;
}
/* With a fine pointer the checkbox replaces the icon on hover, focus or while selecting.
   :deep() because the checkbox and icon components render their own roots. */
.tree-row:hover .tree-slot :deep(.tree-check),
.tree-row:focus-visible .tree-slot :deep(.tree-check),
.tree-scroll[data-selecting] .tree-slot :deep(.tree-check) {
  opacity: 1;
}
.tree-row:hover .tree-slot :deep(.tree-icon),
.tree-row:focus-visible .tree-slot :deep(.tree-icon),
.tree-scroll[data-selecting] .tree-slot :deep(.tree-icon) {
  opacity: 0;
}
@media (hover: none) {
  .tree-slot :deep(.tree-check) {
    opacity: 1;
  }
  .tree-slot :deep(.tree-icon) {
    opacity: 0;
  }
}
.tree-fav {
  flex: none;
  width: 0.8rem;
  height: 0.8rem;
  color: var(--rosewood);
  fill: var(--rosewood);
}
.tree-more {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: 3px;
  color: var(--sidebar-muted);
  opacity: 0;
}
.tree-row:hover .tree-more,
.tree-row:focus-within .tree-more,
.tree-more[data-state='open'] {
  opacity: 1;
}
.tree-more:hover {
  background: var(--hover);
  color: var(--sidebar-foreground);
}
@media (pointer: coarse) {
  .tree-row {
    height: 40px;
  }
  .tree-more {
    opacity: 1;
    width: 2rem;
    height: 2rem;
  }
}
</style>

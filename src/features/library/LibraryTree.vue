<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { ChevronRight, MoreHorizontal, Star } from '@lucide/vue'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useLibraryStore } from './libraryStore'
import { useWorkspaceStore } from '../workspace/workspaceStore'
import { useLibraryActions } from './useLibraryActions'
import { useItemActions } from './itemActions'
import {
  flattenTree,
  matchesQuery,
  normalizeQuery,
  canContain,
  moveError,
  ancestors,
  type FlatRow,
} from './tree'
import { isDocumentKind, itemLabel, type LibraryItem } from './types'
import ItemIcon from './ItemIcon.vue'
import ActionMenuItems from './ActionMenuItems.vue'

const props = defineProps<{ query: string }>()
const emit = defineEmits<{ move: [item: LibraryItem]; tags: [item: LibraryItem] }>()

const library = useLibraryStore()
const workspace = useWorkspaceStore()
const actions = useLibraryActions()

const coarse = useMediaQuery('(pointer: coarse)')
const rowH = computed(() => (coarse.value ? 40 : 30))
const terms = computed(() => normalizeQuery(props.query))

/** Rows to show: the expanded tree, or every match with its ancestors when searching. */
const rows = computed<FlatRow[]>(() => {
  if (!terms.value.length) return flattenTree(library.index, library.expanded)
  const matches = library.visibleItems.filter((item) => matchesQuery(item, terms.value))
  const include = new Set<string>()
  for (const item of matches) {
    include.add(item.id)
    for (const ancestor of ancestors(library.index, item.id)) include.add(ancestor.id)
  }
  const all = flattenTree(library.index, new Set(include))
  return all.filter((row) => include.has(row.item.id))
})

const focusedId = ref<string | null>(null)
const renamingId = ref<string | null>(null)
const renameDraft = ref('')
let renameExpected = ''
const contextItem = shallowRef<LibraryItem | null>(null)
const listEl = ref<HTMLElement>()

const tabbableId = computed(() => {
  if (focusedId.value && rows.value.some((row) => row.item.id === focusedId.value))
    return focusedId.value
  if (workspace.activeId && rows.value.some((row) => row.item.id === workspace.activeId))
    return workspace.activeId
  return rows.value[0]?.item.id ?? null
})

const menuFor = useItemActions({
  rename: (item) => startRename(item),
  move: (item) => emit('move', item),
  tags: (item) => emit('tags', item),
})

// ---- Virtualisation (only for large libraries) -------------------------------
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

// ---- Interaction --------------------------------------------------------------
function activate(row: FlatRow) {
  focusedId.value = row.item.id
  if (isDocumentKind(row.item.kind)) void workspace.openDocument(row.item.id)
  if (row.hasChildren && !isDocumentKind(row.item.kind))
    library.setExpanded(row.item.id, !row.expanded)
}

function toggle(row: FlatRow) {
  library.setExpanded(row.item.id, !row.expanded)
}

async function focusRow(id: string | null | undefined) {
  if (!id) return
  focusedId.value = id
  const index = rows.value.findIndex((row) => row.item.id === id)
  if (virtual.value && listEl.value && index >= 0) {
    const top = index * rowH.value
    if (top < listEl.value.scrollTop) listEl.value.scrollTop = top
    else if (top + rowH.value > listEl.value.scrollTop + listEl.value.clientHeight) {
      listEl.value.scrollTop = top - listEl.value.clientHeight + rowH.value
    }
  }
  await nextTick()
  listEl.value?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"]`)?.focus()
}

function onKey(event: KeyboardEvent, row: FlatRow) {
  if (renamingId.value) return
  const index = rows.value.findIndex((r) => r.item.id === row.item.id)
  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault()
      void focusRow(rows.value[index + 1]?.item.id)
      break
    case 'ArrowUp':
      event.preventDefault()
      void focusRow(rows.value[index - 1]?.item.id)
      break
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
    case ' ':
      event.preventDefault()
      activate(row)
      break
    case 'F2':
      event.preventDefault()
      startRename(row.item)
      break
    case 'Delete':
      event.preventDefault()
      void actions.trash(row.item.id)
      break
  }
}

function startRename(item: LibraryItem) {
  renamingId.value = item.id
  renameExpected = item.title
  renameDraft.value = item.title
  void nextTick(() => {
    const input = listEl.value?.querySelector<HTMLInputElement>('input[data-rename]')
    input?.focus()
    input?.select()
  })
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

// ---- Drag and drop -------------------------------------------------------------
const dragId = ref<string | null>(null)
const drop = ref<{ id: string; zone: 'before' | 'inside' | 'after'; valid: boolean } | null>(null)

function onDragStart(event: DragEvent, row: FlatRow) {
  dragId.value = row.item.id
  event.dataTransfer?.setData('application/x-paperleaf-item', row.item.id)
  event.dataTransfer?.setData('text/plain', row.item.title)
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
}

function zoneFor(event: DragEvent, row: FlatRow): 'before' | 'inside' | 'after' {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const y = (event.clientY - rect.top) / rect.height
  const canInside = dragId.value
    ? canContain(row.item.kind, library.get(dragId.value)!.kind)
    : false
  if (canInside && y > 0.28 && y < 0.72) return 'inside'
  return y < 0.5 ? 'before' : 'after'
}

function onDragOver(event: DragEvent, row: FlatRow) {
  if (!dragId.value || dragId.value === row.item.id) return
  const zone = zoneFor(event, row)
  const parent = zone === 'inside' ? row.item.id : row.item.parentId
  const valid = !moveError(library.index, dragId.value, parent)
  drop.value = { id: row.item.id, zone, valid }
  if (valid) {
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  }
}

async function onDrop(event: DragEvent, row: FlatRow) {
  event.preventDefault()
  const id = dragId.value
  const target = drop.value
  dragId.value = null
  drop.value = null
  if (!id || !target?.valid) return
  if (target.zone === 'inside') {
    await actions.move(id, row.item.id)
    return
  }
  const siblings = library.children(row.item.parentId).filter((s) => s.id !== id)
  const index = siblings.findIndex((s) => s.id === row.item.id)
  await actions.move(id, row.item.parentId, target.zone === 'before' ? index : index + 1)
}

function onDragEnd() {
  dragId.value = null
  drop.value = null
}

watch(
  () => workspace.activeId,
  (id) => {
    if (id) focusedId.value = id
  },
)

defineExpose({ startRename, focusRow })
</script>

<template>
  <ContextMenu>
    <ContextMenuTrigger as-child>
      <div
        ref="listEl"
        class="tree-scroll"
        role="tree"
        aria-label="Library"
        :aria-busy="library.status === 'loading'"
        @scroll.passive="onScroll"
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
            :data-drop="drop?.id === row.item.id ? (drop.valid ? drop.zone : 'invalid') : undefined"
            :data-dragging="dragId === row.item.id || undefined"
            :aria-level="row.depth + 1"
            :aria-expanded="row.hasChildren ? row.expanded : undefined"
            :aria-selected="workspace.activeId === row.item.id"
            :aria-label="`${row.item.title}, ${itemLabel(row.item)}${row.item.favorite ? ', favourite' : ''}`"
            :tabindex="tabbableId === row.item.id ? 0 : -1"
            :draggable="renamingId !== row.item.id"
            :style="{ paddingLeft: `${0.375 + row.depth * 0.875}rem` }"
            @click="activate(row)"
            @keydown="onKey($event, row)"
            @focus="focusedId = row.item.id"
            @contextmenu="contextItem = row.item"
            @dragstart="onDragStart($event, row)"
            @dragover="onDragOver($event, row)"
            @dragleave="drop?.id === row.item.id && (drop = null)"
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
            <ItemIcon :kind="row.item.kind" :item="row.item" :open="row.expanded" />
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
              @blur="commitRename"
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
              <DropdownMenuContent align="start" side="right" class="w-52">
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
    <ContextMenuContent v-if="contextItem" class="w-52">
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

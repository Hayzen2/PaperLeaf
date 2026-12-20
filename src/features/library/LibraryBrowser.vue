<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useEventListener } from '@vueuse/core'
import {
  ChevronRight,
  LayoutGrid,
  List,
  Plus,
  Star,
  FolderPlus,
  NotebookText,
  FileText,
  Download,
  Trash2,
  X,
} from '@lucide/vue'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { formatRelative, pluralize } from '@/lib/format'
import { useLibraryStore } from './libraryStore'
import { useWorkspaceStore } from '../workspace/workspaceStore'
import { useLibraryActions } from './useLibraryActions'
import { useItemActions } from './itemActions'
import { ancestors } from './tree'
import { isDocumentKind, itemLabel, type LibraryItem } from './types'
import ItemIcon from './ItemIcon.vue'
import CreateMenuContent from './CreateMenuContent.vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Checkbox } from '@/components/ui/checkbox'
import { useExport, type ExportFormat } from '../export/useExport'
import ActionMenuItems from './ActionMenuItems.vue'
import MoveDialog from './MoveDialog.vue'
import TagsDialog from './TagsDialog.vue'

const library = useLibraryStore()
const workspace = useWorkspaceStore()
const actions = useLibraryActions()

const folderId = ref<string | null>(null)
const folder = computed(() => library.get(folderId.value) ?? null)
const crumbs = computed(() =>
  folder.value ? [...ancestors(library.index, folder.value.id), folder.value] : [],
)
const items = computed(() => library.children(folderId.value))
const contextItem = ref<LibraryItem | null>(null)
const moveOpen = ref(false)
const tagsOpen = ref(false)
const renameTarget = ref<LibraryItem | null>(null)

const menuFor = useItemActions({
  rename: (item) => {
    const title = window.prompt('Rename', item.title)
    if (title !== null) void actions.rename(item.id, title)
    renameTarget.value = null
  },
  move: (item) => {
    contextItem.value = item
    moveOpen.value = true
  },
  tags: (item) => {
    contextItem.value = item
    tagsOpen.value = true
  },
})

// ---- Selection ---------------------------------------------------------------------
// Checkboxes, Ctrl/Cmd+click and Shift+click select items in the open folder for
// export or Trash. A plain click still opens the item.
const selected = ref<ReadonlySet<string>>(new Set())
const anchorId = ref<string | null>(null)
const selectedItems = computed(() => items.value.filter((item) => selected.value.has(item.id)))
const allSelected = computed(
  () => items.value.length > 0 && selectedItems.value.length === items.value.length,
)
const selectAllState = computed(() =>
  allSelected.value ? true : selectedItems.value.length ? 'indeterminate' : false,
)

function clearSelection() {
  selected.value = new Set()
  anchorId.value = null
}

function toggleAll() {
  selected.value = allSelected.value ? new Set() : new Set(items.value.map((item) => item.id))
}

/** Toggles one item, or with Shift selects the range from the last toggled item. */
function select(item: LibraryItem, range = false) {
  const next = new Set(selected.value)
  const anchor =
    range && anchorId.value ? items.value.findIndex((i) => i.id === anchorId.value) : -1
  if (anchor >= 0) {
    const end = items.value.findIndex((i) => i.id === item.id)
    const [from, to] = anchor < end ? [anchor, end] : [end, anchor]
    for (const i of items.value.slice(from, to + 1)) next.add(i.id)
  } else {
    if (next.has(item.id)) next.delete(item.id)
    else next.add(item.id)
    anchorId.value = item.id
  }
  selected.value = next
}

// Selection belongs to the open folder; drop items that left it.
watch(folderId, clearSelection)
watch(items, (list) => {
  const ids = new Set(list.map((item) => item.id))
  if ([...selected.value].some((id) => !ids.has(id))) {
    selected.value = new Set([...selected.value].filter((id) => ids.has(id)))
  }
})

const runExport = useExport()
function exportSelection(format: ExportFormat) {
  void runExport(
    format,
    selectedItems.value.map((item) => item.id),
  )
}

async function trashSelection() {
  if (await actions.trashMany(selectedItems.value.map((item) => item.id))) clearSelection()
}

// Esc clears the selection wherever focus is, unless a menu or dialog takes it.
useEventListener(document, 'keydown', (event: KeyboardEvent) => {
  if (event.key !== 'Escape' || !selected.value.size) return
  const target = event.target as Element | null
  if (target?.closest('[role="menu"], [role="dialog"], [role="alertdialog"], input, textarea'))
    return
  clearSelection()
})

function open(item: LibraryItem, event?: MouseEvent) {
  if (event && (event.ctrlKey || event.metaKey || event.shiftKey)) {
    select(item, event.shiftKey)
    return
  }
  if (isDocumentKind(item.kind)) void workspace.openDocument(item.id)
  else folderId.value = item.id
}

function childCount(item: LibraryItem) {
  return library.children(item.id).length
}

const createKinds = computed(() => actions.newEntries(folder.value ?? null))
</script>

<template>
  <section
    class="browser"
    :class="{ selecting: selected.size > 0 }"
    aria-labelledby="browser-heading"
  >
    <h1 id="browser-heading" class="sr-only">{{ folder?.title ?? 'Library' }}</h1>
    <header v-if="selected.size" class="browser-head" role="toolbar" aria-label="Selection">
      <Checkbox
        :model-value="selectAllState"
        aria-label="Select all"
        class="ml-1"
        @click="toggleAll"
      />
      <p class="min-w-0 flex-1 truncate text-sm font-medium" aria-live="polite">
        {{ pluralize(selected.size, 'item') }} selected
      </p>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <button type="button" class="btn-quiet h-8 px-2.5">
            <Download class="size-4" aria-hidden="true" /> Export
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-44">
          <DropdownMenuItem @select="exportSelection('pdf')">PDF…</DropdownMenuItem>
          <DropdownMenuItem @select="exportSelection('epub')">EPUB</DropdownMenuItem>
          <DropdownMenuItem @select="exportSelection('markdown')">Markdown</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <button type="button" class="btn-quiet h-8 px-2.5" @click="trashSelection">
        <Trash2 class="size-4" aria-hidden="true" />
        <span class="max-sm:sr-only">Move to Trash</span>
      </button>
      <button
        type="button"
        class="btn-quiet size-8 justify-center p-0"
        aria-label="Clear selection"
        title="Clear selection (Esc)"
        @click="clearSelection"
      >
        <X class="size-4" aria-hidden="true" />
      </button>
    </header>
    <header v-else class="browser-head">
      <nav aria-label="Location" class="min-w-0 flex-1">
        <ol class="flex min-w-0 items-center gap-1 text-sm">
          <li>
            <button
              id="browser-title"
              type="button"
              class="crumb font-semibold"
              :aria-current="!folder ? 'page' : undefined"
              @click="folderId = null"
            >
              Library
            </button>
          </li>
          <li v-for="crumb in crumbs" :key="crumb.id" class="flex min-w-0 items-center gap-1">
            <ChevronRight class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <button
              type="button"
              class="crumb truncate"
              :aria-current="crumb.id === folderId ? 'page' : undefined"
              @click="folderId = crumb.id"
            >
              {{ crumb.title }}
            </button>
          </li>
        </ol>
      </nav>
      <DropdownMenu v-if="createKinds.length">
        <DropdownMenuTrigger as-child>
          <button
            type="button"
            class="btn-quiet mr-2 size-9 justify-center p-0"
            aria-label="Create in library"
            title="Create"
          >
            <Plus class="size-4" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <CreateMenuContent align="end" :folder-id="folder?.id ?? null" />
      </DropdownMenu>
      <div class="view-toggle" role="radiogroup" aria-label="View">
        <button
          type="button"
          role="radio"
          :aria-checked="library.view === 'list'"
          aria-label="List view"
          @click="library.setView('list')"
        >
          <List class="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          role="radio"
          :aria-checked="library.view === 'grid'"
          aria-label="Grid view"
          @click="library.setView('grid')"
        >
          <LayoutGrid class="size-4" aria-hidden="true" />
        </button>
      </div>
    </header>

    <div class="browser-body scroll-stable">
      <div v-if="library.status === 'loading'" class="browser-grid" aria-hidden="true">
        <div v-for="n in 8" :key="n" class="tile">
          <div class="tile-sheet animate-pulse" />
          <div class="mt-2 h-3 w-3/4 rounded-sm bg-hover" />
        </div>
      </div>

      <div v-else-if="!items.length" class="browser-empty">
        <template v-if="!folder">
          <h2 class="text-base font-semibold">Your library is empty</h2>
          <p class="mt-1 max-w-sm text-sm text-muted-foreground">
            Start with a note for quick writing, or a notebook for course work and manuscripts.
            Either can be typed, handwritten or mixed.
          </p>
          <div class="mt-4 flex flex-wrap justify-center gap-2">
            <button type="button" class="btn-primary h-9 px-3" @click="actions.startCreate('note')">
              <FileText class="size-4" aria-hidden="true" /> New note
            </button>
            <button
              type="button"
              class="btn-quiet h-9 px-3"
              @click="actions.startCreate('notebook')"
            >
              <NotebookText class="size-4" aria-hidden="true" /> New notebook
            </button>
            <button type="button" class="btn-quiet h-9 px-3" @click="actions.startCreate('folder')">
              <FolderPlus class="size-4" aria-hidden="true" /> New folder
            </button>
          </div>
        </template>
        <template v-else>
          <p class="text-sm text-muted-foreground">“{{ folder.title }}” is empty.</p>
          <div class="mt-3 flex flex-wrap justify-center gap-2">
            <button
              v-for="entry in createKinds"
              :key="entry.id"
              type="button"
              class="btn-quiet h-8 px-3"
              @click="actions.startCreate(entry.kind, folder.id, { surface: entry.surface })"
            >
              <Plus class="size-3.5" aria-hidden="true" /> {{ entry.label }}
            </button>
          </div>
        </template>
      </div>

      <ContextMenu v-else>
        <ContextMenuTrigger as-child>
          <div>
            <ul v-if="library.view === 'grid'" class="browser-grid" role="list">
              <li
                v-for="item in items"
                :key="item.id"
                class="tile-cell"
                :data-selected="selected.has(item.id) || undefined"
                @contextmenu="contextItem = item"
              >
                <Checkbox
                  :model-value="selected.has(item.id)"
                  :aria-label="`Select ${item.title}`"
                  class="select-box tile-select"
                  @click="select(item, $event.shiftKey)"
                />
                <button type="button" class="tile" @click="open(item, $event)">
                  <span class="tile-sheet" :data-kind="item.kind">
                    <template v-if="isDocumentKind(item.kind)">
                      <span class="tile-title">{{ item.title }}</span>
                      <span class="tile-excerpt">{{ item.excerpt || 'Empty document' }}</span>
                    </template>
                    <span v-else class="tile-container">
                      <ItemIcon :kind="item.kind" :item="item" class="size-6!" />
                      <span class="text-2xs text-muted-foreground">{{
                        pluralize(childCount(item), 'item')
                      }}</span>
                    </span>
                    <Star v-if="item.favorite" class="tile-star" aria-label="Favourite" />
                  </span>
                  <span class="tile-label">
                    <span class="block truncate text-[0.8125rem] font-medium">{{
                      item.title
                    }}</span>
                    <span class="block truncate text-2xs text-muted-foreground">
                      {{ itemLabel(item) }} · {{ formatRelative(item.updatedAt) }}
                    </span>
                  </span>
                </button>
              </li>
            </ul>
            <table v-else class="browser-table">
              <thead>
                <tr>
                  <th scope="col" class="select-col">
                    <Checkbox
                      :model-value="selectAllState"
                      aria-label="Select all"
                      class="select-box"
                      @click="toggleAll"
                    />
                  </th>
                  <th scope="col">Name</th>
                  <th scope="col" class="max-sm:hidden">Kind</th>
                  <th scope="col" class="max-md:hidden">Words</th>
                  <th scope="col">Modified</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="item in items"
                  :key="item.id"
                  :data-selected="selected.has(item.id) || undefined"
                  @contextmenu="contextItem = item"
                >
                  <td class="select-col">
                    <Checkbox
                      :model-value="selected.has(item.id)"
                      :aria-label="`Select ${item.title}`"
                      class="select-box"
                      @click="select(item, $event.shiftKey)"
                    />
                  </td>
                  <td>
                    <button type="button" class="row-link" @click="open(item, $event)">
                      <ItemIcon :kind="item.kind" :item="item" />
                      <span class="truncate">{{ item.title }}</span>
                      <Star
                        v-if="item.favorite"
                        class="size-3 shrink-0 fill-rosewood text-rosewood"
                        aria-label="Favourite"
                      />
                    </button>
                  </td>
                  <td class="text-muted-foreground max-sm:hidden">{{ itemLabel(item) }}</td>
                  <td class="tabular-nums text-muted-foreground max-md:hidden">
                    {{
                      isDocumentKind(item.kind)
                        ? (item.words ?? 0).toLocaleString('en')
                        : pluralize(childCount(item), 'item')
                    }}
                  </td>
                  <td class="whitespace-nowrap text-muted-foreground">
                    {{ formatRelative(item.updatedAt) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent v-if="contextItem" class="w-52">
          <ActionMenuItems :actions="menuFor(contextItem)" variant="context" />
        </ContextMenuContent>
      </ContextMenu>
    </div>
    <MoveDialog v-model:open="moveOpen" :item="contextItem" />
    <TagsDialog v-model:open="tagsOpen" :item="contextItem" />
  </section>
</template>

<style scoped>
.browser {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--desk);
}
.browser-head {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  height: var(--toolbar-h);
  padding: 0 0.75rem 0 1rem;
  border-bottom: 1px solid var(--border);
  background: var(--paper);
}
.crumb {
  padding: 0.15rem 0.3rem;
  border-radius: 3px;
  min-width: 0;
}
.crumb:hover {
  background: var(--hover);
}
.view-toggle {
  display: inline-flex;
  padding: 2px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
.view-toggle button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.5rem;
  border-radius: 3px;
  color: var(--muted-foreground);
}
.view-toggle button[aria-checked='true'] {
  background: var(--selected);
  color: var(--primary);
}
.browser-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 1.25rem;
}
.browser-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr));
  gap: 1.25rem 1rem;
}
.tile {
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 0.5rem;
  text-align: left;
  border-radius: var(--radius);
}
.tile-sheet {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  aspect-ratio: 210 / 297;
  padding: 0.75rem 0.7rem;
  overflow: hidden;
  background: var(--paper);
  border: 1px solid var(--border);
  border-radius: 2px;
  transition:
    border-color var(--dur-fast) var(--ease-out),
    transform var(--dur) var(--ease-out);
}
.tile:hover .tile-sheet {
  border-color: var(--border-strong);
  transform: translateY(-1px);
}
.tile-sheet[data-kind='notebook'],
.tile-sheet[data-kind='folder'] {
  background: var(--sidebar);
}
.tile-title {
  font: 600 0.75rem/1.25 var(--font-page);
}
.tile-excerpt {
  font: 400 0.5625rem/1.45 var(--font-page);
  color: var(--muted-foreground);
  display: -webkit-box;
  -webkit-line-clamp: 11;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.tile-container {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
}
.tile-star {
  position: absolute;
  top: 0.4rem;
  right: 0.4rem;
  width: 0.75rem;
  height: 0.75rem;
  color: var(--rosewood);
  fill: var(--rosewood);
}
.tile-label {
  min-width: 0;
  padding: 0 0.125rem;
}
.browser-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.8125rem;
  background: var(--paper);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
.browser-table th {
  height: 2rem;
  padding: 0 0.75rem;
  text-align: left;
  font-size: 0.6875rem;
  font-weight: 600;
  color: var(--muted-foreground);
  border-bottom: 1px solid var(--border);
}
.browser-table td {
  height: 2.25rem;
  padding: 0 0.75rem;
  border-bottom: 1px solid var(--border);
  max-width: 0;
}
.browser-table td:nth-child(2) {
  width: 55%;
}
.browser-table tr:last-child td {
  border-bottom: 0;
}
.browser-table tbody tr:hover {
  background: var(--hover);
}
.row-link {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  text-align: left;
}
.tile-cell {
  position: relative;
}
.tile-select {
  position: absolute;
  top: 0.45rem;
  left: 0.45rem;
  z-index: 1;
  background: var(--paper);
}
.tile-cell[data-selected] .tile-sheet {
  border-color: var(--primary);
  box-shadow: 0 0 0 1px var(--primary);
}
.select-col {
  width: 2.25rem;
  padding-right: 0 !important;
}
.browser-table td.select-col {
  max-width: none;
}
.browser-table tbody tr[data-selected] {
  background: var(--selected);
}
/* Checkboxes appear on hover or focus, and stay while anything is selected. */
.select-box {
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease-out);
}
.tile-cell:hover .select-box,
.browser-table tr:hover .select-box,
.select-box:focus-visible,
.select-box[data-state='checked'],
.select-box[data-state='indeterminate'],
.selecting .select-box {
  opacity: 1;
}
@media (hover: none) {
  .select-box {
    opacity: 1;
  }
}
.browser-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 60%;
  padding: 2rem 1rem;
  text-align: center;
}
@media (max-width: 480px) {
  .browser-body {
    padding: 0.75rem;
  }
  .browser-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>

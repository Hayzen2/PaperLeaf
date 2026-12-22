<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import { ChevronRight, LayoutGrid, List, Plus, Star } from '@lucide/vue'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { formatRelative, pluralize } from '@/lib/format'
import { useLibraryStore } from '../state/libraryStore'
import SelectCheckbox from './SelectCheckbox.vue'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import { useLibraryActions } from '../composables/useLibraryActions'
import { useItemActions } from '../composables/useItemActions'
import { useSelectionStore } from '../selection/selectionStore'
import { ancestors } from '../libraryTree'
import { isDocumentKind, itemLabel, type LibraryItem } from '../types'
import ItemIcon from './ItemIcon.vue'
import CreateMenuContent from './CreateMenuContent.vue'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import ActionMenuItems from './ActionMenuItems.vue'
import LibraryEmptyState from './LibraryEmptyState.vue'
import SelectionToolbar from './SelectionToolbar.vue'
import { useBrowserRows } from '../composables/useBrowserRows'

const library = useLibraryStore()
const workspace = useWorkspaceStore()
const actions = useLibraryActions()
const selection = useSelectionStore()

const folderId = ref<string | null>(null)
const folder = computed(() => library.get(folderId.value) ?? null)
const crumbs = computed(() =>
  folder.value ? [...ancestors(library.index, folder.value.id), folder.value] : [],
)
const items = computed(() => library.children(folderId.value))
const itemIds = computed(() => items.value.map((item) => item.id))
const contextItem = ref<LibraryItem | null>(null)

const menuFor = useItemActions({
  rename: (item) => {
    const title = window.prompt('Rename', item.title)
    if (title !== null) void actions.rename(item.id, title)
  },
})

onBeforeUnmount(
  selection.register('browser', { shown: () => itemIds.value, selectable: () => itemIds.value }),
)

const selectAllState = computed(() => selection.selectAllState('browser'))
function toggleAll() {
  if (selection.allSelected('browser')) selection.deselectShown('browser')
  else selection.selectAll('browser')
}

/** Toggles one item, or with Shift selects the range from the last toggled item. */
function select(item: LibraryItem, range = false) {
  if (range) selection.range(item.id, 'browser')
  else selection.toggle(item.id)
}

// Ctrl/Cmd+A selects everything in the open folder. Fields keep their own select-all.
function onBodyKey(event: KeyboardEvent) {
  if (event.key.toLowerCase() !== 'a' || !(event.ctrlKey || event.metaKey) || event.altKey) return
  const target = event.target as Element | null
  if (target?.closest('input, textarea, [contenteditable="true"]')) return
  event.preventDefault()
  selection.selectAll('browser')
}

// Hiding the toolbar would lose keyboard focus, so move it to the heading.
const heading = ref<HTMLButtonElement>()
watch(
  () => selection.count === 0,
  async (empty) => {
    if (!empty) return
    await nextTick()
    if (!document.activeElement || document.activeElement === document.body) heading.value?.focus()
  },
)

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

const bodyEl = ref<HTMLElement>()
const { shownItems, pads, gridGap, onScroll } = useBrowserRows(bodyEl, items)

// Tracking the width before the bar appears lets it choose its layout without measuring
// itself.
const sectionEl = ref<HTMLElement>()
const barWidth = ref(0)
useResizeObserver(sectionEl, ([entry]) => {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  barWidth.value = Math.max(0, entry!.contentRect.width - 1.75 * rem)
})
</script>

<template>
  <section
    ref="sectionEl"
    class="browser"
    :class="{ selecting: selection.count > 0 }"
    aria-labelledby="browser-heading"
  >
    <h1 id="browser-heading" class="sr-only">{{ folder?.title ?? 'Library' }}</h1>
    <header class="browser-head">
      <nav aria-label="Location" class="min-w-0 flex-1">
        <ol class="flex min-w-0 items-center gap-1 text-sm">
          <li>
            <button
              id="browser-title"
              ref="heading"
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

    <div
      ref="bodyEl"
      class="browser-body scroll-stable"
      @keydown="onBodyKey"
      @scroll.passive="onScroll"
    >
      <div v-if="library.status === 'loading'" class="browser-grid" aria-hidden="true">
        <div v-for="n in 8" :key="n" class="tile">
          <div class="tile-sheet animate-pulse" />
          <div class="mt-2 h-3 w-3/4 rounded-sm bg-hover" />
        </div>
      </div>

      <LibraryEmptyState v-else-if="!items.length" :folder="folder" :entries="createKinds" />

      <ContextMenu v-else>
        <ContextMenuTrigger as-child>
          <div>
            <ul v-if="library.view === 'grid'" class="browser-grid" role="list">
              <li
                v-if="pads.top"
                class="grid-spacer"
                aria-hidden="true"
                :style="{ height: `${pads.top - gridGap}px` }"
              />
              <li
                v-for="item in shownItems"
                :key="item.id"
                class="tile-cell"
                :data-selected="selection.has(item.id) || undefined"
                @contextmenu="contextItem = item"
              >
                <SelectCheckbox
                  :checked="selection.has(item.id)"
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
              <li
                v-if="pads.bottom"
                class="grid-spacer"
                aria-hidden="true"
                :style="{ height: `${pads.bottom - gridGap}px` }"
              />
            </ul>
            <table v-else class="browser-table">
              <thead>
                <tr>
                  <th scope="col" class="select-col">
                    <SelectCheckbox
                      :checked="selectAllState"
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
                <tr v-if="pads.top" class="spacer-row" aria-hidden="true">
                  <td colspan="5" :style="{ height: `${pads.top}px` }" />
                </tr>
                <tr
                  v-for="item in shownItems"
                  :key="item.id"
                  data-row
                  :data-selected="selection.has(item.id) || undefined"
                  @contextmenu="contextItem = item"
                >
                  <td class="select-col">
                    <SelectCheckbox
                      :checked="selection.has(item.id)"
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
                <tr v-if="pads.bottom" class="spacer-row" aria-hidden="true">
                  <td colspan="5" :style="{ height: `${pads.bottom}px` }" />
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
    <!-- The bar takes space from the scroll area only, so no item moves when it appears. -->
    <footer v-if="selection.count" class="browser-foot">
      <SelectionToolbar surface="browser" :width="barWidth" />
    </footer>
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
.browser-foot {
  display: flex;
  flex: none;
  align-items: center;
  height: var(--toolbar-h);
  padding: 0 0.75rem 0 1rem;
  border-top: 1px solid var(--border);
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
.browser-table tbody tr[data-row]:hover {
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
.grid-spacer {
  grid-column: 1 / -1;
}
.browser-table tr.spacer-row td {
  padding: 0;
  border: 0;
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
@media (max-width: 480px) {
  .browser-body {
    padding: 0.75rem;
  }
  .browser-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>

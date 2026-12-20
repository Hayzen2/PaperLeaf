<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import {
  Clock3,
  HardDrive,
  Library as LibraryIcon,
  Plus,
  RotateCcw,
  Search,
  Star,
  Tag,
  Trash2,
  X,
  LayoutGrid,
} from '@lucide/vue'
import { SidebarContent, SidebarFooter, SidebarHeader } from '@/components/ui/sidebar'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { formatBytes, formatRelative } from '@/lib/format'
import { estimateStorage } from '@/storage/db'
import { useDebounceFn } from '@vueuse/core'
import { useDocumentStore } from '../documents/documentStore'
import { useLibraryStore, type LibrarySection } from './libraryStore'
import { useWorkspaceStore } from '../workspace/workspaceStore'
import { useLibraryActions } from './useLibraryActions'
import { ancestors, matchesQuery, normalizeQuery } from './tree'
import { isDocumentKind, itemLabel, type LibraryItem } from './types'
import LibraryTree from './LibraryTree.vue'
import ItemIcon from './ItemIcon.vue'
import CreateMenuContent from './CreateMenuContent.vue'
import MoveDialog from './MoveDialog.vue'
import TagsDialog from './TagsDialog.vue'

const library = useLibraryStore()
const workspace = useWorkspaceStore()
const actions = useLibraryActions()

const sections: { id: LibrarySection; label: string; icon: unknown }[] = [
  { id: 'library', label: 'Library', icon: LibraryIcon },
  { id: 'recent', label: 'Recent', icon: Clock3 },
  { id: 'favorites', label: 'Favourites', icon: Star },
  { id: 'trash', label: 'Trash', icon: Trash2 },
]

const counts = computed<Record<LibrarySection, number>>(() => ({
  library: library.documents.length,
  recent: library.recent.length,
  favorites: library.favorites.length,
  trash: library.trash.length,
  tag: 0,
}))

const moveTarget = shallowRef<LibraryItem | null>(null)
const moveOpen = ref(false)
const tagsTarget = shallowRef<LibraryItem | null>(null)
const tagsOpen = ref(false)
const emptyTrashOpen = ref(false)
const searchEl = ref<HTMLInputElement>()
const usage = ref<string | null>(null)
const documentStore = useDocumentStore()

const terms = computed(() => normalizeQuery(library.query))
const flatList = computed(() => {
  const list =
    library.section === 'recent'
      ? library.recent
      : library.section === 'favorites'
        ? library.favorites
        : library.section === 'trash'
          ? library.trash
          : []
  return terms.value.length ? list.filter((item) => matchesQuery(item, terms.value)) : list
})

function pathOf(item: LibraryItem) {
  return ancestors(library.index, item.id)
    .map((a) => a.title)
    .join(' › ')
}

function openItem(item: LibraryItem) {
  if (isDocumentKind(item.kind)) void workspace.openDocument(item.id)
  else {
    library.section = 'library'
    library.setExpanded(item.id, true)
  }
}

function filterTag(tag: string) {
  library.section = 'library'
  library.query = `#${tag}`
}

async function confirmEmptyTrash() {
  emptyTrashOpen.value = false
  await library.emptyTrash()
}

function focusSearch() {
  searchEl.value?.focus()
}

async function measureUsage() {
  const estimate = await estimateStorage()
  // Some browsers report 0 until writes are flushed; show nothing rather than a false 0 B.
  usage.value = estimate && estimate.usage > 0 ? formatBytes(estimate.usage) : null
}
// Re-measure after the library loads (first-run seeding) and after saves.
const remeasure = useDebounceFn(measureUsage, 2000)
onMounted(measureUsage)
watch(
  () => workspace.settingsOpen,
  (open) => !open && void measureUsage(),
)
watch(
  () => [library.status, documentStore.lastSavedAt],
  () => void remeasure(),
)

defineExpose({ focusSearch })
</script>

<template>
  <SidebarHeader class="gap-2 px-2 pb-1 pt-2">
    <nav aria-label="Library sections">
      <ul class="grid grid-cols-4 gap-0.5" role="list">
        <li v-for="section in sections" :key="section.id">
          <button
            type="button"
            class="section-tab"
            :aria-current="library.section === section.id ? 'page' : undefined"
            :aria-label="`${section.label}, ${counts[section.id]} items`"
            @click="library.section = section.id"
          >
            <component :is="section.icon" class="size-4" aria-hidden="true" />
            <span>{{ section.label }}</span>
          </button>
        </li>
      </ul>
    </nav>
    <div class="flex items-center gap-1">
      <div class="relative flex-1">
        <Search
          class="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-sidebar-muted"
          aria-hidden="true"
        />
        <label for="library-search" class="sr-only">Search library</label>
        <input
          id="library-search"
          ref="searchEl"
          v-model="library.query"
          class="field h-8 bg-background pl-7 pr-7"
          placeholder="Search or #tag"
          autocomplete="off"
          spellcheck="false"
          @keydown.escape="library.query = ''"
        />
        <button
          v-if="library.query"
          type="button"
          class="absolute right-1 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-sidebar-muted hover:bg-hover"
          aria-label="Clear search"
          @click="library.query = ''"
        >
          <X class="size-3.5" aria-hidden="true" />
        </button>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <button type="button" class="new-button" aria-label="New">
            <Plus class="size-4" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <CreateMenuContent align="end" />
      </DropdownMenu>
    </div>
  </SidebarHeader>

  <SidebarContent class="gap-0">
    <template v-if="library.section === 'library'">
      <LibraryTree
        :query="library.query"
        @move="(item) => ((moveTarget = item), (moveOpen = true))"
        @tags="(item) => ((tagsTarget = item), (tagsOpen = true))"
      />
      <section
        v-if="library.tags.length && !library.query"
        class="tag-group"
        aria-labelledby="tags-heading"
      >
        <h2 id="tags-heading" class="section-label px-2 pb-1">Tags</h2>
        <div class="flex flex-wrap gap-1 px-1.5">
          <button
            v-for="entry in library.tags.slice(0, 14)"
            :key="entry.tag"
            type="button"
            class="tag-pill"
            :aria-label="`Show items tagged ${entry.tag}, ${entry.count}`"
            @click="filterTag(entry.tag)"
          >
            <Tag class="size-3" aria-hidden="true" />{{ entry.tag }}
            <span class="tabular-nums text-sidebar-muted">{{ entry.count }}</span>
          </button>
        </div>
      </section>
    </template>

    <template v-else>
      <div class="flex items-center justify-between px-3 pb-1 pt-1">
        <h2 class="section-label">{{ sections.find((s) => s.id === library.section)?.label }}</h2>
        <button
          v-if="library.section === 'trash' && library.trash.length"
          type="button"
          class="text-2xs font-medium text-destructive hover:underline"
          @click="emptyTrashOpen = true"
        >
          Empty Trash
        </button>
      </div>
      <ul class="flat-list" role="list">
        <li
          v-for="item in flatList"
          :key="item.id"
          class="flat-row"
          :data-active="workspace.activeId === item.id || undefined"
        >
          <button
            type="button"
            class="flat-main"
            :disabled="library.section === 'trash'"
            @click="openItem(item)"
          >
            <ItemIcon :kind="item.kind" :item="item" />
            <span class="min-w-0 flex-1">
              <span class="block truncate">{{ item.title }}</span>
              <span class="block truncate text-2xs text-sidebar-muted">
                <template v-if="library.section === 'recent' && item.lastOpenedAt">
                  {{ formatRelative(item.lastOpenedAt)
                  }}<template v-if="pathOf(item)"> · {{ pathOf(item) }}</template>
                </template>
                <template v-else-if="library.section === 'trash' && item.trashedAt">
                  Deleted {{ formatRelative(item.trashedAt) }}
                </template>
                <template v-else>{{ pathOf(item) || itemLabel(item) }}</template>
              </span>
            </span>
          </button>
          <template v-if="library.section === 'trash'">
            <button
              type="button"
              class="flat-action"
              :aria-label="`Restore ${item.title}`"
              @click="actions.restore(item.id)"
            >
              <RotateCcw class="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="flat-action text-destructive"
              :aria-label="`Delete ${item.title} permanently`"
              @click="library.deleteForever(item.id)"
            >
              <X class="size-3.5" aria-hidden="true" />
            </button>
          </template>
        </li>
      </ul>
      <div v-if="!flatList.length" class="empty-section">
        <template v-if="library.query">Nothing matches “{{ library.query }}”.</template>
        <template v-else-if="library.section === 'recent'"
          >Documents you open appear here.</template
        >
        <template v-else-if="library.section === 'favorites'">
          Star documents from their menu to keep them here.
        </template>
        <template v-else>Trash is empty. Deleted items stay here until you empty it.</template>
      </div>
    </template>
  </SidebarContent>

  <SidebarFooter class="gap-1 border-t border-sidebar-border px-2 py-1.5">
    <div class="flex items-center gap-1">
      <button type="button" class="footer-link flex-1" @click="workspace.openSettings('storage')">
        <HardDrive class="size-3.5" aria-hidden="true" />
        <span class="truncate"
          >On this device<template v-if="usage"> · {{ usage }}</template></span
        >
      </button>
      <button
        type="button"
        class="footer-link"
        aria-label="Browse library"
        title="Browse library"
        @click="workspace.activeId = null"
      >
        <LayoutGrid class="size-3.5" aria-hidden="true" />
      </button>
    </div>
  </SidebarFooter>

  <MoveDialog v-model:open="moveOpen" :item="moveTarget" />
  <TagsDialog v-model:open="tagsOpen" :item="tagsTarget" />
  <AlertDialog v-model:open="emptyTrashOpen">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Empty Trash?</AlertDialogTitle>
        <AlertDialogDescription>
          {{ library.trash.length }} {{ library.trash.length === 1 ? 'item' : 'items' }} and their
          contents will be deleted from this device. This cannot be undone.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <AlertDialogAction
          class="bg-destructive text-white hover:bg-destructive/90"
          @click="confirmEmptyTrash"
        >
          Delete permanently
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>

<style scoped>
.section-tab {
  display: flex;
  width: 100%;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 0.3rem 0 0.25rem;
  border-radius: var(--radius);
  font-size: 0.625rem;
  font-weight: 500;
  color: var(--sidebar-muted);
  transition: background-color var(--dur-fast) var(--ease-out);
}
.section-tab:hover {
  background: color-mix(in srgb, var(--sidebar-accent) 55%, transparent);
  color: var(--sidebar-foreground);
}
.section-tab[aria-current='page'] {
  background: var(--sidebar-accent);
  color: var(--sidebar-primary);
}
.new-button {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  border-radius: var(--radius);
  background: var(--primary);
  color: var(--primary-foreground);
}
.new-button:hover {
  background: color-mix(in srgb, var(--primary) 88%, black);
}
.tag-group {
  flex: none;
  padding: 0.5rem 0.375rem 0.5rem;
  border-top: 1px solid var(--sidebar-border);
  max-height: 9rem;
  overflow-y: auto;
}
.tag-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  height: 1.5rem;
  padding: 0 0.4rem;
  border-radius: 3px;
  font-size: 0.6875rem;
  color: var(--sidebar-foreground);
  background: color-mix(in srgb, var(--sidebar-accent) 45%, transparent);
}
.tag-pill:hover {
  background: var(--sidebar-accent);
}
.flat-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 0.375rem 0.5rem;
}
.flat-row {
  display: flex;
  align-items: center;
  border-radius: calc(var(--radius) - 1px);
}
.flat-row:hover {
  background: color-mix(in srgb, var(--sidebar-accent) 55%, transparent);
}
.flat-row[data-active] {
  background: var(--sidebar-accent);
}
.flat-main {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: center;
  gap: 0.5rem;
  padding: 0.35rem 0.5rem;
  text-align: left;
  font-size: 0.8125rem;
}
.flat-main:disabled {
  cursor: default;
}
.flat-action {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 3px;
  color: var(--sidebar-muted);
}
.flat-action:hover {
  background: var(--hover);
}
.empty-section {
  padding: 1.5rem 1rem;
  text-align: center;
  font-size: 0.75rem;
  color: var(--sidebar-muted);
}
.footer-link {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  height: 1.75rem;
  min-width: 0;
  padding: 0 0.375rem;
  border-radius: 3px;
  font-size: 0.6875rem;
  color: var(--sidebar-muted);
}
.footer-link:hover {
  background: var(--hover);
  color: var(--sidebar-foreground);
}
@media (pointer: coarse) {
  .flat-main {
    min-height: 2.75rem;
  }
  .flat-action {
    width: 2.5rem;
    height: 2.5rem;
  }
}
</style>

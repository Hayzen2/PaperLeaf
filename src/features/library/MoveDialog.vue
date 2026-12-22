<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { Home, Search } from '@lucide/vue'
import { ListboxContent, ListboxFilter, ListboxItem, ListboxRoot } from 'reka-ui'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { pluralize } from '@/lib/format'
import { useLibraryStore } from './libraryStore'
import { useSelectionStore } from './selectionStore'
import { useBulkStore } from './bulkStore'
import { destinations, kindConflict, topLevel } from './bulk'
import { ancestors, normalizeQuery } from './tree'
import type { LibraryItem } from './types'
import ItemIcon from './ItemIcon.vue'

/** Rendering every container of a large library would make typing slow. */
const MAX_ROWS = 100
const ROOT = '\u0000root'

const library = useLibraryStore()
const selection = useSelectionStore()
const bulk = useBulkStore()
const query = ref('')

const open = computed(() => bulk.dialog?.kind === 'move')
// Follows the selection while open, so a change made in another tab (or a
// selected item that disappears) is reflected before the user confirms.
// Null while closed.
const liveIds = computed(() => {
  const request = bulk.dialog
  if (request?.kind !== 'move') return null
  const wanted = request.ids ?? selection.orderedIds()
  return wanted.filter((id) => library.get(id))
})
// Keeps the last ids while the dialog animates closed, so its content does not change.
const ids = shallowRef<string[]>([])
watch(liveIds, (live) => live && (ids.value = live), { immediate: true })
const tops = computed(() =>
  topLevel(library.index, ids.value)
    .map((id) => library.get(id))
    .filter((item): item is LibraryItem => !!item),
)
const plan = computed(() => destinations(library.index, tops.value))
const conflict = computed(() => kindConflict(tops.value.map((item) => item.kind)))

interface Row {
  id: string
  item: LibraryItem | null
  path: string
  search: string
  sortKey: string
}

/** Every destination with a readable path, sorted by path then title. */
const allRows = computed<Row[]>(() => {
  const rows: Row[] = plan.value.items.map((item) => {
    const path = ancestors(library.index, item.id)
      .map((a) => a.title)
      .join(' › ')
    const search = `${path} ${item.title}`.toLocaleLowerCase('en')
    return { id: item.id, item, path, search, sortKey: path + item.title }
  })
  rows.sort((a, b) => a.sortKey.localeCompare(b.sortKey))
  if (plan.value.root)
    rows.unshift({ id: ROOT, item: null, path: '', search: 'library', sortKey: '' })
  return rows
})
const matching = computed(() => {
  const terms = normalizeQuery(query.value)
  if (!terms.length) return allRows.value
  return allRows.value.filter((row) => terms.every((term) => row.search.includes(term)))
})
const shownRows = computed(() => matching.value.slice(0, MAX_ROWS))

const subject = computed(() =>
  ids.value.length === 1
    ? `“${library.get(ids.value[0])?.title ?? ''}”`
    : pluralize(ids.value.length, 'item'),
)
const emptyReason = computed(() => {
  if (conflict.value) return conflict.value
  if (!allRows.value.length) return 'There is no other place that can hold these items.'
  return `Nothing matches “${query.value}”.`
})

// Close when nothing is left to move, for example when another tab trashed it.
watch(
  () => liveIds.value?.length === 0,
  (empty) => empty && bulk.closeDialog(),
)
watch(open, (isOpen) => {
  if (isOpen) query.value = ''
})

function onOpen(value: boolean) {
  if (!value) bulk.closeDialog()
}

async function choose(id: string) {
  const chosen = [...ids.value]
  bulk.closeDialog()
  await bulk.run({ kind: 'move', destination: id === ROOT ? null : id }, chosen)
}
</script>

<template>
  <Dialog :open="open" @update:open="onOpen">
    <DialogContent class="gap-0 overflow-hidden p-0 sm:max-w-lg">
      <DialogHeader class="px-4 pb-2 pt-4">
        <DialogTitle>Move {{ subject }}</DialogTitle>
        <DialogDescription>Choose a destination.</DialogDescription>
      </DialogHeader>
      <ListboxRoot class="flex min-h-0 flex-col" highlight-on-hover>
        <div class="flex h-10 items-center gap-2 border-y px-3">
          <Search class="size-4 shrink-0 opacity-50" aria-hidden="true" />
          <ListboxFilter
            v-model="query"
            auto-focus
            aria-label="Search destinations"
            placeholder="Search destinations…"
            class="h-10 w-full bg-transparent text-sm outline-hidden placeholder:text-muted-foreground"
          />
        </div>
        <ListboxContent class="move-list scroll-stable" aria-label="Destinations">
          <ListboxItem
            v-for="row in shownRows"
            :key="row.id"
            :value="row.id"
            class="move-row"
            @select="choose(row.id)"
          >
            <template v-if="row.item">
              <ItemIcon :kind="row.item.kind" :item="row.item" />
              <span class="truncate">{{ row.item.title }}</span>
              <span v-if="row.path" class="ml-auto truncate pl-2 text-2xs text-muted-foreground">
                {{ row.path }}
              </span>
            </template>
            <template v-else> <Home class="size-4" aria-hidden="true" /> Library </template>
          </ListboxItem>
          <p v-if="!shownRows.length" class="px-3 py-6 text-center text-sm text-muted-foreground">
            {{ emptyReason }}
          </p>
        </ListboxContent>
        <p
          v-if="matching.length > MAX_ROWS"
          class="border-t px-3 py-2 text-2xs text-muted-foreground"
          role="status"
        >
          Showing {{ MAX_ROWS }} of {{ matching.length }} places. Type to narrow the list.
        </p>
      </ListboxRoot>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.move-list {
  max-height: min(22rem, 60vh);
  overflow-y: auto;
  padding: 0.25rem;
}
.move-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  padding: 0.375rem 0.5rem;
  border-radius: calc(var(--radius) - 2px);
  font-size: 0.875rem;
  cursor: default;
  user-select: none;
  outline: none;
}
.move-row[data-highlighted] {
  background: var(--accent);
  color: var(--accent-foreground);
}
@media (pointer: coarse) {
  .move-row {
    min-height: 2.5rem;
  }
}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { useLibraryStore } from './libraryStore'
import { useWorkspaceStore } from '../workspace/workspaceStore'
import { useLibraryActions, type NewEntry } from './useLibraryActions'
import { kindLabels, type ItemKind } from './types'
import ItemIcon from './ItemIcon.vue'

/**
 * The "Create" menu behind every + button. Without `folderId` it offers the
 * top-level kinds, then what fits inside the open document (chapters,
 * sections, typed or handwritten pages). With `folderId` (the library page)
 * it offers what can be created in that folder, notebook or book; `null`
 * means the library root.
 */
const props = withDefaults(
  defineProps<{
    align?: 'start' | 'center' | 'end'
    side?: 'top' | 'bottom'
    folderId?: string | null
  }>(),
  { align: 'end', side: 'bottom', folderId: undefined },
)

const library = useLibraryStore()
const workspace = useWorkspaceStore()
const actions = useLibraryActions()

const topKinds: { kind: ItemKind; hint: string }[] = [
  { kind: 'note', hint: 'Typed, handwritten or mixed' },
  { kind: 'notebook', hint: 'Notes or chapters, incl. manuscripts' },
  { kind: 'folder', hint: 'Group items' },
]

const browsing = computed(() => props.folderId !== undefined)
const folder = computed(() => (props.folderId ? (library.get(props.folderId) ?? null) : null))
const showTopKinds = computed(() => !browsing.value || !folder.value)
const contextId = computed(() => (browsing.value ? (props.folderId ?? null) : workspace.activeId))
const contextTitle = computed(() => library.get(contextId.value)?.title || 'Untitled')
const contextEntries = computed(() => {
  if (browsing.value) return folder.value ? actions.newEntries(folder.value) : []
  const item = library.get(contextId.value)
  if (!item) return []
  const entries: NewEntry[] = []
  for (const kind of ['chapter', 'section', 'page'] as ItemKind[]) {
    const parentId = library.parentFor(kind, item.id)
    if (!parentId) continue
    const parent = library.get(parentId)
    if (!parent) continue
    entries.push(...actions.newEntries(parent).filter((entry) => entry.kind === kind))
  }
  return entries
})

function hintFor(entry: NewEntry) {
  const top = topKinds.find((kind) => kind.kind === entry.kind)
  if (top) return top.hint
  if (entry.surface === 'ink') return 'Full page of notebook paper'
  if (entry.kind === 'page') return 'Text with formatting'
  if (entry.kind === 'chapter') return 'A new chapter'
  return 'Inside the current chapter'
}
</script>

<template>
  <DropdownMenuContent :align="align" :side="side" class="create-menu w-64">
    <DropdownMenuLabel v-if="showTopKinds" class="text-2xs text-muted-foreground">
      Create
    </DropdownMenuLabel>
    <DropdownMenuItem
      v-for="entry in showTopKinds ? topKinds : []"
      :key="entry.kind"
      class="create-item"
      @select="actions.startCreate(entry.kind, contextId)"
    >
      <ItemIcon :kind="entry.kind" />
      <span class="create-text">
        <span class="create-label">{{ kindLabels[entry.kind] }}</span>
        <span class="create-hint">{{ entry.hint }}</span>
      </span>
    </DropdownMenuItem>
    <template v-if="contextEntries.length">
      <DropdownMenuSeparator v-if="showTopKinds" />
      <DropdownMenuLabel class="create-context text-2xs text-muted-foreground">
        In “{{ contextTitle }}”
      </DropdownMenuLabel>
      <DropdownMenuItem
        v-for="entry in contextEntries"
        :key="entry.id"
        class="create-item"
        @select="actions.startCreate(entry.kind, contextId, { surface: entry.surface })"
      >
        <ItemIcon :kind="entry.kind" :item="entry.surface ? { surface: entry.surface } : null" />
        <span class="create-text">
          <span class="create-label">{{ entry.label }}</span>
          <span class="create-hint">{{ hintFor(entry) }}</span>
        </span>
      </DropdownMenuItem>
    </template>
  </DropdownMenuContent>
</template>

<style>
/* Teleported menu: unscoped. Label over hint keeps every row the same shape. */
.create-menu .create-item {
  align-items: flex-start;
  gap: 0.625rem;
  padding-block: 0.4rem;
}
.create-menu .create-item > :first-child {
  margin-top: 0.125rem;
}
.create-menu .create-text {
  display: grid;
  min-width: 0;
  gap: 1px;
}
.create-menu .create-label {
  font-size: 0.8125rem;
  line-height: 1.25rem;
  color: var(--foreground);
}
.create-menu .create-hint {
  font-size: 0.6875rem;
  line-height: 1rem;
  color: var(--muted-foreground);
}
.create-menu .create-context {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>

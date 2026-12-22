<script setup lang="ts">
import { FileText, FolderPlus, NotebookText, Plus } from '@lucide/vue'
import { useLibraryActions } from '../composables/useLibraryActions'
import type { LibraryItem } from '../types'

/** Shown instead of the list when the library or the open folder has no items. */
defineProps<{
  folder: LibraryItem | null
  /** What can be created in the open folder. */
  entries: ReturnType<ReturnType<typeof useLibraryActions>['newEntries']>
}>()

const actions = useLibraryActions()
</script>

<template>
  <div class="browser-empty">
    <template v-if="!folder">
      <h2 class="text-base font-semibold">Your library is empty</h2>
      <p class="mt-1 max-w-sm text-sm text-muted-foreground">
        Start with a note for quick writing, or a notebook for course work and manuscripts. Either
        can be typed, handwritten or mixed.
      </p>
      <div class="mt-4 flex flex-wrap justify-center gap-2">
        <button type="button" class="btn-primary h-9 px-3" @click="actions.startCreate('note')">
          <FileText class="size-4" aria-hidden="true" /> New note
        </button>
        <button type="button" class="btn-quiet h-9 px-3" @click="actions.startCreate('notebook')">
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
          v-for="entry in entries"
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
</template>

<style scoped>
.browser-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 60%;
  padding: 2rem 1rem;
  text-align: center;
}
</style>

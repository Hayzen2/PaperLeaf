<script setup lang="ts">
import { computed } from 'vue'
import { useDocumentStore } from '@/features/documents/documentStore'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import { useWorkspaceStore } from '../workspaceStore'
import { useNotebooks } from '@/features/notebooks/useNotebooks'
const docs = useDocumentStore(),
  library = useLibraryStore(),
  workspace = useWorkspaceStore(),
  notebooks = useNotebooks()
const affected = computed(() =>
  [...new Set([...docs.conflicts.keys(), ...docs.deferred.keys()])].filter(
    (id) => notebooks.viewFor(id) === workspace.activeId,
  ),
)
const otherTitles = computed(() =>
  [...library.drafts.entries()].filter(
    ([id, draft]) =>
      draft.conflict !== undefined && (id !== workspace.activeId || notebooks.isInkView(id)),
  ),
)
function label(id: string) {
  const item = library.get(id)
  if (item?.kind === 'page')
    return 'Page ' + (notebooks.inkPagesFor(workspace.activeId!).findIndex((p) => p.id === id) + 1)
  return item?.title ?? 'This note'
}
function keep(id: string) {
  if (confirm('Keep my version? The version you don’t choose will stay in History.'))
    void docs.resolve(id, 'keep-mine')
}
</script>
<template>
  <div class="sr-only" aria-live="polite">{{ docs.announcement }}</div>
  <div
    v-for="[id, draft] in otherTitles"
    :key="id"
    role="alert"
    class="flex flex-wrap items-center gap-2 p-2 text-sm"
  >
    Renamed to ‘{{ draft.conflict }}’ in another tab. Your title is ‘{{ draft.draft }}’.
    <button class="btn-quiet" @click="library.keepTitle(id)">Keep mine</button>
    <button class="btn-quiet" @click="library.discardTitle(id)">Use ‘{{ draft.conflict }}’</button>
  </div>
  <p v-if="docs.journalWarning" class="p-2 text-sm text-destructive">
    Recovery storage is unavailable. These changes exist only in this tab. Don’t close it. Export or
    copy them.
  </p>
  <div
    v-for="id in affected"
    :key="id"
    class="flex min-w-0 flex-wrap items-center gap-2 break-words bg-selected px-3 py-2 text-sm"
    :role="docs.deferred.get(id) === 'changed' ? 'status' : 'alert'"
  >
    <template v-if="docs.deferred.has(id)">
      <span v-if="docs.deferred.get(id) === 'changed'"
        >Changed in another tab. It will update when you finish.</span
      >
      <span v-else
        >{{ label(id) }} was {{ docs.deferred.get(id) }} in another tab. Finish what you are doing.
        Your work will be kept here.</span
      >
    </template>
    <template v-else>
      <button
        v-if="library.get(id)?.kind === 'page'"
        class="btn-quiet"
        @click="workspace.openDocument(id)"
      >
        Go to page
      </button>
      <fieldset
        class="flex min-w-0 flex-wrap items-center gap-2"
        :disabled="docs.resolving.has(id) || docs.busy.has(id) || docs.stopped"
      >
        <template v-if="docs.conflicts.get(id)?.theirs">
          <span
            >{{ label(id) }} changed in another tab. History keeps the version you don’t
            choose.</span
          >
          <button class="btn-primary h-8 px-2" @click="keep(id)">Keep my version</button>
          <button class="btn-quiet h-8 px-2" @click="docs.resolve(id, 'use-theirs')">
            Use the other version
          </button>
        </template>
        <template v-else>
          <span>{{ label(id) }} was deleted in another tab.</span>
          <button class="btn-primary h-8 px-2" @click="docs.resolve(id, 'save-as-new')">
            Save as a new note
          </button>
          <button class="btn-quiet h-8 px-2" @click="docs.discard(id)">Discard</button>
        </template>
        <span>{{ docs.conflicts.get(id)?.error }}</span>
      </fieldset>
    </template>
  </div>
</template>

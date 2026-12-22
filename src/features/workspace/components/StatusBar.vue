<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core'
import { computed } from 'vue'
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Minus,
  Plus,
  SpellCheck,
} from '@lucide/vue'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatRelative } from '@/lib/format'
import { useWorkspaceStore } from '../workspaceStore'
import { useDocumentStore } from '@/features/documents/documentStore'
import { pageNavigator, useEditorBridge } from '@/features/editor/editorBridgeStore'
import { useAssistStore } from '@/features/writing/assistStore'
import { useSettingsStore } from '@/features/settings/settingsStore'
import { normalizePageSettings } from '@/features/paper/paper'
import { useNotebooks } from '@/features/notebooks/useNotebooks'

import { useLibraryStore } from '@/features/library/state/libraryStore'
const library = useLibraryStore()
const workspace = useWorkspaceStore()
const documents = useDocumentStore()
const bridge = useEditorBridge()
const assist = useAssistStore()
const settings = useSettingsStore()

const notebooks = useNotebooks()
/** Every document the active tab writes to: a handwritten chapter saves per page. */
const savingIds = computed(() => {
  const id = workspace.activeId
  if (!id) return []
  return notebooks.isInkView(id) ? [id, ...notebooks.inkPagesFor(id).map((p) => p.id)] : [id]
})
const status = computed(() => {
  const list = savingIds.value.map((id) => documents.statusOf(id))
  for (const state of ['reload-needed', 'deleted', 'conflict'] as const)
    if (list.includes(state)) return state
  if (savingIds.value.some((id) => library.drafts.get(id)?.conflict !== undefined))
    return 'conflict'
  if (savingIds.value.some((id) => library.drafts.get(id)?.failed)) return 'error'
  if (savingIds.value.some((id) => library.drafts.has(id))) return 'saving'
  if (list.includes('error')) return 'error'
  if (list.includes('saving')) return 'saving'
  if (list.includes('loading')) return 'loading'
  return list[0] ?? 'idle'
})
const paginated = computed(() => {
  const record = documents.get(workspace.activeId)
  return (
    normalizePageSettings({ ...settings.settings.defaultPage, ...record?.page }).layout ===
    'paginated'
  )
})

const statusText = computed(() => {
  switch (status.value) {
    case 'conflict':
      return 'Not saved: changed in another tab'
    case 'deleted':
      return 'Not saved: deleted in another tab'
    case 'reload-needed':
      return 'Not saved: reload needed'
    case 'saving':
      return 'Saving…'
    case 'error':
      return documents.lastError?.startsWith('Browser storage is full')
        ? 'Not saved: browser storage is full'
        : 'Not saved: storage error'
    case 'loading':
      return 'Opening…'
    case 'saved':
    case 'idle':
      return 'Saved on this device'
  }
  return ''
})

function retry() {
  for (const id of savingIds.value) {
    void documents.flush(id)
    void library.commitTitle(id)
  }
}

function goToPage(n: number) {
  const page = Math.min(Math.max(1, n), bridge.pages)
  pageNavigator.scrollToPage?.(page)
}

// A `hidden` class would lose against this component's own display rules, so check the
// width here.
const compact = useMediaQuery('(max-width: 767px)')

const zoomPresets = [0.75, 0.9, 1, 1.1, 1.25, 1.5]
</script>

<template>
  <footer class="status-bar pb-safe no-print" aria-label="Document status">
    <div class="flex min-w-0 items-center gap-3">
      <template v-if="workspace.activeId">
        <span v-if="documents.present.has(workspace.activeId)" class="truncate"
          >Also open in another tab</span
        >
        <span class="status-item min-w-0" :data-tone="status === 'error' ? 'error' : undefined">
          <Loader2
            v-if="status === 'saving' || status === 'loading'"
            class="size-3 animate-spin"
            aria-hidden="true"
          />
          <AlertCircle v-else-if="status === 'error'" class="size-3" aria-hidden="true" />
          <Check v-else class="size-3" aria-hidden="true" />
          <span role="status" class="truncate">{{ statusText }}</span>
        </span>
        <button v-if="status === 'error'" type="button" class="status-link" @click="retry">
          Retry
        </button>
        <span v-if="status === 'error' && documents.lastError" class="truncate max-md:hidden">{{
          documents.lastError
        }}</span>
        <span
          v-else-if="documents.lastSavedAt && status !== 'saving'"
          class="text-muted-foreground max-lg:hidden"
        >
          {{ formatRelative(documents.lastSavedAt) }}
        </span>
      </template>
      <span v-else class="text-muted-foreground">Everything stays on this device</span>
    </div>

    <div v-if="workspace.activeId" class="flex items-center gap-3 tabular-nums">
      <span
        >{{ bridge.words.toLocaleString('en') }} {{ bridge.words === 1 ? 'word' : 'words' }}</span
      >
      <span class="max-sm:hidden">{{ bridge.characters.toLocaleString('en') }} characters</span>
      <span v-if="bridge.selectionWords" class="text-primary max-md:hidden"
        >{{ bridge.selectionWords }} selected</span
      >
      <div v-if="paginated" class="flex items-center gap-0.5 max-sm:hidden">
        <button
          type="button"
          class="status-icon"
          aria-label="Previous page"
          :disabled="bridge.currentPage <= 1"
          @click="goToPage(bridge.currentPage - 1)"
        >
          <ChevronLeft class="size-3" aria-hidden="true" />
        </button>
        <span>Page {{ bridge.currentPage }} of {{ bridge.pages }}</span>
        <button
          type="button"
          class="status-icon"
          aria-label="Next page"
          :disabled="bridge.currentPage >= bridge.pages"
          @click="goToPage(bridge.currentPage + 1)"
        >
          <ChevronRight class="size-3" aria-hidden="true" />
        </button>
      </div>
    </div>

    <div class="flex items-center justify-end gap-2">
      <span
        v-if="workspace.activeId && settings.settings.spelling && !compact"
        class="status-item"
        :title="assist.statusMessage ?? undefined"
        :data-tone="assist.status === 'error' ? 'error' : undefined"
      >
        <SpellCheck class="size-3" aria-hidden="true" />
        {{
          assist.status === 'loading'
            ? 'Loading dictionary…'
            : assist.status === 'error'
              ? 'Spelling unavailable'
              : 'English (US)'
        }}
      </span>
      <div v-if="workspace.activeId" class="flex items-center">
        <button
          type="button"
          class="status-icon"
          aria-label="Zoom out"
          :disabled="workspace.zoom <= 0.5"
          @click="workspace.setZoom(workspace.zoom - 0.1)"
        >
          <Minus class="size-3" aria-hidden="true" />
        </button>
        <Popover>
          <PopoverTrigger as-child>
            <button
              type="button"
              class="status-zoom"
              :aria-label="`Zoom ${Math.round(workspace.zoom * 100)}%`"
            >
              {{ Math.round(workspace.zoom * 100) }}%
            </button>
          </PopoverTrigger>
          <PopoverContent side="top" align="end" class="w-32 p-1">
            <button
              v-for="preset in zoomPresets"
              :key="preset"
              type="button"
              class="flex h-7 w-full items-center rounded-sm px-2 text-xs hover:bg-hover"
              :aria-pressed="workspace.zoom === preset"
              @click="workspace.setZoom(preset)"
            >
              {{ Math.round(preset * 100) }}%
            </button>
          </PopoverContent>
        </Popover>
        <button
          type="button"
          class="status-icon"
          aria-label="Zoom in"
          :disabled="workspace.zoom >= 2"
          @click="workspace.setZoom(workspace.zoom + 0.1)"
        >
          <Plus class="size-3" aria-hidden="true" />
        </button>
      </div>
    </div>
  </footer>
</template>

<style scoped>
.status-bar {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 0.75rem;
  min-height: var(--status-h);
  height: calc(var(--status-h) + env(safe-area-inset-bottom));
  padding-left: max(0.75rem, env(safe-area-inset-left));
  padding-right: max(0.5rem, env(safe-area-inset-right));
  border-top: 1px solid var(--border);
  background: var(--background);
  font-size: 0.6875rem;
  color: var(--muted-foreground);
  flex: none;
  white-space: nowrap;
}
.status-item {
  overflow: hidden;
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
}
.status-item[data-tone='error'] {
  color: var(--destructive);
}
.status-link {
  color: var(--primary);
  font-weight: 500;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.status-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.375rem;
  height: 1.375rem;
  border-radius: 3px;
}
.status-icon:hover:not(:disabled),
.status-zoom:hover {
  background: var(--hover);
  color: var(--foreground);
}
.status-icon:disabled {
  opacity: 0.4;
}
.status-zoom {
  min-width: 2.75rem;
  height: 1.375rem;
  border-radius: 3px;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 640px) {
  .status-bar {
    grid-template-columns: minmax(0, 1fr) auto auto;
  }
}
@media (pointer: coarse) {
  .status-bar {
    height: calc(2.25rem + env(safe-area-inset-bottom));
  }
  .status-icon,
  .status-zoom {
    height: 2rem;
    min-width: 2rem;
  }
}
</style>

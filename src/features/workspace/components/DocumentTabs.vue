<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { X, Plus } from '@lucide/vue'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { useWorkspaceStore } from '../workspaceStore'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import { useDocumentStore } from '@/features/documents/documentStore'
import { DropdownMenu, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import ItemIcon from '@/features/library/components/ItemIcon.vue'
import CreateMenuContent from '@/features/library/components/CreateMenuContent.vue'

const workspace = useWorkspaceStore()
const library = useLibraryStore()
const documents = useDocumentStore()
const strip = ref<HTMLElement>()
const dragIndex = ref<number | null>(null)
const overIndex = ref<number | null>(null)
const menuId = ref<string | null>(null)

function focusTab(index: number) {
  const id = workspace.tabs[index]
  if (!id) return
  workspace.activeId = id
  void nextTick(() =>
    strip.value?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(id)}"]`)?.focus(),
  )
}

function onKey(event: KeyboardEvent, index: number) {
  const count = workspace.tabs.length
  if (event.key === 'ArrowRight') focusTab((index + 1) % count)
  else if (event.key === 'ArrowLeft') focusTab((index - 1 + count) % count)
  else if (event.key === 'Home') focusTab(0)
  else if (event.key === 'End') focusTab(count - 1)
  else if (event.key === 'Delete') workspace.closeTab(workspace.tabs[index]!)
  else return
  event.preventDefault()
}

function onDrop(index: number) {
  if (dragIndex.value !== null) workspace.moveTab(dragIndex.value, index)
  dragIndex.value = null
  overIndex.value = null
}

watch(
  () => workspace.activeId,
  async (id) => {
    await nextTick()
    if (!id) return
    strip.value
      ?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  },
)
</script>

<template>
  <div class="tabs-bar no-print">
    <ContextMenu>
      <ContextMenuTrigger as-child>
        <div ref="strip" class="tab-strip no-scrollbar" role="tablist" aria-label="Open documents">
          <TransitionGroup name="tab">
            <div
              v-for="(id, index) in workspace.tabs"
              :key="id"
              class="tab"
              role="tab"
              :data-tab-id="id"
              :aria-selected="workspace.activeId === id"
              :tabindex="workspace.activeId === id ? 0 : -1"
              :data-over="overIndex === index || undefined"
              draggable="true"
              :title="library.get(id)?.title"
              @click="workspace.activeId = id"
              @auxclick.prevent="$event.button === 1 && workspace.closeTab(id)"
              @keydown="onKey($event, index)"
              @contextmenu="menuId = id"
              @dragstart="dragIndex = index"
              @dragover.prevent="overIndex = index"
              @dragleave="overIndex = null"
              @drop.prevent="onDrop(index)"
              @dragend="((dragIndex = null), (overIndex = null))"
            >
              <ItemIcon :kind="library.get(id)?.kind ?? 'note'" :item="library.get(id)" />
              <span class="tab-title">{{ library.get(id)?.title || 'Untitled' }}</span>
              <span
                v-if="documents.statusOf(id) === 'saving'"
                class="tab-dot"
                role="img"
                aria-label="Unsaved changes"
              />
              <span
                v-else-if="documents.statusOf(id) === 'error'"
                class="tab-dot tab-dot-error"
                role="img"
                aria-label="Not saved"
              />
              <button
                type="button"
                class="tab-close"
                tabindex="-1"
                :aria-label="`Close ${library.get(id)?.title || 'document'}`"
                @click.stop="workspace.closeTab(id)"
              >
                <X class="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </TransitionGroup>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent v-if="menuId" class="w-48">
        <ContextMenuItem @select="workspace.closeTab(menuId)">Close</ContextMenuItem>
        <ContextMenuItem
          :disabled="workspace.tabs.length < 2"
          @select="workspace.closeOtherTabs(menuId)"
        >
          Close other tabs
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem @select="((library.section = 'library'), library.reveal(menuId))">
          Reveal in library
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
    <DropdownMenu>
      <DropdownMenuTrigger as-child>
        <button type="button" class="tab-new" aria-label="New document" title="New document">
          <Plus class="size-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <CreateMenuContent align="start" />
    </DropdownMenu>
  </div>
</template>

<style scoped>
.tabs-bar {
  display: flex;
  align-items: stretch;
  height: var(--tabs-h);
  background: var(--background);
  border-bottom: 1px solid var(--border);
  flex: none;
}
.tab-strip {
  display: flex;
  align-items: stretch;
  min-width: 0;
  overflow-x: auto;
  padding-left: 0.25rem;
}
.tab {
  position: relative;
  display: flex;
  flex: none;
  align-items: center;
  gap: 0.4rem;
  max-width: 14rem;
  min-width: 7rem;
  padding: 0 0.25rem 0 0.625rem;
  margin-top: 4px;
  border: 1px solid transparent;
  border-bottom: 0;
  border-radius: var(--radius) var(--radius) 0 0;
  font-size: 0.8125rem;
  color: var(--muted-foreground);
  cursor: default;
  user-select: none;
  transition:
    background-color var(--dur-fast) var(--ease-out),
    color var(--dur-fast) var(--ease-out);
}
.tab:hover {
  background: var(--hover);
  color: var(--foreground);
}
.tab[aria-selected='true'] {
  background: var(--paper);
  color: var(--foreground);
  border-color: var(--border);
  margin-bottom: -1px;
  z-index: 1;
}
.tab[aria-selected='true']::before {
  /* Active tab rule: aubergine across the tab's top edge. */
  content: '';
  position: absolute;
  inset: -1px -1px auto -1px;
  height: 2px;
  background: var(--primary);
  border-radius: var(--radius) var(--radius) 0 0;
}
.tab[data-over]::after {
  /* Drop position: an insertion caret in the gap before this tab. */
  content: '';
  position: absolute;
  top: 4px;
  bottom: 4px;
  left: -2px;
  width: 2px;
  background: var(--primary);
  pointer-events: none;
}
.tab:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: -2px;
}
.tab-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tab-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--rosewood);
}
.tab-dot-error {
  background: var(--destructive);
}
.tab-close {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 1.375rem;
  height: 1.375rem;
  border-radius: 3px;
  opacity: 0;
  color: var(--muted-foreground);
}
.tab:hover .tab-close,
.tab[aria-selected='true'] .tab-close,
.tab:focus-within .tab-close {
  opacity: 1;
}
.tab-close:hover {
  background: var(--hover);
  color: var(--foreground);
}
.tab-new {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 2rem;
  margin: 4px 0.25rem 0;
  border-radius: var(--radius) var(--radius) 0 0;
  color: var(--muted-foreground);
}
.tab-new:hover {
  background: var(--hover);
  color: var(--foreground);
}
.tab-enter-active,
.tab-leave-active {
  transition:
    opacity var(--dur) var(--ease-out),
    transform var(--dur) var(--ease-out);
}
.tab-enter-from,
.tab-leave-to {
  opacity: 0;
  transform: translateY(4px);
}
.tab-leave-active {
  position: absolute;
}
.tab-move {
  transition: transform var(--dur) var(--ease-out);
}
@media (pointer: coarse) {
  .tab-close {
    opacity: 1;
    width: 2rem;
    height: 2rem;
  }
}
</style>

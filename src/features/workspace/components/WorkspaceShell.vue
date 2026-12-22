<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { Minimize2 } from '@lucide/vue'
import { toast } from 'vue-sonner'
import { Sidebar, useSidebar } from '@/components/ui/sidebar'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import ResizeHandle from '@/components/app/ResizeHandle.vue'
import { useDocumentStore } from '@/features/documents/documentStore'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import { useLibraryActions } from '@/features/library/composables/useLibraryActions'
import LibrarySidebar from '@/features/library/components/LibrarySidebar.vue'
import { useSelectionStore } from '@/features/library/selection/selectionStore'
import { useBulkStore } from '@/features/library/bulk/bulkStore'
// Loaded with the app so the first Trash confirmation never waits for a download.
import TrashConfirmDialog from '@/features/library/components/TrashConfirmDialog.vue'
import { useInkStore } from '@/features/ink/inkStore'
import type { InkTool } from '@/features/ink/types'
import { useOperationsStore } from '@/features/export/operationsStore'
import type { ExportFormat } from '@/features/export/useExport'
import { useSettingsStore } from '@/features/settings/settingsStore'
import AppHeader from './AppHeader.vue'
import DocumentTabs from './DocumentTabs.vue'
import StorageNotice from './StorageNotice.vue'
import StorageError from './StorageError.vue'
import StatusBar from './StatusBar.vue'
import { handleShortcut, undoRedoAction } from '../shortcuts'
import { useEditorBridge } from '@/features/editor/editorBridgeStore'
import { useNotebooks } from '@/features/notebooks/useNotebooks'
import {
  LIBRARY_MAX,
  LIBRARY_MIN,
  OUTLINE_MAX,
  OUTLINE_MIN,
  useWorkspaceStore,
} from '../workspaceStore'

const MoveDialog = defineAsyncComponent(
  () => import('@/features/library/components/MoveDialog.vue'),
)
const TagsDialog = defineAsyncComponent(
  () => import('@/features/library/components/TagsDialog.vue'),
)
const LibraryBrowser = defineAsyncComponent(
  () => import('@/features/library/components/LibraryBrowser.vue'),
)
const ConflictNotice = defineAsyncComponent(() => import('./ConflictNotice.vue'))
const RecoveryBanner = defineAsyncComponent(() => import('./RecoveryBanner.vue'))
const DocumentEditor = defineAsyncComponent(
  () => import('@/features/editor/components/DocumentEditor.vue'),
)
const CommandPalette = defineAsyncComponent(() => import('./CommandPalette.vue'))
const SettingsDialog = defineAsyncComponent(
  () => import('@/features/settings/components/SettingsDialog.vue'),
)
const CreateDialog = defineAsyncComponent(
  () => import('@/features/notebooks/components/CreateDialog.vue'),
)
const InkPageStack = defineAsyncComponent(
  () => import('@/features/notebooks/components/InkPageStack.vue'),
)
const RightPanel = defineAsyncComponent(() => import('./RightPanel.vue'))

const workspace = useWorkspaceStore()
const library = useLibraryStore()
const selection = useSelectionStore()
const bulk = useBulkStore()
// The Move and Tags dialogs load the first time they are needed and then stay
// mounted, so closing them animates and returns focus to the control that opened them.
const usedDialogs = ref(new Set<string>())
watch(
  () => bulk.dialog?.kind,
  (kind) => {
    if (kind && !usedDialogs.value.has(kind))
      usedDialogs.value = new Set([...usedDialogs.value, kind])
  },
)
const documents = useDocumentStore()
const settings = useSettingsStore()
const operations = useOperationsStore()
const ink = useInkStore()
const bridge = useEditorBridge()
const notebooks = useNotebooks()
const actions = useLibraryActions()
const sidebar = useSidebar()
const wide = useMediaQuery('(min-width: 1024px)')

const resizingLibrary = ref(false)
const resizingPanel = ref(false)
// Heavy dialogs mount on first use only.
const paletteMounted = ref(false)
const settingsMounted = ref(false)
const createMounted = ref(false)
watch(
  () => workspace.createDialog,
  (request) => request && (createMounted.value = true),
)
watch(
  () => workspace.commandOpen,
  (open) => open && (paletteMounted.value = true),
  { immediate: true },
)
watch(
  () => workspace.settingsOpen,
  (open) => open && (settingsMounted.value = true),
  { immediate: true },
)

const loading = computed(
  () => workspace.busy > 0 || library.status === 'loading' || operations.running.length > 0,
)
const showPanel = computed(
  () => wide.value && workspace.layout.outlineOpen && !!workspace.activeId && !workspace.zen,
)
const sidebarOpen = computed(() => workspace.layout.libraryOpen && !workspace.zen)

// Keep the mobile library sheet and the store flag in step.
watch(
  () => workspace.mobileLibraryOpen,
  (open) => sidebar.setOpenMobile(open),
)
watch(sidebar.openMobile, (open) => (workspace.mobileLibraryOpen = open))

function toggleLibrary() {
  if (sidebar.isMobile.value) workspace.mobileLibraryOpen = !workspace.mobileLibraryOpen
  else {
    if (workspace.zen) workspace.zen = false
    workspace.toggleLibrary()
  }
}

function toggleOutline() {
  if (!workspace.activeId) return
  if (wide.value) workspace.toggleOutline()
  else workspace.mobilePanelOpen = !workspace.mobilePanelOpen
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch {
    toast('Full screen is not available here')
  }
}

function onFullscreenChange() {
  workspace.fullscreen = Boolean(document.fullscreenElement)
}

async function onExport(format: ExportFormat) {
  const id = workspace.activeId
  if (!id) return
  // The export pipeline (EPUB, zip, HTML) loads only when first used.
  const { useExport } = await import('@/features/export/useExport')
  await useExport()(format, id)
}

const inkKeys: Record<string, InkTool> = {
  p: 'pen',
  n: 'pencil',
  h: 'highlighter',
  e: 'eraser',
  l: 'lasso',
  s: 'smart',
}

function isTextTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)
}

function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented) return
  if (runShortcut(event)) return
  const action = undoRedoAction(event)
  if (action) runUndoRedo(event, action)
  else selectInkTool(event)
}

function runShortcut(event: KeyboardEvent): boolean {
  return handleShortcut(event, {
    palette: () => (workspace.commandOpen = !workspace.commandOpen),
    toggleLibrary,
    toggleOutline,
    toggleZen: () => (workspace.zen = !workspace.zen),
    toggleFullscreen: () => void toggleFullscreen(),
    newNote: () => void actions.createAndOpen('note', null, { writing: 'typed' }),
    closeTab: () => workspace.activeId && workspace.closeTab(workspace.activeId),
    cycleTab: (direction) => workspace.cycleTab(direction),
    toggleMode: () => {
      if (notebooks.isInkView(workspace.activeId)) return
      workspace.mode = workspace.mode === 'write' ? 'handwriting' : 'write'
    },
    settings: () => workspace.openSettings(),
    shortcuts: () => workspace.openSettings('shortcuts'),
    zoom: (direction) =>
      workspace.activeId &&
      workspace.setZoom(direction === 0 ? 1 : workspace.zoom + direction * 0.1),
    escape: () => {
      if (workspace.zen && !document.querySelector('[role="dialog"]')) {
        workspace.zen = false
        return true
      }
      return false
    },
  })
}

/** Undo and redo while focus is outside the text; the editor handles its own keys. */
function runUndoRedo(event: KeyboardEvent, action: 'undo' | 'redo') {
  const editor = bridge.editor
  const history = bridge.history
  if ((!editor && !history) || isTextTarget(event.target)) return
  // Leave dialogs (palette, settings) alone; popovers such as Paper are fine.
  const dialog = (event.target as Element | null)?.closest?.('[role="dialog"]')
  if (dialog && !dialog.closest('[data-reka-popper-content-wrapper]')) return
  event.preventDefault()
  if (ink.drawing) return
  if (editor) {
    if (action === 'undo') editor.commands.undo()
    else editor.commands.redo()
  } else if (action === 'undo') history!.undo()
  else history!.redo()
}

function selectInkTool(event: KeyboardEvent) {
  if (workspace.mode !== 'handwriting' || isTextTarget(event.target)) return
  if (event.ctrlKey || event.metaKey || event.altKey) return
  const tool = inkKeys[event.key.toLowerCase()]
  if (!tool) return
  ink.tool = tool
  event.preventDefault()
}

function onPageHide() {
  documents.journalPending()
  void documents.flushAll()
}

function onVisibility() {
  if (document.visibilityState === 'hidden') onPageHide()
}

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (documents.hasPending()) {
    documents.journalPending()
    event.preventDefault()
  }
}

let disconnect: (() => void) | undefined
onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('pagehide', onPageHide)
  window.addEventListener('beforeunload', onBeforeUnload)
  document.addEventListener('visibilitychange', onVisibility)
  document.addEventListener('fullscreenchange', onFullscreenChange)
  await library.load()
  if (library.status !== 'ready') return
  if (!settings.settings.restoreSession) workspace.closeOtherTabs('')
  workspace.pruneTabs()
  if (!workspace.activeId && workspace.tabs.length) workspace.activeId = workspace.tabs[0] ?? null
  if (workspace.activeId) void workspace.openDocument(workspace.activeId)
  disconnect = (await import('@/features/documents/coordination/coordinator')).startCoordination()
})

onBeforeUnmount(() => {
  disconnect?.()
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('pagehide', onPageHide)
  window.removeEventListener('beforeunload', onBeforeUnload)
  document.removeEventListener('visibilitychange', onVisibility)
  document.removeEventListener('fullscreenchange', onFullscreenChange)
})

// Close tabs whose documents went to Trash or were deleted.
watch(
  () => library.visibleItems,
  () => library.status === 'ready' && workspace.pruneTabs(),
)
</script>

<template>
  <div class="shell" :class="{ zen: workspace.zen }" :data-mode="workspace.mode">
    <div v-if="loading" class="app-loading-bar" role="progressbar" aria-label="Loading" />
    <a href="#main-content" class="skip-link">Skip to document</a>
    <AppHeader v-show="!workspace.zen" @toggle-fullscreen="toggleFullscreen" />

    <div class="shell-body">
      <Sidebar id="library-panel" label="Library" :resizing="resizingLibrary">
        <LibrarySidebar />
      </Sidebar>
      <ResizeHandle
        v-if="!sidebar.isMobile.value && sidebarOpen"
        label="Resize library"
        flush
        controls="library-panel"
        edge="right"
        :value="workspace.layout.libraryWidth"
        :min="LIBRARY_MIN"
        :max="LIBRARY_MAX"
        @resize="workspace.setLibraryWidth"
        @active="resizingLibrary = $event"
        @reset="workspace.setLibraryWidth(264)"
      />

      <main id="main-content" class="shell-main" tabindex="-1">
        <StorageNotice />
        <RecoveryBanner /><ConflictNotice />
        <DocumentTabs v-show="!workspace.zen && workspace.tabs.length" />
        <div class="shell-content">
          <KeepAlive v-if="library.status !== 'error'" :max="6">
            <InkPageStack
              v-if="workspace.activeId && notebooks.isInkView(workspace.activeId)"
              :key="`ink:${workspace.activeId}`"
              :view-id="workspace.activeId"
            />
            <DocumentEditor
              v-else-if="workspace.activeId"
              :key="workspace.activeId"
              :document-id="workspace.activeId"
            />
          </KeepAlive>
          <StorageError v-if="library.status === 'error'" />
          <LibraryBrowser v-else-if="!workspace.activeId" />
        </div>
        <button
          v-if="workspace.zen"
          type="button"
          class="zen-exit"
          aria-label="Leave distraction-free mode (Esc)"
          @click="workspace.zen = false"
        >
          <Minimize2 class="size-4" aria-hidden="true" />
        </button>
      </main>
      <!-- Says when selected items leave the library because of a change made elsewhere. -->
      <p class="sr-only" aria-live="polite" data-selection-announcer>
        {{ selection.announcement }}
      </p>
      <TrashConfirmDialog />
      <MoveDialog v-if="usedDialogs.has('move')" />
      <TagsDialog v-if="usedDialogs.has('tags')" />

      <template v-if="showPanel">
        <ResizeHandle
          label="Resize side panel"
          controls="side-panel"
          edge="left"
          :value="workspace.layout.outlineWidth"
          :min="OUTLINE_MIN"
          :max="OUTLINE_MAX"
          @resize="workspace.setOutlineWidth"
          @active="resizingPanel = $event"
          @reset="workspace.setOutlineWidth(280)"
        />
        <aside id="side-panel" class="side-panel" aria-label="Document panel">
          <RightPanel />
        </aside>
      </template>
    </div>

    <StatusBar v-show="!workspace.zen" />

    <Sheet v-if="!wide" v-model:open="workspace.mobilePanelOpen">
      <SheetContent side="right" class="mobile-panel">
        <SheetHeader class="sr-only">
          <SheetTitle>Document panel</SheetTitle>
          <SheetDescription>Outline, properties, pages and history</SheetDescription>
        </SheetHeader>
        <RightPanel />
      </SheetContent>
    </Sheet>

    <CommandPalette
      v-if="paletteMounted"
      @toggle-fullscreen="toggleFullscreen"
      @export-doc="onExport"
    />
    <SettingsDialog v-if="settingsMounted" />
    <CreateDialog v-if="createMounted" />
  </div>
</template>

<style scoped>
.shell {
  display: flex;
  flex-direction: column;
  height: 100dvh;
  width: 100%;
  background: var(--background);
  color: var(--foreground);
}
.shell-body {
  display: flex;
  flex: 1;
  min-height: 0;
}
.shell-main {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  outline: none;
}
.shell-content {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}
.side-panel {
  flex: none;
  width: var(--outline-w);
  min-height: 0;
  background: var(--background);
}
.skip-link {
  position: fixed;
  top: 0.5rem;
  left: 0.5rem;
  z-index: 70;
  padding: 0.5rem 0.75rem;
  border-radius: var(--radius);
  background: var(--primary);
  color: var(--primary-foreground);
  font-size: 0.8125rem;
  transform: translateY(-200%);
}
.skip-link:focus-visible {
  transform: none;
}
.zen-exit {
  position: absolute;
  top: calc(0.75rem + env(safe-area-inset-top));
  right: 1rem;
  z-index: 10;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  border-radius: var(--radius);
  color: var(--muted-foreground);
  opacity: 0.4;
  transition: opacity var(--dur-fast) var(--ease-out);
}
.zen-exit:hover,
.zen-exit:focus-visible {
  opacity: 1;
  background: var(--hover);
}
</style>

<style>
/* The sheet renders outside this component, so scoped styles would not reach it. */
.mobile-panel {
  width: min(22rem, 92vw);
  max-width: none;
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) 0;
  gap: 0;
}
</style>

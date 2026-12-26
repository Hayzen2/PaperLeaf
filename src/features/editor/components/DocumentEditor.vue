<script setup lang="ts">
import { EditorState, Selection } from '@tiptap/pm/state'
import { type Editor, EditorContent } from '@tiptap/vue-3'
import type { JSONContent } from '@tiptap/core'
import { createDocumentEditor } from '../createDocumentEditor'
import {
  computed,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { useDocumentStore } from '@/features/documents/documentStore'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import { kindLabels } from '@/features/library/types'
import { useInkStore } from '@/features/ink/inkStore'
import { useNotebookLookup } from '@/features/notebooks/useNotebookLookup'
import { useSettingsStore } from '@/features/settings/settingsStore'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import { pageNavigator, useEditorBridge } from '../editorBridgeStore'
import { ensureLanguage, languagesIn } from '../languages'
import { useEditorStats } from '../useEditorStats'
import { useSheetLayout } from '../useSheetLayout'
import EditorToolbar from './EditorToolbar.vue'
import FindReplaceBar from './FindReplaceBar.vue'
import HandwritingToolbar from '@/features/ink/components/HandwritingToolbar.vue'
import SmartPenPanel from '@/features/ink/components/SmartPenPanel.vue'
import SuggestionPopover from '@/features/writing/SuggestionPopover.vue'

const props = defineProps<{ documentId: string }>()

const documents = useDocumentStore()
const library = useLibraryStore()
const settings = useSettingsStore()
const workspace = useWorkspaceStore()
const bridge = useEditorBridge()
const ink = useInkStore()
const notebooks = useNotebookLookup()

const record = computed(() => documents.get(props.documentId))
const item = computed(() => library.get(props.documentId))
// At startup a handwritten note can open here before the library has loaded. Its page view then
// replaces this one, which stays in memory and must not take over Undo.
const isActive = computed(
  () => workspace.activeId === props.documentId && !notebooks.isInkView(props.documentId),
)
const findOpen = ref(false)
const ready = ref(false)
const desk = ref<HTMLDivElement>()
const sheet = ref<HTMLElement>()
const titleInput = ref<HTMLInputElement>()
const editorRef = shallowRef<Editor>()

const contentEl = ref<HTMLElement>()
const layout = useSheetLayout(() => record.value?.page, contentEl)
const { page, dims, paginated, pages, scrollTop, viewportHeight, boundaries, sheetStyle } = layout
const { scheduleStats, updateActiveHeading, stopStats } = useEditorStats({
  editor: editorRef,
  desk,
  pages,
  isActive,
})

let serializeTimer: ReturnType<typeof setTimeout> | null = null
let lastPushed: JSONContent | null = null
/** True while the editor holds edits that have not been pushed to the store. */
let unpushed = false

function pushContent() {
  if (serializeTimer) clearTimeout(serializeTimer)
  serializeTimer = null
  const editor = editorRef.value
  // Save only real edits. An editor that has not loaded yet must never overwrite the
  // stored text.
  if (!editor || editor.isDestroyed || !unpushed) return
  unpushed = false
  lastPushed = editor.getJSON()
  documents.update(props.documentId, { content: lastPushed })
}

function onEdit() {
  unpushed = true
  documents.markDirty(props.documentId)
  if (serializeTimer) clearTimeout(serializeTimer)
  serializeTimer = setTimeout(pushContent, Math.min(400, settings.settings.autosaveDelayMs))
  scheduleStats()
}

let composition = 0
function startComposition() {
  composition++
  documents.interact(props.documentId, true, 'composition')
}
function endComposition() {
  if (!composition) return
  const active = composition
  requestAnimationFrame(() => {
    if (composition !== active) return
    composition = 0
    pushContent()
    documents.interact(props.documentId, false, 'composition')
  })
}
let creating = false

watch(
  record,
  async (value) => {
    if (!value) return
    if (!editorRef.value) {
      if (creating) return
      creating = true
      const instance = await createDocumentEditor(value.content, {
        edited: onEdit,
        selectionChanged: scheduleStats,
      })
      const latest = documents.get(props.documentId)
      if (latest && latest.content !== value.content)
        instance.commands.setContent(latest.content, { emitUpdate: false })
      editorRef.value = instance
      ready.value = true
      if (isActive.value) activate()
      return
    }
    // A restore or recovery replaced the stored content: load it into the editor.
    const editor = editorRef.value
    if (value.content !== lastPushed) {
      const current = editor.getJSON()
      if (JSON.stringify(current) !== JSON.stringify(value.content)) {
        if (unpushed || documents.busy.has(props.documentId)) return
        void Promise.all(languagesIn(value.content).map((lang) => ensureLanguage(lang)))
        const doc = editor.schema.nodeFromJSON(value.content)
        const { plugins, selection } = editor.state
        const top = desk.value?.scrollTop
        editor.view.updateState(
          EditorState.create({
            doc,
            plugins,
            selection: Selection.near(doc.resolve(Math.min(doc.content.size, selection.head))),
          }),
        )
        if (desk.value && top !== undefined) desk.value.scrollTop = top
        lastPushed = value.content
        scheduleStats()
      }
    }
  },
  { immediate: true, flush: 'sync' },
)

const draft = computed(() => library.drafts.get(props.documentId))
const titleDraft = computed(
  () => draft.value?.draft ?? item.value?.title ?? record.value?.title ?? '',
)
function onTitle(value: string) {
  library.editTitle(props.documentId, value)
}
function onTitleKey(event: KeyboardEvent) {
  if (event.key === 'Enter' || (event.key === 'ArrowDown' && !event.shiftKey)) {
    event.preventDefault()
    editorRef.value?.commands.focus('start')
  }
}

let scrollFrame = 0
function onScroll() {
  if (scrollFrame) return
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0
    if (!desk.value) return
    scrollTop.value = desk.value.scrollTop
    viewportHeight.value = desk.value.clientHeight
    if (isActive.value) {
      bridge.currentPage = paginated.value
        ? Math.min(
            pages.value,
            Math.floor(
              (scrollTop.value / workspace.zoom + viewportHeight.value / 3) / dims.value.h,
            ) + 1,
          )
        : 1
      updateActiveHeading()
    }
  })
}

function onWheel(event: WheelEvent) {
  if (!(event.ctrlKey || event.metaKey) || workspace.mode === 'handwriting') return
  event.preventDefault()
  workspace.setZoom(workspace.zoom * (event.deltaY < 0 ? 1.08 : 0.92))
}

function scrollToPage(n: number) {
  if (!desk.value || !sheet.value) return
  desk.value.scrollTo({
    top: (sheet.value.offsetTop + (n - 1) * dims.value.h) * workspace.zoom - 8,
  })
}

let sheetObserver: ResizeObserver | null = null
let contentObserver: ResizeObserver | null = null
onMounted(() => {
  contentObserver = new ResizeObserver(() => {
    layout.measure()
    if (isActive.value) bridge.pages = pages.value
  })
  if (contentEl.value) contentObserver.observe(contentEl.value)
  sheetObserver = new ResizeObserver(() => onScroll())
  if (desk.value) sheetObserver.observe(desk.value)
})

watch(contentEl, (el, old) => {
  if (old) contentObserver?.unobserve(old)
  if (el) contentObserver?.observe(el)
})

watch(
  () => workspace.jumpRequest,
  (request) => {
    if (!request || request.id !== props.documentId) return
    const editor = editorRef.value
    if (!editor) return
    let index = -1
    let target = -1
    editor.state.doc.descendants((node, pos) => {
      if (target >= 0) return false
      if (node.type.name === 'heading' && ++index === request.headingIndex) target = pos
      return true
    })
    if (target < 0) return
    editor
      .chain()
      .focus()
      .setTextSelection(target + 1)
      .run()
    const dom = editor.view.nodeDOM(target) as HTMLElement | null
    dom?.scrollIntoView({
      block: 'start',
      behavior: settings.settings.reduceMotion ? 'auto' : 'smooth',
    })
  },
)

function activate() {
  if (editorRef.value) bridge.attach(props.documentId, editorRef.value)
  pageNavigator.scrollToPage = scrollToPage
  scheduleStats()
}

watch(isActive, (value) => {
  if (value) activate()
})

onActivated(() => {
  if (isActive.value) activate()
})
onDeactivated(() => {
  // The stroke must be in the editor before its content is pushed.
  ink.gesture.interrupt()
  pushContent()
})

documents.registerFlusher(props.documentId, pushContent)

onBeforeUnmount(() => {
  ink.gesture.interrupt()
  pushContent()
  documents.interact(props.documentId, false, 'composition')
  documents.unregisterFlusher(props.documentId)
  bridge.detach(props.documentId)
  sheetObserver?.disconnect()
  contentObserver?.disconnect()
  stopStats()
  if (draft.value) void library.commitTitle(props.documentId)
  if (scrollFrame) cancelAnimationFrame(scrollFrame)
  if (pageNavigator.scrollToPage === scrollToPage) pageNavigator.scrollToPage = null
  editorRef.value?.destroy()
})

function onPaneKey(event: KeyboardEvent) {
  const mod = event.ctrlKey || event.metaKey
  if (mod && !event.altKey && (event.key === 'f' || event.key === 'h')) {
    event.preventDefault()
    findOpen.value = true
  }
}

watch(
  () => workspace.findOpen,
  (open) => {
    if (open && isActive.value) {
      findOpen.value = true
      workspace.findOpen = false
    }
  },
)

const dock = computed(() => settings.settings.inkToolbarDock)
const showInkTop = computed(() => workspace.mode === 'handwriting' && dock.value === 'top')
const kindLabel = computed(() => (item.value ? kindLabels[item.value.kind] : 'Document'))
</script>

<template>
  <div class="editor-pane" :class="{ zen: workspace.zen }" @keydown="onPaneKey">
    <template v-if="ready && editorRef">
      <HandwritingToolbar v-if="showInkTop" :editor="editorRef" class="no-print" />
      <EditorToolbar
        v-else-if="!workspace.zen"
        :editor="editorRef"
        :find-open="findOpen"
        class="no-print"
        @toggle-find="findOpen = !findOpen"
      />
    </template>
    <div v-else-if="!workspace.zen" class="toolbar-skeleton" aria-hidden="true">
      <span v-for="n in 14" :key="n" class="tb-skel" />
    </div>

    <div
      ref="desk"
      data-scroll-root
      class="desk flex-1"
      :class="{ 'is-inking': workspace.mode === 'handwriting' }"
      @scroll.passive="onScroll"
      @wheel="onWheel"
    >
      <div class="desk-inner" :style="{ zoom: workspace.zoom }">
        <article
          ref="sheet"
          class="sheet"
          :data-template="page.template"
          :data-mode="paginated ? 'paginated' : 'continuous'"
          :style="sheetStyle"
          :aria-label="`${kindLabel}: ${titleDraft || 'Untitled'}`"
        >
          <div ref="contentEl" class="sheet-content">
            <input
              ref="titleInput"
              class="doc-title"
              :value="titleDraft"
              aria-label="Document title"
              placeholder="Untitled"
              spellcheck="true"
              lang="en"
              maxlength="200"
              :readonly="Boolean(item?.trashedAt)"
              @input="onTitle(($event.target as HTMLInputElement).value)"
              @keydown="onTitleKey"
            />
            <div
              v-if="draft && item && draft.expected !== item.title"
              role="status"
              class="text-sm text-muted-foreground"
            >
              Renamed to ‘{{ item.title }}’ in another tab
              <template v-if="draft.conflict !== undefined">
                <button class="btn-quiet" @click="library.keepTitle(documentId)">Keep mine</button>
                <button class="btn-quiet" @click="library.discardTitle(documentId)">
                  Use ‘{{ item.title }}’
                </button>
              </template>
            </div>
            <EditorContent
              v-if="ready && editorRef"
              :editor="editorRef"
              @compositionstart.capture="startComposition"
              @compositionend.capture="endComposition"
              @blur.capture="endComposition"
            />
            <div v-else class="editor-skeleton" aria-hidden="true">
              <span class="sk-line w-[92%]" />
              <span class="sk-line w-[86%]" />
              <span class="sk-line w-[95%]" />
              <span class="sk-line w-[60%]" />
              <span class="sk-gap" />
              <span class="sk-line w-[88%]" />
              <span class="sk-line w-[78%]" />
            </div>
          </div>
          <div
            v-for="n in boundaries"
            :key="n"
            class="page-boundary"
            :style="{ top: `${n * dims.h - 7}px` }"
            aria-hidden="true"
          >
            <span>{{ n + 1 }}</span>
          </div>
        </article>
        <p v-if="paginated" class="page-footnote no-print">
          {{ pages }} {{ pages === 1 ? 'page' : 'pages' }} · page breaks are approximate until
          export
        </p>
      </div>
    </div>

    <template v-if="ready && editorRef">
      <FindReplaceBar
        v-if="findOpen"
        :editor="editorRef"
        class="no-print"
        @close="findOpen = false"
      />
      <HandwritingToolbar
        v-if="workspace.mode === 'handwriting' && dock !== 'top'"
        :editor="editorRef"
        class="no-print"
      />
      <SmartPenPanel v-if="isActive" :editor="editorRef" class="no-print" />
      <SuggestionPopover v-if="isActive" :editor="editorRef" />
    </template>
  </div>
</template>

<style scoped>
.editor-pane {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
}
.desk-inner {
  padding: 1.5rem 1.5rem 4rem;
  min-height: 100%;
}
.desk.is-inking {
  overscroll-behavior: contain;
}
.sheet-content {
  position: relative;
  z-index: 2;
}
.page-footnote {
  margin: 0.75rem auto 0;
  width: var(--sheet-w);
  max-width: 100%;
  text-align: center;
  font-size: 0.6875rem;
  color: var(--muted-foreground);
}
.toolbar-skeleton {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  height: var(--toolbar-h);
  padding: 0 0.75rem;
  background: var(--paper);
  border-bottom: 1px solid var(--border);
  overflow: hidden;
}
.tb-skel {
  flex: none;
  width: 1.5rem;
  height: 1.25rem;
  border-radius: 3px;
  background: var(--hover);
}
.editor-skeleton {
  display: flex;
  flex-direction: column;
  gap: 0.85rem;
  padding-top: 0.4rem;
}
.sk-line {
  display: block;
  height: 0.8rem;
  border-radius: 3px;
  background: var(--hover);
  animation: sk-pulse 1.4s ease-in-out infinite;
}
.sk-gap {
  height: 0.6rem;
}
@keyframes sk-pulse {
  50% {
    opacity: 0.55;
  }
}
@media (max-width: 639px) {
  /* On phones the page is the screen: the sheet fills the desk edge to edge. */
  .desk-inner {
    display: flex;
    flex-direction: column;
    padding: 0;
  }
  .desk :deep(.sheet) {
    flex: 1 0 auto;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    width: 100%;
    padding-bottom: calc(var(--m-bottom) + 3rem);
  }
}
</style>

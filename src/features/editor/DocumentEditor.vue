<script setup lang="ts">
import { EditorState, Selection } from '@tiptap/pm/state'
import { Editor, EditorContent } from '@tiptap/vue-3'
import type { JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TextStyle, Color, FontFamily, FontSize } from '@tiptap/extension-text-style'
import TextAlign from '@tiptap/extension-text-align'
import Highlight from '@tiptap/extension-highlight'
import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { CharacterCount, Placeholder } from '@tiptap/extensions'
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
import { useDocumentStore } from '../documents/documentStore'
import { outlineOf } from '../documents/text'
import { useLibraryStore } from '../library/libraryStore'
import { kindLabels } from '../library/types'
import {
  normalizePageSettings,
  pageCount,
  pageDimensionsMm,
  pageDimensionsPx,
  mmToPx,
  visiblePageRange,
} from '../paper/paper'
import { useSettingsStore } from '../settings/settingsStore'
import { useWorkspaceStore } from '../workspace/workspaceStore'
import { pageNavigator, useEditorBridge } from './editorBridge'
import { ensureFont, fontById } from './fonts'
import { ensureLanguage, languagesIn } from './languages'
import { createCodeBlock } from './extensions/codeBlock'
import { FindReplace } from './extensions/findReplace'
import { BlockFormat } from './extensions/blockFormat'
import { InkBlock } from './extensions/inkBlock'
import { WritingAssist } from '../writing/writingAssist'
import { createAssistOptions } from '../writing/assistOptions'
import EditorToolbar from './components/EditorToolbar.vue'
import FindReplaceBar from './components/FindReplaceBar.vue'
import HandwritingToolbar from '../ink/HandwritingToolbar.vue'
import SmartPenPanel from '../ink/SmartPenPanel.vue'
import SuggestionPopover from '../writing/SuggestionPopover.vue'
import { useMediaQuery } from '@vueuse/core'

const props = defineProps<{ documentId: string }>()

const documents = useDocumentStore()
const library = useLibraryStore()
const settings = useSettingsStore()
const workspace = useWorkspaceStore()
const bridge = useEditorBridge()

const record = computed(() => documents.get(props.documentId))
const item = computed(() => library.get(props.documentId))
const isActive = computed(() => workspace.activeId === props.documentId)
const narrow = useMediaQuery('(max-width: 639px)')
const findOpen = ref(false)
const ready = ref(false)
const desk = ref<HTMLDivElement>()
const sheet = ref<HTMLElement>()
const titleInput = ref<HTMLInputElement>()
const editorRef = shallowRef<Editor>()

const page = computed(() =>
  normalizePageSettings({ ...settings.settings.defaultPage, ...record.value?.page }),
)
const dims = computed(() => pageDimensionsPx(page.value))
const paginated = computed(() => page.value.layout === 'paginated' && !narrow.value)
const sheetHeight = ref(0)
const pages = computed(() => (paginated.value ? pageCount(sheetHeight.value, dims.value.h) : 1))
const scrollTop = ref(0)
const viewportHeight = ref(800)
const range = computed(() =>
  paginated.value
    ? visiblePageRange(
        Math.max(0, scrollTop.value / workspace.zoom - 24),
        viewportHeight.value / workspace.zoom,
        dims.value.h,
        pages.value,
      )
    : { start: 0, end: 0 },
)
const boundaries = computed(() => {
  const out: number[] = []
  for (let i = Math.max(1, range.value.start); i < Math.min(pages.value, range.value.end + 1); i++)
    out.push(i)
  return out
})

const sheetStyle = computed(() => {
  const m = page.value.margins
  const pageWidthMm = pageDimensionsMm(page.value).w
  // Exact margins when the page fits; scaled with the sheet when the desk is
  // narrower than the page, so the text column never collapses.
  const margin = (mm: number) =>
    `clamp(16px, ${((mm / pageWidthMm) * 100).toFixed(3)}%, ${mmToPx(mm).toFixed(1)}px)`
  const font = fontById(settings.settings.defaultFont)
  return {
    '--sheet-w': `${dims.value.w}px`,
    '--sheet-min-h': paginated.value
      ? `${pages.value * dims.value.h}px`
      : narrow.value
        ? 'auto'
        : `${dims.value.h}px`,
    '--m-top': narrow.value ? '28px' : margin(m.top),
    '--m-right': narrow.value ? '20px' : margin(m.right),
    '--m-bottom': narrow.value ? '40px' : margin(m.bottom),
    '--m-left': narrow.value ? '20px' : margin(m.left),
    '--sheet-color': page.value.color ?? undefined,
    '--doc-font': font.stack,
    '--doc-size': `${settings.settings.defaultFontSize}px`,
    '--doc-lh': String(settings.settings.defaultLineHeight),
    color: page.value.color && isDarkPaper(page.value.color) ? '#eee5e8' : undefined,
  } as Record<string, string | undefined>
})

function isDarkPaper(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16)
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255
  return lum < 0.4
}

// ---- Editor -----------------------------------------------------------------

let serializeTimer: ReturnType<typeof setTimeout> | null = null
let statsTimer: ReturnType<typeof setTimeout> | null = null
let lastPushed: JSONContent | null = null
/** True while the editor holds edits that have not been pushed to the store. */
let unpushed = false

function pushContent() {
  if (serializeTimer) clearTimeout(serializeTimer)
  serializeTimer = null
  const editor = editorRef.value
  // Only serialise real edits: never overwrite stored content with an
  // unchanged (or not yet loaded) editor state on unmount or page hide.
  if (!editor || editor.isDestroyed || !unpushed) return
  unpushed = false
  lastPushed = editor.getJSON()
  documents.update(props.documentId, { content: lastPushed })
}

function scheduleStats() {
  if (statsTimer) clearTimeout(statsTimer)
  statsTimer = setTimeout(publishStats, 250)
}

function publishStats() {
  const editor = editorRef.value
  if (!editor || editor.isDestroyed || !isActive.value) return
  const storage = editor.storage.characterCount as { words: () => number; characters: () => number }
  bridge.words = storage.words()
  bridge.characters = storage.characters()
  const { from, to, empty } = editor.state.selection
  bridge.selectionWords = empty
    ? 0
    : (editor.state.doc.textBetween(from, to, ' ').match(/\S+/g)?.length ?? 0)
  bridge.outline = outlineOf(editor.getJSON())
  bridge.pages = pages.value
  updateActiveHeading()
}

function updateActiveHeading() {
  const editor = editorRef.value
  if (!editor || !desk.value) return
  const headings = [...editor.view.dom.querySelectorAll('h1, h2, h3, h4')]
  const top = desk.value.getBoundingClientRect().top + 80
  let active = -1
  headings.forEach((el, i) => {
    if (el.getBoundingClientRect().top <= top) active = i
  })
  bridge.activeHeading = active
}

async function createEditor(content: JSONContent) {
  // Load highlighting grammars used by this document before first paint.
  await Promise.all(languagesIn(content).map((lang) => ensureLanguage(lang)))
  void ensureFont(settings.settings.defaultFont)
  return new Editor({
    content,
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
        undoRedo: { depth: 300 },
      }),
      TextStyle,
      Color,
      FontFamily,
      FontSize,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Highlight,
      Image.configure({ allowBase64: true }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: true } }),
      CharacterCount,
      Placeholder.configure({
        placeholder: ({ node }) => (node.type.name === 'heading' ? 'Heading' : 'Start writing…'),
        showOnlyCurrent: true,
      }),
      createCodeBlock({
        lineNumbers: settings.settings.codeLineNumbers,
        wrap: settings.settings.codeWrap,
      }),
      FindReplace,
      BlockFormat,
      InkBlock,
      WritingAssist.configure(createAssistOptions()),
    ],
    editorProps: {
      attributes: {
        'aria-label': 'Document content',
        role: 'textbox',
        'aria-multiline': 'true',
        // Application spelling replaces native spellcheck to avoid double underlines.
        spellcheck: 'false',
        lang: 'en',
        class: 'tiptap',
      },
    },
    onUpdate: ({ transaction }) => {
      // Plugin normalisations (for example a trailing paragraph appended on
      // first focus) arrive as appended transactions after a selection-only
      // change. They are not edits, so they must not mark the document dirty.
      if (!transaction.docChanged) return
      unpushed = true
      documents.markDirty(props.documentId)
      if (serializeTimer) clearTimeout(serializeTimer)
      serializeTimer = setTimeout(pushContent, Math.min(400, settings.settings.autosaveDelayMs))
      scheduleStats()
    },
    onSelectionUpdate: scheduleStats,
  })
}

let composition = 0
function startComposition() {
  composition++
  documents.interact(props.documentId, true)
}
function endComposition() {
  if (!composition) return
  const active = composition
  requestAnimationFrame(() => {
    if (composition !== active) return
    composition = 0
    pushContent()
    documents.interact(props.documentId, false)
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
      const instance = await createEditor(value.content)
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

// ---- Title -------------------------------------------------------------------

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

// ---- Scrolling, pagination, zoom -------------------------------------------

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
const contentEl = ref<HTMLElement>()

function measure() {
  // Natural content height (title + editor + margins) determines the page count.
  const el = contentEl.value
  if (!el) return
  const m = page.value.margins
  sheetHeight.value = el.offsetHeight + mmToPx(m.top) + mmToPx(m.bottom)
}

onMounted(() => {
  contentObserver = new ResizeObserver(() => {
    measure()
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
  pushContent()
})

documents.registerFlusher(props.documentId, pushContent)

onBeforeUnmount(() => {
  pushContent()
  documents.unregisterFlusher(props.documentId)
  bridge.detach(props.documentId)
  sheetObserver?.disconnect()
  contentObserver?.disconnect()
  if (statsTimer) clearTimeout(statsTimer)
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

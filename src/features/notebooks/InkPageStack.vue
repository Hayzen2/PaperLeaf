<script setup lang="ts">
import {
  computed,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  reactive,
  ref,
  shallowRef,
  triggerRef,
  watch,
} from 'vue'
import { toast } from 'vue-sonner'
import { ArrowDown, ArrowUp, Copy, FileDown, FilePlus2, MoreHorizontal, Trash2 } from '@lucide/vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import ToolButton from '@/components/app/ToolButton.vue'
import { createId } from '../../lib/id'
import { useDocumentStore } from '../documents/documentStore'
import { useEditorBridge, type HistoryTarget } from '../editor/editorBridge'
import { useExport } from '../export/useExport'
import HandwritingToolbar from '../ink/HandwritingToolbar.vue'
import InkPaperLayer from '../ink/InkPaperLayer.vue'
import InkSurface from '../ink/InkSurface.vue'
import SmartPenPanel from '../ink/SmartPenPanel.vue'
import { decodeStroke, strokeBounds, unionBounds } from '../ink/geometry'
import { useInkStore } from '../ink/inkStore'
import type { EncodedStroke, InkConversion } from '../ink/types'
import { useLibraryStore } from '../library/libraryStore'
import { useLibraryActions } from '../library/useLibraryActions'
import { pageDimensionsPx } from '../paper/paper'
import { isDarkMode } from '../settings/theme'
import { useSettingsStore } from '../settings/settingsStore'
import { useWorkspaceStore } from '../workspace/workspaceStore'
import {
  PAGE_GAP,
  currentSlot,
  hasOverrides,
  layoutPages,
  pageGuideArea,
  pagePaper,
  readInkPage,
  slotsInView,
  writeInkPage,
  type InkPageData,
} from './notebooks'
import { InkHistory, isDefaultPageTitle } from './inkHistory'
import InkPageTools from './InkPageTools.vue'
import { useNotebooks } from './useNotebooks'

/**
 * A stack of full handwritten pages: every page of a handwritten note or
 * chapter, or a single handwritten page on its own. Page positions come from page
 * settings alone, so the stack never shifts while pages load. Only pages near
 * the viewport mount canvases, and only the active page gets a live canvas.
 */
const props = defineProps<{ viewId: string }>()

const workspace = useWorkspaceStore()
const library = useLibraryStore()
const documents = useDocumentStore()
const settings = useSettingsStore()
const bridge = useEditorBridge()
const ink = useInkStore()
const notebooks = useNotebooks()
const actions = useLibraryActions()
const runExport = useExport()

const isActive = computed(() => workspace.activeId === props.viewId)
const viewItem = computed(() => library.get(props.viewId))
const notebook = computed(() => notebooks.notebookOf(props.viewId))
/** The handwritten note or chapter shown, or the document a lone page belongs to. */
const pageDocument = computed(() =>
  notebooks.isHandwrittenDocument(viewItem.value)
    ? viewItem.value!
    : notebooks.documentOf(viewItem.value),
)
const pages = computed(() => notebooks.inkPagesFor(props.viewId))
const container = computed(() =>
  notebooks.isHandwrittenDocument(viewItem.value)
    ? viewItem.value!.id
    : (viewItem.value?.parentId ?? null),
)

const entries = computed(() =>
  pages.value.map((item) => {
    const s = notebooks.pageSettings(item)
    const { w, h } = pageDimensionsPx(s)
    const area = pageGuideArea(s)
    const paper = pagePaper(s)
    const ruled =
      paper.template === 'ruled' || paper.template === 'narrow' || paper.template === 'wide'
    return {
      item,
      width: w,
      height: h,
      paper,
      // Rules run edge to edge like notebook paper; dots and grids stay inside the margins.
      guideArea: {
        left: ruled ? 0 : area.left,
        top: area.top,
        width: ruled ? area.width : area.width - area.left - area.right,
        height: area.height - area.top - area.bottom,
      },
      marginX: area.left,
    }
  }),
)

// --- Layout and virtualisation -----------------------------------------------

const scroller = ref<HTMLElement>()
const deskWidth = ref(typeof window === 'undefined' ? 1024 : window.innerWidth)
const viewportHeight = ref(typeof window === 'undefined' ? 800 : window.innerHeight)
const scrollTop = ref(0)

const fit = computed(() => {
  const widest = Math.max(1, ...entries.value.map((e) => e.width))
  return Math.min(1, Math.max(0.2, (deskWidth.value - 32) / widest))
})
const zoom = computed(() => workspace.zoom * fit.value)
const layout = computed(() =>
  layoutPages(
    entries.value.map((e) => ({ id: e.item.id, width: e.width, height: e.height })),
    zoom.value,
  ),
)
const mountedRange = computed(() =>
  slotsInView(layout.value.slots, scrollTop.value, viewportHeight.value, viewportHeight.value),
)
const current = computed(() =>
  currentSlot(layout.value.slots, scrollTop.value, viewportHeight.value),
)

let scrollFrame = 0
function onScroll() {
  if (scrollFrame) return
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0
    scrollTop.value = scroller.value?.scrollTop ?? 0
  })
}

// Keep the reader on the same spot of the same page when zoom or fit changes.
watch(zoom, (next, previous) => {
  const el = scroller.value
  if (!el || !previous) return
  el.scrollTop = el.scrollTop * (next / previous)
  scrollTop.value = el.scrollTop
})

function onWheel(event: WheelEvent) {
  if (!(event.ctrlKey || event.metaKey)) return
  event.preventDefault()
  setZoom(workspace.zoom + (event.deltaY < 0 ? 0.1 : -0.1))
}

function setZoom(next: number) {
  workspace.setZoom(next)
}

function zoomBy(direction: -1 | 0 | 1) {
  setZoom(direction === 0 ? 1 : workspace.zoom + direction * 0.1)
}

// --- Page records -------------------------------------------------------------

/** Strokes of loaded pages. Only pages near the viewport stay loaded. */
const data = shallowRef(new Map<string, InkPageData>())
const failed = shallowRef(new Set<string>())
const loading = new Set<string>()

function setData(id: string, value: InkPageData | null) {
  if (value) data.value.set(id, value)
  else data.value.delete(id)
  triggerRef(data)
}

async function load(id: string) {
  if (data.value.has(id) || loading.has(id)) return
  loading.add(id)
  try {
    const record = await documents.open(id)
    if (record) setData(id, readInkPage(record.content))
    else {
      failed.value.add(id)
      triggerRef(failed)
    }
  } finally {
    loading.delete(id)
  }
}

/** Loads pages within two screens of the viewport; releases those beyond five. */
function syncLoaded() {
  const slots = layout.value.slots
  const vh = viewportHeight.value
  const near = slotsInView(slots, scrollTop.value, vh, vh * 2)
  for (let i = near.start; i < near.end; i++) void load(slots[i]!.id)
  const keep = slotsInView(slots, scrollTop.value, vh, vh * 5)
  const keepIds = new Set(slots.slice(keep.start, keep.end).map((s) => s.id))
  for (const id of [...data.value.keys()]) {
    // Never drop a page with unsaved strokes; its save is still pending.
    if (
      keepIds.has(id) ||
      documents.statusOf(id) !== 'saved' ||
      documents.busy.has(id) ||
      documents.blocked(id)
    )
      continue
    setData(id, null)
    if (!workspace.tabs.includes(id)) documents.close(id)
  }
}
watch([() => layout.value, scrollTop, viewportHeight], syncLoaded, { immediate: true })

// --- Editing and history --------------------------------------------------------

const history = new InkHistory()
const historyTarget: { -readonly [K in keyof HistoryTarget]: HistoryTarget[K] } = reactive({
  canUndo: false,
  canRedo: false,
  undo: () => void stepHistory('undo'),
  redo: () => void stepHistory('redo'),
})

function syncHistoryFlags() {
  historyTarget.canUndo = history.canUndo
  historyTarget.canRedo = history.canRedo
}

function write(id: string, next: InkPageData) {
  setData(id, next)
  documents.update(id, { content: writeInkPage(documents.get(id)?.content, next) })
}

function apply(id: string, next: InkPageData) {
  const before = data.value.get(id)
  if (!before) return
  history.push({ pageId: id, before, after: next })
  syncHistoryFlags()
  write(id, next)
}

function onCommit(id: string, strokes: EncodedStroke[]) {
  const before = data.value.get(id)
  if (before) apply(id, { ...before, strokes })
}

async function stepHistory(direction: 'undo' | 'redo') {
  if (ink.drawing) return
  const entry = direction === 'undo' ? history.undo() : history.redo()
  syncHistoryFlags()
  if (!entry) return
  if (!data.value.has(entry.pageId)) await load(entry.pageId)
  if (!data.value.has(entry.pageId)) return
  write(entry.pageId, direction === 'undo' ? entry.before : entry.after)
  scrollToPage(entry.pageId, true)
}

// Forget history for pages that left this view (deleted or moved).
watch(pages, (list) => {
  history.forget(new Set(list.map((p) => p.id)))
  syncHistoryFlags()
})

// --- Smart Pen conversion on the page -------------------------------------------

function convert(pageId: string, strokeIds: string[], text: string, font: string): string | null {
  const page = data.value.get(pageId)
  const clean = text.trim()
  if (!page || !clean) return null
  const ids = new Set(strokeIds)
  const removed = page.strokes.filter((s) => ids.has(s.i))
  if (removed.length !== ids.size || !removed.length) return null
  const b = unionBounds(removed.map((s) => strokeBounds(decodeStroke(s))))!
  const conversion: InkConversion = {
    id: createId('conv'),
    text: clean,
    strokes: removed,
    at: Date.now(),
    box: { x: b.minX, y: b.minY, w: b.maxX - b.minX, h: b.maxY - b.minY },
    font,
  }
  apply(pageId, {
    strokes: page.strokes.filter((s) => !ids.has(s.i)),
    conversions: [...page.conversions, conversion],
  })
  return conversion.id
}

function restoreConversion(conversionId: string) {
  for (const [pageId, page] of data.value) {
    const conversion = page.conversions.find((c) => c.id === conversionId)
    if (!conversion) continue
    apply(pageId, {
      strokes: [...page.strokes, ...conversion.strokes],
      conversions: page.conversions.filter((c) => c.id !== conversionId),
    })
    return
  }
}

function textStyle(conversion: InkConversion) {
  const box = conversion.box ?? { x: 0, y: 0, w: 200, h: 24 }
  const z = zoom.value
  const size = Math.min(56, Math.max(12, box.h * 0.62))
  return {
    left: `${box.x * z}px`,
    top: `${box.y * z}px`,
    fontSize: `${size * z}px`,
    fontFamily: conversion.font ?? undefined,
  }
}

// --- Page actions ------------------------------------------------------------------

async function renumber() {
  const parentId = container.value
  if (!parentId) return
  const list = library.children(parentId).filter(notebooks.isInkPage)
  for (const [i, page] of list.entries()) {
    const title = `Page ${i + 1}`
    if (isDefaultPageTitle(page.title) && page.title !== title) await library.rename(page.id, title)
  }
}

async function guarded(label: string, task: () => Promise<unknown>) {
  try {
    await workspace.track(task())
  } catch (cause) {
    toast.error(label, { description: cause instanceof Error ? cause.message : 'Storage error.' })
  }
}

function addPage(afterId?: string) {
  const parentId = container.value
  if (!parentId) return
  const after = afterId ?? pages.value.at(-1)?.id ?? null
  void guarded('Could not add a page', async () => {
    const page = await notebooks.createInkPage(parentId, after)
    await renumber()
    await nextTick()
    if (notebooks.viewFor(page.id) === props.viewId) {
      scrollToPage(page.id)
      focusPage(page.id)
    } else await workspace.openDocument(page.id)
  })
}

function duplicatePage(id: string) {
  void guarded('Could not duplicate the page', async () => {
    await documents.flush(id)
    const copy = await library.duplicate(id)
    await renumber()
    if (copy) {
      await nextTick()
      scrollToPage(copy.id)
      focusPage(copy.id)
    }
  })
}

function siblingIndex(id: string): { parentId: string; index: number; count: number } | null {
  const page = library.get(id)
  if (!page?.parentId) return null
  const siblings = library.children(page.parentId)
  return {
    parentId: page.parentId,
    index: siblings.findIndex((s) => s.id === id),
    count: siblings.length,
  }
}

function movePage(id: string, delta: -1 | 1) {
  const at = siblingIndex(id)
  if (!at) return
  const target = at.index + delta
  if (target < 0 || target >= at.count) return
  void guarded('Could not move the page', async () => {
    await notebooks.placeAt(id, at.parentId, target)
    await renumber()
    await nextTick()
    scrollToPage(id)
    focusPage(id)
  })
}

async function deletePage(id: string) {
  await documents.flush(id)
  await actions.trash(id)
  await renumber()
  focusPage(null)
}

function exportPdf() {
  void runExport('pdf', props.viewId)
}

// --- Scrolling to pages ---------------------------------------------------------------

/**
 * Keeps keyboard focus on the page an action affected. The page menu does not
 * return focus to its trigger, which would scroll back to the old page.
 */
function focusPage(id: string | null) {
  requestAnimationFrame(() => {
    const target = id
      ? scroller.value?.querySelector<HTMLElement>(`[data-page-id="${id}"] .ink-page-menu`)
      : null
    ;(target ?? scroller.value)?.focus({ preventScroll: true })
  })
}

function scrollToPage(id: string, onlyIfHidden = false) {
  const el = scroller.value
  const slot = layout.value.slots.find((s) => s.id === id)
  if (!el || !slot) return
  if (
    onlyIfHidden &&
    slot.top + slot.height > el.scrollTop &&
    slot.top < el.scrollTop + el.clientHeight
  )
    return
  el.scrollTo({
    top: Math.max(0, slot.top - PAGE_GAP),
    behavior: settings.settings.reduceMotion ? 'auto' : 'smooth',
  })
}

watch(
  () => workspace.pageJump,
  async (jump) => {
    if (!jump || jump.viewId !== props.viewId) return
    await nextTick()
    scrollToPage(jump.pageId)
    ink.activeBlockId = jump.pageId
    workspace.pageJump = null
  },
  { immediate: true },
)

// --- Activation ---------------------------------------------------------------------

/** The page being written on when it is in view, otherwise the page in view. */
const currentPage = computed(() => {
  const slots = layout.value.slots
  const top = scrollTop.value
  const bottom = top + viewportHeight.value
  const activeIndex = pages.value.findIndex((p) => p.id === ink.activeBlockId)
  const slot = slots[activeIndex]
  if (slot && slot.top < bottom && slot.top + slot.height > top) return pages.value[activeIndex]!
  return pages.value[current.value] ?? null
})
const pageIndex = computed(() =>
  Math.max(
    0,
    pages.value.findIndex((p) => p.id === currentPage.value?.id),
  ),
)
const overriddenCount = computed(() => pages.value.filter(hasOverrides).length)

function activate() {
  bridge.attachHistory(props.viewId, historyTarget)
  bridge.inkPageId = currentPage.value?.id ?? null
  // Handwritten pages always show the handwriting tools.
  workspace.mode = 'handwriting'
}

function deactivate() {
  bridge.detach(props.viewId)
  if (!notebooks.isInkView(workspace.activeId)) workspace.mode = 'write'
}

watch(isActive, (value) => (value ? activate() : deactivate()))
watch(
  () => currentPage.value?.id ?? null,
  (id) => {
    if (isActive.value && bridge.documentId === props.viewId) bridge.inkPageId = id
  },
)

// A restored page version replaces the record: show it and drop stale undo steps.
watch(
  () => documents.replaced,
  (change) => {
    if (!change || !data.value.has(change.id)) return
    const record = documents.get(change.id)
    if (record) setData(change.id, readInkPage(record.content))
    history.forget(new Set(pages.value.map((p) => p.id).filter((id) => id !== change.id)))
    syncHistoryFlags()
  },
  { flush: 'sync' },
)
onActivated(() => isActive.value && activate())
onDeactivated(() => deactivate())

let resizeObserver: ResizeObserver | null = null
onMounted(() => {
  if (isActive.value) activate()
  const el = scroller.value!
  resizeObserver = new ResizeObserver(([entry]) => {
    deskWidth.value = Math.round(entry!.contentRect.width)
    viewportHeight.value = Math.round(entry!.contentRect.height)
  })
  resizeObserver.observe(el)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  if (scrollFrame) cancelAnimationFrame(scrollFrame)
  if (isActive.value) deactivate()
  for (const id of data.value.keys()) {
    if (!workspace.tabs.includes(id)) documents.close(id)
  }
})

const dock = computed(() => settings.settings.inkToolbarDock)
const inkActive = computed(() => isActive.value && workspace.mode === 'handwriting')
</script>

<template>
  <div class="ink-stack" :class="{ zen: workspace.zen }">
    <HandwritingToolbar v-if="dock === 'top'" :history="historyTarget" class="no-print">
      <template #page="{ side, vertical }">
        <InkPageTools
          :page="currentPage"
          :document="pageDocument"
          :notebook="notebook"
          :page-index="pageIndex"
          :page-total="pages.length"
          :zoom="workspace.zoom"
          :side="side"
          :vertical="vertical"
          :overridden-count="overriddenCount"
          @add-page="addPage(currentPage?.id)"
          @zoom="zoomBy"
        />
      </template>
      <template #insert="{ side }">
        <ToolButton label="Export as PDF" :side="side" @click="exportPdf">
          <FileDown aria-hidden="true" />
        </ToolButton>
      </template>
    </HandwritingToolbar>

    <div
      ref="scroller"
      class="ink-desk"
      data-scroll-root
      tabindex="-1"
      :aria-label="`${viewItem?.title ?? 'Handwritten pages'}, ${pages.length} ${pages.length === 1 ? 'page' : 'pages'}`"
      role="region"
      @scroll.passive="onScroll"
      @wheel="onWheel"
    >
      <div
        class="ink-stack"
        :style="{ height: `${layout.total}px`, minWidth: `${layout.maxWidth + 32}px` }"
      >
        <section
          v-for="(slot, i) in layout.slots"
          :key="slot.id"
          class="ink-page"
          :class="{ 'is-current': currentPage?.id === slot.id }"
          :style="{
            top: `${slot.top}px`,
            width: `${slot.width}px`,
            height: `${slot.height}px`,
            marginLeft: `${-slot.width / 2}px`,
          }"
          :data-page-id="slot.id"
          :aria-label="`Page ${i + 1} of ${layout.slots.length}`"
        >
          <header class="ink-page-head no-print">
            <span class="truncate">
              Page {{ i + 1
              }}<template v-if="!isDefaultPageTitle(entries[i]!.item.title)">
                · {{ entries[i]!.item.title }}</template
              >
              <span v-if="hasOverrides(entries[i]!.item)" class="text-muted-foreground">
                · own paper</span
              >
            </span>
            <DropdownMenu>
              <DropdownMenuTrigger as-child>
                <button
                  type="button"
                  class="ink-page-menu"
                  :aria-label="`Actions for page ${i + 1}`"
                >
                  <MoreHorizontal class="size-4" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                class="w-48"
                @close-auto-focus="(e: Event) => e.preventDefault()"
              >
                <DropdownMenuItem @select="addPage(slot.id)">
                  <FilePlus2 class="size-4" aria-hidden="true" /> Insert page after
                </DropdownMenuItem>
                <DropdownMenuItem @select="duplicatePage(slot.id)">
                  <Copy class="size-4" aria-hidden="true" /> Duplicate page
                </DropdownMenuItem>
                <DropdownMenuItem
                  :disabled="(siblingIndex(slot.id)?.index ?? 0) <= 0"
                  @select="movePage(slot.id, -1)"
                >
                  <ArrowUp class="size-4" aria-hidden="true" /> Move up
                </DropdownMenuItem>
                <DropdownMenuItem
                  :disabled="
                    (siblingIndex(slot.id)?.index ?? 0) >= (siblingIndex(slot.id)?.count ?? 1) - 1
                  "
                  @select="movePage(slot.id, 1)"
                >
                  <ArrowDown class="size-4" aria-hidden="true" /> Move down
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" @select="deletePage(slot.id)">
                  <Trash2 class="size-4" aria-hidden="true" /> Delete page
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </header>

          <template v-if="i >= mountedRange.start && i < mountedRange.end">
            <InkSurface
              v-if="data.has(slot.id)"
              :surface-id="slot.id"
              :strokes="data.get(slot.id)!.strokes"
              :paper="entries[i]!.paper"
              :zoom="zoom"
              :active="inkActive"
              :view-width="slot.width"
              :view-height="slot.height"
              :pannable="false"
              :growable="false"
              live-only-when-active
              :label="`Page ${i + 1}`"
              :guide-area="entries[i]!.guideArea"
              :margin-x="entries[i]!.marginX"
              @commit="(strokes) => onCommit(slot.id, strokes)"
              @zoom="(z) => setZoom(z / fit)"
            >
              <span
                v-for="conversion in data.get(slot.id)!.conversions.filter((c) => c.box)"
                :key="conversion.id"
                class="ink-text"
                :style="textStyle(conversion)"
                >{{ conversion.text }}</span
              >
            </InkSurface>
            <div v-else class="ink-page-placeholder">
              <InkPaperLayer
                :paper="entries[i]!.paper"
                :block-id="`ph-${slot.id}`"
                :zoom="zoom"
                :pan="{ x: 0, y: 0 }"
                :dark="isDarkMode"
                :area="entries[i]!.guideArea"
                :margin-x="entries[i]!.marginX"
              />
              <span v-if="failed.has(slot.id)" class="ink-page-error" role="alert"
                >This page could not be read from browser storage.</span
              >
            </div>
          </template>
        </section>
      </div>

      <div v-if="!pages.length" class="ink-empty">
        <p class="text-sm text-muted-foreground">This chapter has no pages yet.</p>
        <button type="button" class="btn-primary mt-3 h-9 px-4" @click="addPage()">
          <FilePlus2 class="size-4" aria-hidden="true" /> Add page
        </button>
      </div>
    </div>

    <HandwritingToolbar v-if="dock !== 'top'" :history="historyTarget" class="no-print">
      <template #page="{ side, vertical }">
        <InkPageTools
          :page="currentPage"
          :document="pageDocument"
          :notebook="notebook"
          :page-index="pageIndex"
          :page-total="pages.length"
          :zoom="workspace.zoom"
          :side="side"
          :vertical="vertical"
          :overridden-count="overriddenCount"
          @add-page="addPage(currentPage?.id)"
          @zoom="zoomBy"
        />
      </template>
    </HandwritingToolbar>

    <SmartPenPanel
      v-if="isActive"
      :page-strokes="(id) => data.get(id)?.strokes"
      :convert="convert"
      :restore="restoreConversion"
      class="no-print"
    />
  </div>
</template>

<style scoped>
.ink-stack {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--background);
}
.ink-desk {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  outline: none;
}
.ink-stack {
  position: relative;
  width: 100%;
}
.ink-page {
  position: absolute;
  left: 50%;
  background: var(--paper);
  border: 1px solid var(--border);
  border-radius: 2px;
  box-shadow: 0 1px 2px rgb(33 30 33 / 0.06);
  /* Layout containment only: paint containment would clip the page header. */
  contain: layout style;
}
.ink-page.is-current {
  border-color: var(--border-strong);
}
.ink-page-head {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  height: 26px;
  padding: 0 2px;
  font: 500 0.6875rem var(--font-ui);
  color: var(--muted-foreground);
}
.ink-page.is-current .ink-page-head {
  color: var(--foreground);
}
.ink-page-menu {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: calc(var(--radius) - 2px);
  color: var(--muted-foreground);
}
.ink-page-menu:hover,
.ink-page-menu:focus-visible {
  background: var(--hover);
  color: var(--foreground);
}
@media (pointer: coarse) {
  .ink-page-menu {
    width: 2.25rem;
    height: 1.625rem;
  }
}
.ink-page-placeholder {
  position: absolute;
  inset: 0;
}
.ink-page-error {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 1rem;
  font: 400 0.8125rem var(--font-ui);
  color: var(--destructive);
  text-align: center;
}
.ink-text {
  position: absolute;
  max-width: 100%;
  line-height: 1.2;
  white-space: pre-wrap;
  color: var(--foreground);
  pointer-events: none;
}
.ink-empty {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  justify-items: center;
  text-align: center;
}
</style>

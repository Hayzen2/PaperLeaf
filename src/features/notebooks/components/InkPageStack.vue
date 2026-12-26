<script setup lang="ts">
import {
  computed,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  watch,
} from 'vue'
import { FileDown, FilePlus2 } from '@lucide/vue'
import ToolButton from '@/components/app/ToolButton.vue'
import { useEditorBridge } from '@/features/editor/editorBridgeStore'
import { useExport } from '@/features/export/useExport'
import HandwritingToolbar from '@/features/ink/components/HandwritingToolbar.vue'
import InkPaperLayer from '@/features/ink/components/InkPaperLayer.vue'
import InkSurface from '@/features/ink/components/InkSurface.vue'
import SmartPenPanel from '@/features/ink/components/SmartPenPanel.vue'
import { useInkStore } from '@/features/ink/inkStore'
import type { EncodedStroke, InkConversion } from '@/features/ink/types'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import { pageDimensionsPx } from '@/features/paper/paper'
import { isDarkMode } from '@/features/settings/theme'
import { useSettingsStore } from '@/features/settings/settingsStore'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import { currentSlot, layoutPages, PAGE_GAP, slotsInView } from '../pageStack/pageStackLayout'
import { hasOverrides, pageGuideArea, pagePaper } from '../pageSettings'
import { InkHistory } from '../pageStack/inkHistory'
import { isDefaultPageTitle } from '../pageStack/inkPageContent'
import { convertStrokes, restoreStrokes } from '../pageStack/strokeConversion'
import { useInkPageActions } from '../pageStack/useInkPageActions'
import { useInkPageHistory } from '../pageStack/useInkPageHistory'
import { useInkPageRecords } from '../pageStack/useInkPageRecords'
import InkPageMenu from './InkPageMenu.vue'
import InkPageTools from './InkPageTools.vue'
import { useNotebooks } from '../useNotebooks'

/**
 * A scrolling stack of full handwritten pages. Page positions come from the page
 * settings, so nothing shifts while pages load, and only pages near the viewport
 * have canvases.
 */
const props = defineProps<{ viewId: string }>()

const workspace = useWorkspaceStore()
const library = useLibraryStore()
const settings = useSettingsStore()
const bridge = useEditorBridge()
const ink = useInkStore()
const notebooks = useNotebooks()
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
  if (!el || !previous || anchored) return
  el.scrollTop = el.scrollTop * (next / previous)
  scrollTop.value = el.scrollTop
})

/** True while a pinch sets the scroll position itself. */
let anchored = false

/** Zooms so that the paper at `anchor` stays there, as far as the scroll limits allow. */
async function zoomPageTo(id: string, next: number, anchor?: { clientX: number; clientY: number }) {
  const pageBox = () =>
    scroller.value?.querySelector(`[data-page-id="${CSS.escape(id)}"]`)?.getBoundingClientRect()
  const before = pageBox()
  if (!anchor || !before) {
    setZoom(next)
    return
  }
  const x = (anchor.clientX - before.left) / before.width
  const y = (anchor.clientY - before.top) / before.height
  anchored = true
  setZoom(next)
  await nextTick()
  anchored = false
  const after = pageBox()
  if (!after) return
  scroller.value?.scrollBy({
    left: after.left + x * after.width - anchor.clientX,
    top: after.top + y * after.height - anchor.clientY,
    behavior: 'instant',
  })
}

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

const slots = computed(() => layout.value.slots)
const history = new InkHistory()
const records = useInkPageRecords({ slots, scrollTop, height: viewportHeight }, history)
const { data, failed } = records
const { historyTarget, apply } = useInkPageHistory(
  records,
  pages,
  (id) => scrollToPage(id, true),
  history,
)

function onCommit(id: string, strokes: EncodedStroke[]) {
  const before = data.value.get(id)
  if (before) apply(id, { ...before, strokes })
}

function convert(pageId: string, strokeIds: string[], text: string, font: string): string | null {
  const page = data.value.get(pageId)
  const clean = text.trim()
  const result = page && clean ? convertStrokes(page, strokeIds, clean, font) : null
  if (!result) return null
  apply(pageId, result.page)
  return result.conversionId
}

function restoreConversion(conversionId: string) {
  for (const [pageId, page] of data.value) {
    const restored = restoreStrokes(page, conversionId)
    if (!restored) continue
    apply(pageId, restored)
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

const { addPage, duplicatePage, siblingIndex, movePage, deletePage } = useInkPageActions({
  id: () => props.viewId,
  pages,
  parentId: container,
  scrollToPage,
  focusPage,
})

function exportPdf() {
  void runExport('pdf', props.viewId)
}

/**
 * Keeps keyboard focus on the page an action changed. Returning focus to the
 * page menu instead would scroll back to the old page.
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

onActivated(() => isActive.value && activate())
onDeactivated(() => {
  ink.gesture.interrupt()
  deactivate()
})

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
  // The stroke must reach the store before its record is closed.
  ink.gesture.interrupt()
  resizeObserver?.disconnect()
  if (scrollFrame) cancelAnimationFrame(scrollFrame)
  if (isActive.value) deactivate()
  records.closeAll()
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
            <InkPageMenu
              :number="i + 1"
              :position="siblingIndex(slot.id)"
              @insert="addPage(slot.id)"
              @duplicate="duplicatePage(slot.id)"
              @move="movePage(slot.id, $event)"
              @remove="deletePage(slot.id)"
            />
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
              @zoom="(next, anchor) => zoomPageTo(slot.id, next / fit, anchor)"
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

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Trash2, ScanText, X } from '@lucide/vue'
import { createId } from '../../lib/id'
import { isDarkMode } from '../settings/theme'
import { useSettingsStore } from '../settings/settingsStore'
import type { InkPaper } from '../paper/guidelines'
import {
  decodeStroke,
  encodeStroke,
  hitStroke,
  shapePoints,
  simplify,
  strokeBounds,
  strokeInLasso,
  translateStroke,
  unionBounds,
  type Bounds,
} from './geometry'
import { canvasScale, drawStroke } from './renderer'
import { useInkStore } from './inkStore'
import { useSmartPenStore } from './smartPenStore'
import InkPaperLayer from './InkPaperLayer.vue'
import type { EncodedStroke, InkStroke, StrokePoint } from './types'

/**
 * The drawing engine shared by handwriting areas and full handwritten pages:
 * a guideline layer, a base canvas of committed strokes and a live canvas for
 * the stroke in progress, lasso and moves. Strokes stay editable vectors; the
 * parent persists them from the `commit` event.
 */
const props = withDefaults(
  defineProps<{
    surfaceId: string
    strokes: EncodedStroke[]
    paper: InkPaper
    zoom: number
    active: boolean
    /** CSS height in px. Pages also pass a fixed CSS width. */
    viewHeight: number
    viewWidth?: number
    /** Handwriting areas pan with Space or the middle button; pages scroll instead. */
    pannable?: boolean
    /** Handwriting areas grow when writing reaches the bottom. */
    growable?: boolean
    /** Allocate the live canvas only while this surface is the active one. */
    liveOnlyWhenActive?: boolean
    label: string
    guideArea?: { left: number; top: number; width: number; height: number }
    marginX?: number
  }>(),
  {
    viewWidth: undefined,
    pannable: true,
    growable: true,
    liveOnlyWhenActive: false,
    guideArea: undefined,
    marginX: undefined,
  },
)
const emit = defineEmits<{
  commit: [strokes: EncodedStroke[], extraHeight: number]
  zoom: [next: number]
}>()

import { useDocumentStore } from '../documents/documentStore'
import { useWorkspaceStore } from '../workspace/workspaceStore'
const documents = useDocumentStore()
const workspace = useWorkspaceStore()
let drawingId: string | null = null
function owner() {
  return props.liveOnlyWhenActive ? props.surfaceId : workspace.activeId
}
function finishDrawing() {
  if (drawingId) documents.interact(drawingId, false)
  drawingId = null
}
function hidden() {
  if (document.hidden && drawingId) onPointerUp()
}
const ink = useInkStore()
const smart = useSmartPenStore()
const settings = useSettingsStore()

const wrapper = ref<HTMLDivElement>()
const baseCanvas = ref<HTMLCanvasElement>()
const liveCanvas = ref<HTMLCanvasElement>()
const observedWidth = ref(0)
const width = computed(() => props.viewWidth ?? observedWidth.value)
const height = computed(() => props.viewHeight)
const visible = ref(true)
const zoom = computed(() => props.zoom)
const pan = ref({ x: 0, y: 0 })
const active = computed(() => props.active)
const isCurrent = computed(() => ink.activeBlockId === props.surfaceId)

const strokes = computed<InkStroke[]>(() => props.strokes.map(decodeStroke))

// Gesture state (non-reactive where possible to keep pointer handling cheap).
let current: InkStroke | null = null
let shapeStart: { x: number; y: number } | null = null
let lasso: { x: number; y: number }[] | null = null
let moveFrom: { x: number; y: number } | null = null
let moveDelta = { x: 0, y: 0 }
let panFrom: { x: number; y: number; px: number; py: number } | null = null
const erased = new Set<string>()
const touches = new Map<number, { x: number; y: number }>()
let pinch: { distance: number; zoom: number } | null = null
let frame = 0
let smartTimer: ReturnType<typeof setTimeout> | null = null
let spaceDown = false

const selection = shallowRef<string[]>([])
const selectionBounds = computed<Bounds | null>(() => {
  if (!selection.value.length) return null
  const ids = new Set(selection.value)
  return unionBounds(strokes.value.filter((s) => ids.has(s.id)).map(strokeBounds))
})
const selectionStyle = computed(() => {
  const b = selectionBounds.value
  if (!b) return {}
  const z = zoom.value
  return {
    left: `${b.minX * z + pan.value.x - 4}px`,
    top: `${b.minY * z + pan.value.y - 4}px`,
    width: `${(b.maxX - b.minX) * z + 8}px`,
    height: `${(b.maxY - b.minY) * z + 8}px`,
  }
})

const touchAction = computed(() => (active.value ? 'none' : 'auto'))
const cursor = computed(() => {
  if (!active.value) return 'default'
  if (ink.tool === 'eraser') return 'cell'
  return 'crosshair'
})

function sizeCanvas(canvas: HTMLCanvasElement | undefined, live = false) {
  if (!canvas) return
  const scale = canvasScale(width.value, height.value)
  const on = visible.value && (!live || !props.liveOnlyWhenActive || isCurrent.value)
  const w = on ? Math.max(1, Math.round(width.value * scale)) : 0
  const h = on ? Math.max(1, Math.round(height.value * scale)) : 0
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
}

function contextFor(canvas: HTMLCanvasElement | undefined) {
  if (!canvas?.width) return null
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const scale = canvas.width / Math.max(1, width.value)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.setTransform(
    scale * zoom.value,
    0,
    0,
    scale * zoom.value,
    scale * pan.value.x,
    scale * pan.value.y,
  )
  return ctx
}

function drawBase() {
  if (!visible.value) return
  sizeCanvas(baseCanvas.value)
  const ctx = contextFor(baseCanvas.value)
  if (!ctx) return
  const moving = new Set(moveFrom ? selection.value : [])
  for (const stroke of strokes.value) {
    if (erased.has(stroke.id) || moving.has(stroke.id)) continue
    drawStroke(ctx, stroke, isDarkMode.value)
  }
}

function drawLive() {
  frame = 0
  sizeCanvas(liveCanvas.value, true)
  const ctx = contextFor(liveCanvas.value)
  if (!ctx) return
  if (current) drawStroke(ctx, current, isDarkMode.value)
  if (moveFrom && selection.value.length) {
    const ids = new Set(selection.value)
    for (const stroke of strokes.value) {
      if (ids.has(stroke.id))
        drawStroke(ctx, translateStroke(stroke, moveDelta.x, moveDelta.y), isDarkMode.value)
    }
  }
  if (lasso && lasso.length > 1) {
    ctx.save()
    ctx.setLineDash([5 / zoom.value, 4 / zoom.value])
    ctx.lineWidth = 1 / zoom.value
    ctx.strokeStyle = isDarkMode.value ? '#c58aa6' : '#78405c'
    ctx.beginPath()
    lasso.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
    ctx.closePath()
    ctx.stroke()
    ctx.restore()
  }
}

function scheduleLive() {
  if (!frame) frame = requestAnimationFrame(drawLive)
}

function toBlock(event: PointerEvent): StrokePoint {
  const rect = liveCanvas.value!.getBoundingClientRect()
  return {
    x: (event.clientX - rect.left - pan.value.x) / zoom.value,
    y: (event.clientY - rect.top - pan.value.y) / zoom.value,
    pressure: event.pointerType === 'mouse' ? 0.5 : event.pressure || 0.5,
    timestamp: event.timeStamp,
  }
}

function commitStrokes(next: InkStroke[], extraHeight = 0) {
  emit('commit', next.map(encodeStroke), extraHeight)
}

function growFor(stroke: InkStroke): number {
  if (!props.growable) return 0
  const b = strokeBounds(stroke)
  return b.maxY > height.value - 48 ? 200 : 0
}

function onPointerDown(event: PointerEvent) {
  if (!active.value) return
  ink.activeBlockId = props.surfaceId
  const canvas = liveCanvas.value!
  // Stylus-only mode: fingers scroll and pinch instead of drawing (palm rejection).
  if (event.pointerType === 'touch') {
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (touches.size === 2) {
      cancelGesture()
      const [a, b] = [...touches.values()]
      pinch = { distance: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom: zoom.value }
      return
    }
    if (settings.settings.stylusOnly) {
      panFrom = { x: event.clientX, y: event.clientY, px: 0, py: 0 }
      canvas.setPointerCapture(event.pointerId)
      return
    }
  }
  if (props.pannable && (event.button === 1 || spaceDown)) {
    panFrom = { x: event.clientX, y: event.clientY, px: pan.value.x, py: pan.value.y }
    canvas.setPointerCapture(event.pointerId)
    event.preventDefault()
    return
  }
  if (event.button !== 0 && event.pointerType === 'mouse') return
  event.preventDefault()
  canvas.setPointerCapture(event.pointerId)
  drawingId = owner()
  if (drawingId) documents.interact(drawingId, true)
  ink.drawing = true
  if (smartTimer) clearTimeout(smartTimer)
  const point = toBlock(event)
  const tool = ink.tool
  // A pen's eraser end (button 5 / buttons 32) erases regardless of the selected tool.
  if (tool === 'eraser' || event.buttons === 32) {
    erased.clear()
    eraseAt(point)
    current = null
    return
  }
  if (tool === 'lasso') {
    const b = selectionBounds.value
    if (b && point.x >= b.minX && point.x <= b.maxX && point.y >= b.minY && point.y <= b.maxY) {
      moveFrom = { x: point.x, y: point.y }
      moveDelta = { x: 0, y: 0 }
      drawBase()
    } else {
      selection.value = []
      lasso = [{ x: point.x, y: point.y }]
    }
    return
  }
  if (tool === 'shape') {
    shapeStart = { x: point.x, y: point.y }
    current = {
      id: createId('s'),
      tool: 'shape',
      shape: ink.shape,
      color: ink.color,
      width: ink.widthFor('shape'),
      points: [point],
    }
    return
  }
  const strokeTool = tool === 'smart' ? 'pen' : tool
  current = {
    id: createId('s'),
    tool: strokeTool,
    color: tool === 'highlighter' && ink.color === 'ink' ? '#f2d65c' : ink.color,
    width: ink.widthFor(tool),
    pressure: settings.settings.penPressure && strokeTool !== 'highlighter',
    points: [point],
  }
  scheduleLive()
}

function scrollRoot(): Element | null | undefined {
  return wrapper.value?.closest('[data-scroll-root]')
}

function onPointerMove(event: PointerEvent) {
  if (!active.value) return
  if (event.pointerType === 'touch' && touches.has(event.pointerId)) {
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pinch && touches.size === 2) {
      const [a, b] = [...touches.values()]
      const distance = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      emit('zoom', pinch.zoom * (distance / pinch.distance))
      return
    }
  }
  if (panFrom) {
    if (event.pointerType === 'touch' && settings.settings.stylusOnly) {
      // Scroll the desk with the finger.
      scrollRoot()?.scrollBy(panFrom.x - event.clientX, panFrom.y - event.clientY)
      panFrom = { ...panFrom, x: event.clientX, y: event.clientY }
      return
    }
    pan.value = {
      x: panFrom.px + event.clientX - panFrom.x,
      y: panFrom.py + event.clientY - panFrom.y,
    }
    drawBase()
    scheduleLive()
    return
  }
  if (!ink.drawing) return
  const events = event.getCoalescedEvents?.() ?? [event]
  if (ink.tool === 'eraser' || event.buttons === 32) {
    for (const e of events) eraseAt(toBlock(e))
    return
  }
  if (lasso) {
    const p = toBlock(event)
    lasso.push({ x: p.x, y: p.y })
    scheduleLive()
    return
  }
  if (moveFrom) {
    const p = toBlock(event)
    moveDelta = { x: p.x - moveFrom.x, y: p.y - moveFrom.y }
    scheduleLive()
    return
  }
  if (!current) return
  if (current.tool === 'shape' && shapeStart) {
    const p = toBlock(event)
    current = { ...current, points: shapePoints(current.shape!, shapeStart, p, p.timestamp) }
  } else {
    for (const e of events) current.points.push(toBlock(e))
  }
  scheduleLive()
}

function onPointerUp(event?: PointerEvent) {
  try {
    commitGesture(event)
  } finally {
    finishDrawing()
  }
}
function commitGesture(event?: PointerEvent) {
  if (event) touches.delete(event.pointerId)
  if (touches.size < 2) pinch = null
  if (panFrom) {
    panFrom = null
    return
  }
  if (!ink.drawing) return
  ink.drawing = false
  if (erased.size) {
    const removed = new Set(erased)
    erased.clear()
    commitStrokes(strokes.value.filter((s) => !removed.has(s.id)))
    smart.retain(new Set(strokes.value.filter((s) => !removed.has(s.id)).map((s) => s.id)))
    return
  }
  if (lasso) {
    const polygon = lasso
    lasso = null
    selection.value = strokes.value.filter((s) => strokeInLasso(s, polygon)).map((s) => s.id)
    scheduleLive()
    return
  }
  if (moveFrom) {
    const ids = new Set(selection.value)
    const delta = moveDelta
    moveFrom = null
    moveDelta = { x: 0, y: 0 }
    if (delta.x || delta.y) {
      commitStrokes(
        strokes.value.map((s) => (ids.has(s.id) ? translateStroke(s, delta.x, delta.y) : s)),
      )
    } else {
      drawBase()
    }
    scheduleLive()
    return
  }
  const stroke = current
  current = null
  shapeStart = null
  if (!stroke) return
  if (stroke.tool !== 'shape') stroke.points = simplify(stroke.points, stroke.pressure ? 0.25 : 0.4)
  if (stroke.tool === 'shape' && stroke.points.length < 2) {
    scheduleLive()
    return
  }
  commitStrokes([...strokes.value, stroke], growFor(stroke))
  scheduleLive()
  if (ink.tool === 'smart') {
    smart.add(props.surfaceId, stroke, owner())
    smartTimer = setTimeout(() => void smart.recognize(), settings.settings.smartPenPauseMs)
  }
}

function eraseAt(point: StrokePoint) {
  const radius = ink.widthFor('eraser') / 2 / zoom.value
  let changed = false
  for (const stroke of strokes.value) {
    if (!erased.has(stroke.id) && hitStroke(stroke, point.x, point.y, radius)) {
      erased.add(stroke.id)
      changed = true
    }
  }
  if (changed) drawBase()
}

function cancelGesture() {
  current = null
  lasso = null
  moveFrom = null
  shapeStart = null
  erased.clear()
  ink.drawing = false
  finishDrawing()
  drawBase()
  scheduleLive()
}

function onWheel(event: WheelEvent) {
  if (!active.value || !(event.ctrlKey || event.metaKey)) return
  event.preventDefault()
  emit('zoom', zoom.value * (event.deltaY < 0 ? 1.1 : 0.9))
}

function deleteSelection() {
  const ids = new Set(selection.value)
  selection.value = []
  commitStrokes(strokes.value.filter((s) => !ids.has(s.id)))
  smart.retain(new Set(strokes.value.filter((s) => !ids.has(s.id)).map((s) => s.id)))
}

function recognizeSelection() {
  const ids = new Set(selection.value)
  smart.reset()
  for (const stroke of strokes.value)
    if (ids.has(stroke.id)) smart.add(props.surfaceId, stroke, owner())
  selection.value = []
  void smart.recognize()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === ' ' && active.value) spaceDown = true
  if (!selection.value.length) return
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    deleteSelection()
  } else if (event.key === 'Escape') {
    selection.value = []
    scheduleLive()
  }
}
function onKeyup(event: KeyboardEvent) {
  if (event.key === ' ') spaceDown = false
}

let resizeObserver: ResizeObserver | null = null
let intersection: IntersectionObserver | null = null

onMounted(() => {
  document.addEventListener('visibilitychange', hidden)
  if (props.viewWidth === undefined) {
    resizeObserver = new ResizeObserver(([entry]) => {
      observedWidth.value = Math.round(entry!.contentRect.width)
    })
    resizeObserver.observe(wrapper.value!)
  }
  // Release canvas memory for surfaces scrolled far out of view.
  intersection = new IntersectionObserver(
    ([entry]) => {
      visible.value = Boolean(entry?.isIntersecting)
    },
    { rootMargin: '600px 0px' },
  )
  intersection.observe(wrapper.value!)
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('keyup', onKeyup)
  drawBase()
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', hidden)
  finishDrawing()
  resizeObserver?.disconnect()
  intersection?.disconnect()
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('keyup', onKeyup)
  if (frame) cancelAnimationFrame(frame)
  if (smartTimer) clearTimeout(smartTimer)
  if (ink.drawing && current) ink.drawing = false
  // Hand the backing stores back right away instead of waiting for GC.
  for (const canvas of [baseCanvas.value, liveCanvas.value]) {
    if (canvas) canvas.width = canvas.height = 0
  }
})

watch([strokes, width, height, zoom, visible, isDarkMode], () => {
  drawBase()
  scheduleLive()
})
watch(isCurrent, () => scheduleLive())
watch(active, (value) => {
  if (!value) {
    selection.value = []
    cancelGesture()
  }
})

const strokeCount = computed(() => strokes.value.length)
const pendingHere = computed(() => smart.blockId === props.surfaceId && smart.strokeIds.length > 0)
</script>

<template>
  <div
    ref="wrapper"
    class="ink-surface"
    :data-paper="paper.template"
    :style="{
      height: `var(--ink-h, ${viewHeight}px)`,
      width: viewWidth === undefined ? undefined : `${viewWidth}px`,
    }"
    contenteditable="false"
  >
    <InkPaperLayer
      :paper="paper"
      :block-id="surfaceId"
      :zoom="zoom"
      :pan="pan"
      :dark="isDarkMode"
      :area="guideArea"
      :margin-x="marginX"
    />
    <canvas ref="baseCanvas" class="ink-canvas" aria-hidden="true" />
    <canvas
      ref="liveCanvas"
      class="ink-canvas ink-live"
      role="img"
      :aria-label="`${label} with ${strokeCount} ${strokeCount === 1 ? 'stroke' : 'strokes'}${active ? '. Draw with a pen, mouse or finger.' : '. Switch to Handwriting mode to draw.'}`"
      :style="{ touchAction, cursor, pointerEvents: active ? 'auto' : 'none' }"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @lostpointercapture="onPointerUp"
      @wheel="onWheel"
      @contextmenu.prevent
    />
    <slot />
    <div
      v-if="selectionBounds && active"
      class="ink-selection"
      :style="selectionStyle"
      aria-hidden="true"
    />
    <div
      v-if="selectionBounds && active"
      class="ink-selection-bar"
      :style="{ left: selectionStyle.left, top: `calc(${selectionStyle.top} - 34px)` }"
      role="toolbar"
      aria-label="Selected strokes"
    >
      <button type="button" @click="recognizeSelection">
        <ScanText class="size-3.5" aria-hidden="true" /> Recognise
      </button>
      <button type="button" @click="deleteSelection">
        <Trash2 class="size-3.5" aria-hidden="true" /> Delete
      </button>
      <button type="button" aria-label="Clear selection" @click="selection = []">
        <X class="size-3.5" aria-hidden="true" />
      </button>
    </div>
    <p v-if="active && !strokeCount && !pendingHere" class="ink-hint" aria-hidden="true">
      Write or draw here
    </p>
    <span v-if="pannable && zoom !== 1" class="ink-zoom" aria-hidden="true"
      >{{ Math.round(zoom * 100) }}%</span
    >
  </div>
</template>

<style scoped>
.ink-surface {
  position: relative;
  overflow: hidden;
  user-select: none;
  -webkit-user-select: none;
}
.ink-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.ink-hint {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  margin: 0;
  font: 400 0.8125rem var(--font-ui);
  color: var(--muted-foreground);
  pointer-events: none;
}
.ink-selection {
  position: absolute;
  border: 1px dashed var(--primary);
  border-radius: 2px;
  background: color-mix(in srgb, var(--primary) 6%, transparent);
  pointer-events: none;
}
.ink-selection-bar {
  position: absolute;
  display: flex;
  gap: 2px;
  padding: 2px;
  background: var(--popover);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  box-shadow: 0 4px 12px -6px rgb(33 30 33 / 0.3);
  font: 500 0.75rem var(--font-ui);
  z-index: 2;
}
.ink-selection-bar button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 1.75rem;
  padding: 0 0.5rem;
  border-radius: calc(var(--radius) - 2px);
  color: var(--foreground);
}
.ink-selection-bar button:hover {
  background: var(--hover);
}
.ink-zoom {
  position: absolute;
  right: 6px;
  top: 6px;
  font: 500 0.6875rem var(--font-ui);
  color: var(--muted-foreground);
  background: var(--paper);
  padding: 1px 5px;
  border-radius: 3px;
  border: 1px solid var(--border);
}
</style>

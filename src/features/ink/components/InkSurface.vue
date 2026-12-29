<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Trash2, ScanText, X } from '@lucide/vue'
import { createId } from '@/lib/id'
import { isTextTarget } from '@/lib/textTarget'
import { usePixelRatio } from '@/lib/usePixelRatio'
import { isDarkMode } from '@/features/settings/theme'
import { useSettingsStore } from '@/features/settings/settingsStore'
import type { InkPaper } from '@/features/paper/guidelines'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import {
  boundsOf,
  hitStroke,
  replaceStrokes,
  shapePoints,
  simplify,
  strokeBounds,
  strokeInLasso,
  translateStroke,
  unionBounds,
} from '../drawing/geometry'
import { drawStrokes } from '../drawing/areaPainter'
import { createBasePainter } from '../drawing/basePainter'
import { inkExtent } from '../drawing/changedAreas'
import { decodeStrokes } from '../drawing/decodedStrokes'
import { connectInkRenderer } from '../drawing/inkRenderer'
import { sizeCanvas, viewContext, type SurfaceView } from '../drawing/surfaceCanvas'
import type { ActiveGesture, GestureHandlers } from '../gestures'
import { useInkStore } from '../inkStore'
import { plainStrokes } from '../plainStrokes'
import {
  contactOf,
  normalizePressure,
  screenScale,
  settlePressure,
  toSurfacePoint,
} from '../pointerInput'
import { useSmartPenStore } from '../smartPenStore'
import InkPaperLayer from './InkPaperLayer.vue'
import type { EncodedStroke, InkStroke, InkTool, StrokePoint } from '../types'

/**
 * Drawing surface for handwriting areas and full pages. Finished strokes and the stroke in
 * progress use separate canvases, so drawing does not repaint the whole page.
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
    /**
     * Creates the canvas for the stroke in progress only while this surface is in use, to
     * save memory.
     */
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
  /** `anchor` is the window position that should keep showing the same spot. */
  zoom: [next: number, anchor?: { clientX: number; clientY: number }]
}>()

const workspace = useWorkspaceStore()
function owner() {
  return props.liveOnlyWhenActive ? props.surfaceId : workspace.activeId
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
const pixelRatio = usePixelRatio()
const zoom = computed(() => props.zoom)
const pan = ref({ x: 0, y: 0 })
const active = computed(() => props.active)
const isCurrent = computed(() => ink.activeBlockId === props.surfaceId)

const encoded = computed(() => plainStrokes(props.strokes))
/** Decoded strokes of the current list only. */
let decoded = new Map<EncodedStroke, InkStroke>()
const inkStrokes = computed<InkStroke[]>(() => {
  decoded = decodeStrokes(encoded.value, decoded)
  return [...decoded.values()]
})

// What the canvases show of the action in progress. Not reactive, to keep pointer handling fast.
let current: InkStroke | null = null
let lasso: { x: number; y: number }[] | null = null
let moveDelta: { x: number; y: number } | null = null
/** True while the canvas in front holds the selected strokes and is moved instead of drawn. */
let carrying = false
/** Zooming with keys or the wheel is over after this time without another step. */
const ZOOM_PAUSE_MS = 120
/** Stays filled after erasing until the new list arrives, so no stroke flashes back. */
const erased = new Set<string>()
/** Draws everything again when the ink must look like it comes from another renderer. */
const renderer = connectInkRenderer(
  () => {
    carrying = false
    scheduleBase()
    scheduleLive()
  },
  () => ink.gesture.active !== null,
)
const painter = createBasePainter(renderer.painter)
/** True while the finished strokes are stretched instead of drawn for the current zoom. */
let stretched = false
/** The gesture this surface started last. It may have ended already. */
let gestureId = 0
let frame = 0
let baseFrame = 0
/** Runs until zooming has paused. */
let zoomTimer: ReturnType<typeof setTimeout> | null = null
let smartTimer: ReturnType<typeof setTimeout> | null = null
let spaceDown = false
/** True once the held Space has moved the area. Its release must then do nothing else. */
let spacePanned = false

const selection = shallowRef<string[]>([])
const selectedStrokes = computed(() => {
  const ids = new Set(selection.value)
  return ids.size ? inkStrokes.value.filter((stroke) => ids.has(stroke.id)) : []
})
const selectionBounds = computed(() => unionBounds(selectedStrokes.value.map(boundsOf)))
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

const view = (): SurfaceView => ({
  width: width.value,
  height: height.value,
  pan: pan.value,
  zoom: zoom.value,
})

/**
 * Draws finished strokes, or stretches what is already drawn while the zoom still changes, because
 * a new zoom means drawing the full page. If a pen interrupts, the exact drawing waits until it
 * lifts, so that the first strokes are not delayed.
 */
function drawBase() {
  const canvas = baseCanvas.value
  if (!canvas) return
  if (!visible.value) {
    sizeCanvas(canvas, view(), false)
    painter.forget()
    return
  }
  const kind = ink.gesture.active?.kind
  const addsOnly = kind === 'draw' || kind === 'shape' || kind === 'select'
  const zooming = zoomTimer !== null && kind !== 'erase' && kind !== 'move'
  if (painter.painted && (kind === 'pinch' || zooming || (stretched && addsOnly))) {
    stretchBase(canvas, painter.painted)
    return
  }
  stretched = false
  canvas.style.transform = ''
  const hidden = moveDelta ? new Set([...erased, ...selection.value]) : erased
  painter.paint(canvas, view(), inkStrokes.value, isDarkMode.value, hidden)
}

function stretchBase(canvas: HTMLCanvasElement, painted: SurfaceView) {
  stretched = true
  // A page canvas already grows with its page.
  if (!props.pannable) return
  const scale = zoom.value / painted.zoom
  const x = pan.value.x - painted.pan.x * scale
  const y = pan.value.y - painted.pan.y * scale
  canvas.style.transform = `translate(${x}px, ${y}px) scale(${scale})`
}

function scheduleBase() {
  baseFrame ||= requestAnimationFrame(() => {
    baseFrame = 0
    drawBase()
  })
}

const drawInk = (canvas: HTMLCanvasElement, strokes: InkStroke[]) =>
  drawStrokes(renderer.painter(), canvas, view(), strokes, isDarkMode.value)

function drawLive() {
  frame = 0
  const canvas = liveCanvas.value
  if (!canvas) return
  if (moveDelta && carrying) {
    carryTo(canvas, moveDelta)
    return
  }
  canvas.style.transform = ''
  carrying = false
  sizeCanvas(canvas, view(), visible.value && (!props.liveOnlyWhenActive || isCurrent.value))
  const ctx = viewContext(canvas, view())
  if (!ctx) return
  // A copy, because the bounds of a stroke are remembered and this one still grows.
  if (current) drawInk(canvas, [{ ...current }])
  if (moveDelta) {
    carrying = isSelectionInView()
    const { x, y } = moveDelta
    const moved = selectedStrokes.value.map((s) => (carrying ? s : translateStroke(s, x, y)))
    drawInk(canvas, moved)
    if (carrying) carryTo(canvas, moveDelta)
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

/** Ink outside the view is not on the canvas, so it would be missing when it moves into view. */
function isSelectionInView() {
  const b = unionBounds(selectedStrokes.value.map(inkExtent))
  if (!b) return false
  const { width, height, zoom, pan } = view()
  return (
    b.minX * zoom + pan.x >= 0 &&
    b.minY * zoom + pan.y >= 0 &&
    b.maxX * zoom + pan.x <= width &&
    b.maxY * zoom + pan.y <= height
  )
}

/** Moves in whole pixels of the canvas, because the ink would be blurred between two. */
function carryTo(canvas: HTMLCanvasElement, delta: { x: number; y: number }) {
  const pixels = canvas.width / Math.max(1, width.value)
  const toPixel = (distance: number) => Math.round(distance * zoom.value * pixels) / pixels
  canvas.style.transform = `translate(${toPixel(delta.x)}px, ${toPixel(delta.y)}px)`
}

function scheduleLive() {
  if (!frame) frame = requestAnimationFrame(drawLive)
}

function measureWidth() {
  if (props.viewWidth === undefined && wrapper.value)
    observedWidth.value = wrapper.value.clientWidth
}

/**
 * The canvases can be moved or stretched for a while, but this box stays.
 * The browser reports a new size only with the next frame. A pen can touch the surface before
 * that, so the width is measured together with the box. Otherwise the stroke is saved beside the pen.
 */
function surfaceRect() {
  measureWidth()
  return wrapper.value!.getBoundingClientRect()
}

function toBlock(event: PointerEvent, rect = surfaceRect()) {
  return {
    ...toSurfacePoint({ x: event.clientX, y: event.clientY }, rect, view()),
    pressure: 0.5,
    timestamp: event.timeStamp,
  }
}
/** Fast pointers report several positions in one event. Some browsers report none. */
function allEvents(event: PointerEvent): PointerEvent[] {
  const events = event.getCoalescedEvents?.() ?? []
  return events.length ? events : [event]
}

/** Saves a change. `changed` has the new version of a stroke by id, or null to remove it. */
function commitStrokes(
  changed: ReadonlyMap<string, InkStroke | null>,
  added: InkStroke[] = [],
  extraHeight = 0,
) {
  emit('commit', replaceStrokes(encoded.value, changed, added), extraHeight)
}
function removeStrokes(ids: Iterable<string>) {
  const removed = new Map([...ids].map((id) => [id, null]))
  smart.retain(new Set(inkStrokes.value.filter((s) => !removed.has(s.id)).map((s) => s.id)))
  commitStrokes(removed)
}

function growFor(stroke: InkStroke): number {
  if (!props.growable) return 0
  const b = strokeBounds(stroke)
  return b.maxY > height.value - 48 ? 200 : 0
}

/** `begin` runs only when the contact is accepted, after the previous gesture has ended. */
type StartedAction = GestureHandlers & {
  kind: Exclude<ActiveGesture['kind'], 'pinch'>
  begin(): void
}

function onPointerDown(event: PointerEvent) {
  if (!active.value) return
  const contact = contactOf(event)
  const middleButton = event.pointerType === 'mouse' && event.button === 1
  const bySpace = props.pannable && !middleButton && spaceDown && contact !== null
  const panning = bySpace || (props.pannable && middleButton)
  if (!contact && !panning) return
  const device = contact?.device ?? 'mouse'
  const scrolls = device === 'touch' && settings.settings.stylusOnly
  const action = scrolls
    ? scrollAction(event)
    : panning
      ? panAction(event)
      : toolAction(event, contact?.eraser ? 'eraser' : ink.tool)
  const id = ink.gesture.down(
    {
      pointerId: event.pointerId,
      isPrimary: event.isPrimary,
      x: event.clientX,
      y: event.clientY,
      surfaceId: props.surfaceId,
      device,
      documentId: owner(),
      kind: action.kind,
    },
    (gesture) => {
      ink.activeBlockId = props.surfaceId
      if (gesture.kind === 'pinch') return pinchHandlers(gesture)
      action.begin()
      if (bySpace) spacePanned = true
      return action
    },
  )
  if (!scrolls) event.preventDefault()
  if (id === null) return
  gestureId = id
  try {
    liveCanvas.value!.setPointerCapture(event.pointerId)
  } catch {
    // The pointer is already gone, so its end will never be reported.
    ink.gesture.cancel(event.pointerId)
  }
}

/** Also called for a normal lift, after the gesture has ended. */
function onCaptureLost(event: PointerEvent) {
  if (!liveCanvas.value?.hasPointerCapture(event.pointerId))
    ink.gesture.captureLost(gestureId, event.pointerId)
}

function onWindowUp(event: PointerEvent) {
  ink.gesture.up(event.pointerId)
}
function onWindowCancel(event: PointerEvent) {
  ink.gesture.cancel(event.pointerId)
}

function scrollRoot(): Element | null | undefined {
  return wrapper.value?.closest('[data-scroll-root]')
}

/** One finger in stylus-only mode scrolls the page or document. */
function scrollAction(event: PointerEvent): StartedAction {
  let from = { x: event.clientX, y: event.clientY }
  return {
    kind: 'pan',
    begin() {},
    move(next) {
      scrollRoot()?.scrollBy(from.x - next.clientX, from.y - next.clientY)
      from = { x: next.clientX, y: next.clientY }
    },
    end() {},
  }
}

/** Space or the middle button moves the content of a handwriting area. */
function panAction(event: PointerEvent): StartedAction {
  const start = { ...pan.value }
  const scale = screenScale(surfaceRect(), view())
  return {
    kind: 'pan',
    begin() {},
    move(next) {
      pan.value = {
        x: start.x + (next.clientX - event.clientX) / scale.x,
        y: start.y + (next.clientY - event.clientY) / scale.y,
      }
      scheduleBase()
      scheduleLive()
    },
    end() {},
  }
}

/** Two fingers move and zoom around the point between them, at most once per frame. */
function pinchHandlers(gesture: ActiveGesture): GestureHandlers {
  const fingers = () => {
    const [a, b] = [...gesture.positions.values()]
    return {
      x: (a!.x + b!.x) / 2,
      y: (a!.y + b!.y) / 2,
      distance: Math.max(1, Math.hypot(a!.x - b!.x, a!.y - b!.y)),
    }
  }
  const start = { distance: fingers().distance, zoom: zoom.value }
  let last = fingers()
  let pending = 0
  const apply = () => {
    pending = 0
    const now = fingers()
    const moved = { x: now.x - last.x, y: now.y - last.y }
    const next = start.zoom * (now.distance / start.distance)
    const anchor = { clientX: now.x, clientY: now.y }
    last = now
    if (props.pannable) {
      moveContent(moved, next, anchor)
      return
    }
    scrollRoot()?.scrollBy(-moved.x, -moved.y)
    emit('zoom', next, anchor)
  }
  return {
    move() {
      pending ||= requestAnimationFrame(() => {
        if (ink.gesture.isActive(gesture.id)) apply()
      })
    },
    end() {
      if (!pending) return
      cancelAnimationFrame(pending)
      apply()
    },
  }
}

/** Zooms a handwriting area around `anchor`. At 100% two fingers scroll the document instead. */
function moveContent(
  moved: { x: number; y: number },
  next: number,
  anchor: { clientX: number; clientY: number },
) {
  const before = zoom.value
  emit('zoom', next, anchor)
  const after = ink.zoomOf(props.surfaceId)
  if (after === 1 && before === 1) {
    scrollRoot()?.scrollBy(-moved.x, -moved.y)
    return
  }
  const rect = surfaceRect()
  const scale = screenScale(rect, view())
  const x = (anchor.clientX - rect.left) / scale.x
  const y = (anchor.clientY - rect.top) / scale.y
  const ratio = after / before
  pan.value = {
    x: x - (x - moved.x / scale.x - pan.value.x) * ratio,
    y: y - (y - moved.y / scale.y - pan.value.y) * ratio,
  }
  drawBase()
}

/** Tool, colour, width and pressure are read here, so later changes apply to the next action. */
function toolAction(event: PointerEvent, tool: InkTool): StartedAction {
  const point = toBlock(event)
  const action =
    tool === 'eraser'
      ? eraseAction(point)
      : tool === 'lasso'
        ? selectionAction(point)
        : tool === 'shape'
          ? shapeAction(point)
          : strokeAction(event, tool)
  return {
    ...action,
    begin() {
      if (smartTimer) clearTimeout(smartTimer)
      action.begin()
    },
  }
}

function eraseAction(point: StrokePoint): StartedAction {
  const width = ink.widthFor('eraser')
  let last = point
  return {
    kind: 'erase',
    begin() {
      erased.clear()
      eraseAt(point, width / 2 / zoom.value)
    },
    move(event) {
      const rect = surfaceRect()
      // The eraser keeps its size on the screen, so it covers less paper when zoomed in.
      const radius = width / 2 / zoom.value
      for (const next of allEvents(event).map((e) => toBlock(e, rect))) {
        // A fast pointer jumps, so the way between two positions is erased too.
        const steps = Math.ceil(Math.hypot(next.x - last.x, next.y - last.y) / radius)
        for (let n = 1; n <= steps; n++)
          eraseAt(
            {
              x: last.x + ((next.x - last.x) * n) / steps,
              y: last.y + ((next.y - last.y) * n) / steps,
            },
            radius,
          )
        last = next
      }
    },
    end(result) {
      if (!erased.size) return
      if (result === 'save') {
        removeStrokes(erased)
        return
      }
      erased.clear()
      scheduleBase()
    },
  }
}

/** Drags the selected strokes when the contact is on them, otherwise selects new ones. */
function selectionAction(point: StrokePoint): StartedAction {
  const b = selectionBounds.value
  const inside =
    b && point.x >= b.minX && point.x <= b.maxX && point.y >= b.minY && point.y <= b.maxY
  return inside ? moveAction(point) : lassoAction(point)
}

function moveAction(from: StrokePoint): StartedAction {
  return {
    kind: 'move',
    begin() {
      moveDelta = { x: 0, y: 0 }
      drawBase()
      scheduleLive()
    },
    move(event) {
      const p = toBlock(event)
      moveDelta = { x: p.x - from.x, y: p.y - from.y }
      scheduleLive()
    },
    end(result) {
      const delta = moveDelta!
      moveDelta = null
      scheduleLive()
      if (result === 'discard' || (!delta.x && !delta.y)) {
        drawBase()
        return
      }
      commitStrokes(
        new Map(selectedStrokes.value.map((s) => [s.id, translateStroke(s, delta.x, delta.y)])),
      )
    },
  }
}

function lassoAction({ x, y }: StrokePoint): StartedAction {
  const previous = selection.value
  return {
    kind: 'select',
    begin() {
      selection.value = []
      lasso = [{ x, y }]
    },
    move(event) {
      const p = toBlock(event)
      lasso!.push({ x: p.x, y: p.y })
      scheduleLive()
    },
    end(result) {
      const polygon = lasso!
      lasso = null
      selection.value =
        result === 'discard'
          ? previous
          : inkStrokes.value.filter((s) => strokeInLasso(s, polygon)).map((s) => s.id)
      scheduleLive()
    },
  }
}

function shapeAction(start: StrokePoint): StartedAction {
  const shape = ink.shape
  const stroke: InkStroke = {
    id: createId('s'),
    tool: 'shape',
    shape,
    color: ink.color,
    width: ink.widthFor('shape'),
    points: [start],
  }
  return {
    kind: 'shape',
    begin() {
      current = stroke
    },
    move(event) {
      const p = toBlock(event)
      stroke.points = shapePoints(shape, start, p, p.timestamp)
      scheduleLive()
    },
    end(result) {
      current = null
      scheduleLive()
      if (result === 'save' && stroke.points.length > 1) addStroke(stroke)
    },
  }
}

function strokeAction(first: PointerEvent, tool: InkTool): StartedAction {
  const strokeTool = tool === 'highlighter' || tool === 'pencil' ? tool : 'pen'
  const documentId = owner()
  const device = contactOf(first)!.device
  let pressure: number | undefined
  let reported = device !== 'pen'
  const positions = (event: PointerEvent): StrokePoint[] => {
    const rect = surfaceRect()
    return allEvents(event).map((e) => {
      if (e.pressure > 0) reported = true
      pressure = normalizePressure(device, e.pressure, pressure)
      return { ...toBlock(e, rect), pressure }
    })
  }
  const stroke: InkStroke = {
    id: createId('s'),
    tool: strokeTool,
    color: tool === 'highlighter' && ink.color === 'ink' ? '#f2d65c' : ink.color,
    width: ink.widthFor(tool),
    pressure: settings.settings.penPressure && strokeTool !== 'highlighter',
    points: positions(first),
  }
  return {
    kind: 'draw',
    begin() {
      current = stroke
      scheduleLive()
    },
    move(event) {
      stroke.points.push(...positions(event))
      scheduleLive()
    },
    end(result) {
      current = null
      scheduleLive()
      if (result === 'discard') return
      const points = settlePressure(stroke.points, reported)
      stroke.points = simplify(points, stroke.pressure ? 0.25 : 0.4)
      addStroke(stroke)
      if (tool !== 'smart') return
      smart.add(props.surfaceId, stroke, documentId)
      smartTimer = setTimeout(() => void smart.recognize(), settings.settings.smartPenPauseMs)
    },
  }
}

function addStroke(stroke: InkStroke) {
  commitStrokes(new Map(), [stroke], growFor(stroke))
}

/** `radius` is in paper units. */
function eraseAt(point: { x: number; y: number }, radius: number) {
  let changed = false
  for (const stroke of inkStrokes.value) {
    if (!erased.has(stroke.id) && hitStroke(stroke, point.x, point.y, radius)) {
      erased.add(stroke.id)
      changed = true
    }
  }
  if (changed) scheduleBase()
}

/** Zooms a handwriting area. Over a page, the page stack handles the wheel. */
function onWheel(event: WheelEvent) {
  if (!props.pannable || !active.value || !(event.ctrlKey || event.metaKey)) return
  event.preventDefault()
  event.stopPropagation()
  emit('zoom', zoom.value * (event.deltaY < 0 ? 1.1 : 0.9))
}

function deleteSelection() {
  const ids = selection.value
  selection.value = []
  removeStrokes(ids)
}

function recognizeSelection() {
  const ids = new Set(selection.value)
  smart.reset()
  for (const stroke of inkStrokes.value)
    if (ids.has(stroke.id)) smart.add(props.surfaceId, stroke, owner())
  selection.value = []
  void smart.recognize()
}

/** Keys in text fields, dialogs and menus do not act on the selected strokes. */
function belongsElsewhere(target: EventTarget | null) {
  const layers = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'
  return isTextTarget(target) || Boolean((target as Element | null)?.closest?.(layers))
}

/** Space over a handwriting area moves it. In text it types, and it still works a button. */
function onSpaceDown(event: KeyboardEvent) {
  if (!props.pannable || !active.value || belongsElsewhere(event.target)) return
  spaceDown = true
  // The browser would scroll now, before it is known whether the pointer will press.
  const onControl = (event.target as Element | null)?.closest?.('button, a, summary, [role="tab"]')
  if (!onControl && liveCanvas.value?.matches(':hover')) event.preventDefault()
}

function releaseSpace() {
  spaceDown = false
  spacePanned = false
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === ' ') onSpaceDown(event)
  if (!selection.value.length || !isCurrent.value || belongsElsewhere(event.target)) return
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    deleteSelection()
  } else if (event.key === 'Escape') {
    selection.value = []
    scheduleLive()
  }
}
function onKeyup(event: KeyboardEvent) {
  if (event.key !== ' ') return
  // Buttons react to the release of the key.
  if (spacePanned) event.preventDefault()
  releaseSpace()
}

/** The key can be released in another window, which is never reported here. */
function onWindowBlur() {
  if (spacePanned) ink.gesture.interrupt(gestureId)
  releaseSpace()
}

/** The browser can drop the content of a canvas, for example after a graphics driver restart. */
function onContextRestored() {
  painter.forget()
  drawBase()
}

let resizeObserver: ResizeObserver | null = null
let intersection: IntersectionObserver | null = null

onMounted(() => {
  if (props.viewWidth === undefined) {
    resizeObserver = new ResizeObserver(measureWidth)
    resizeObserver.observe(wrapper.value!)
  }
  // Free canvas memory of surfaces that are far out of view.
  intersection = new IntersectionObserver(
    ([entry]) => {
      visible.value = Boolean(entry?.isIntersecting)
    },
    { rootMargin: '600px 0px' },
  )
  intersection.observe(wrapper.value!)
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('keyup', onKeyup)
  window.addEventListener('blur', onWindowBlur)
  // An ignored touch is forgotten wherever it ends.
  window.addEventListener('pointerup', onWindowUp)
  window.addEventListener('pointercancel', onWindowCancel)
  drawBase()
})

onBeforeUnmount(() => {
  ink.gesture.interrupt(gestureId)
  resizeObserver?.disconnect()
  intersection?.disconnect()
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('keyup', onKeyup)
  window.removeEventListener('blur', onWindowBlur)
  window.removeEventListener('pointerup', onWindowUp)
  window.removeEventListener('pointercancel', onWindowCancel)
  if (frame) cancelAnimationFrame(frame)
  if (baseFrame) cancelAnimationFrame(baseFrame)
  if (smartTimer) clearTimeout(smartTimer)
  if (zoomTimer) clearTimeout(zoomTimer)
  decoded.clear()
  painter.forget()
  renderer.release()
  // A canvas keeps its memory until it is resized to zero or garbage collected.
  for (const canvas of [baseCanvas.value, liveCanvas.value]) {
    if (canvas) canvas.width = canvas.height = 0
  }
})

/** Changed strokes must show at once, even if the zoom has only just changed. */
function stopWaitingForZoom() {
  if (zoomTimer) clearTimeout(zoomTimer)
  zoomTimer = null
}
watch(inkStrokes, () => {
  if (!ink.gesture.isActive(gestureId)) erased.clear()
  stopWaitingForZoom()
})
watch(zoom, () => {
  stopWaitingForZoom()
  if (ink.pinching) return
  zoomTimer = setTimeout(() => {
    zoomTimer = null
    scheduleBase()
  }, ZOOM_PAUSE_MS)
})
watch([inkStrokes, width, height, zoom, visible, isDarkMode, pixelRatio], () => {
  carrying = false
  drawBase()
  // Nothing is in progress during a pinch, and fitting the empty canvas to every step is slow.
  if (!ink.pinching) scheduleLive()
})
watch(isCurrent, () => scheduleLive())
// Draws again what was stretched, once nothing needs a fast screen any more.
watch([() => ink.pinching, () => ink.drawing], () => {
  if (!stretched) return
  // The last zoom step may still be on its way, so this waits for it.
  scheduleBase()
  scheduleLive()
})
watch(active, (value) => {
  if (value) return
  ink.gesture.interrupt(gestureId)
  releaseSpace()
  selection.value = []
})

const strokeCount = computed(() => inkStrokes.value.length)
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
    <canvas
      ref="baseCanvas"
      class="ink-canvas ink-base"
      aria-hidden="true"
      :style="{ touchAction }"
      @pointerdown="onPointerDown"
      @contextrestored="onContextRestored"
    />
    <canvas
      ref="liveCanvas"
      class="ink-canvas ink-live"
      role="img"
      :aria-label="`${label} with ${strokeCount} ${strokeCount === 1 ? 'stroke' : 'strokes'}${active ? '. Draw with a pen, mouse or finger.' : '. Switch to Handwriting mode to draw.'}`"
      :style="{ touchAction, cursor, pointerEvents: active ? 'auto' : 'none' }"
      @pointerdown="onPointerDown"
      @pointermove="ink.gesture.move"
      @lostpointercapture="onCaptureLost"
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
.ink-base {
  transform-origin: 0 0;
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

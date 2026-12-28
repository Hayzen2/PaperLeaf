import type { InkStroke } from '../types'
import type { AreaPainter } from './areaPainter'
import { changedAreas, inkExtent, pixelArea, type PixelArea } from './changedAreas'
import { overlaps, type Bounds } from './geometry'
import { createRegionStore } from './regionStore'
import { drawStroke } from './renderer'
import { sizeCanvas, viewContext, viewTransform, type SurfaceView } from './surfaceCanvas'

/** What the canvas of finished strokes shows. */
interface Painted extends SurfaceView {
  canvas: HTMLCanvasElement
  pixelWidth: number
  pixelHeight: number
  dark: boolean
  strokes: readonly InkStroke[]
  /** Null for Canvas 2D. */
  by: AreaPainter | null
}

function drawArea(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  view: SurfaceView,
  { x, y, width, height, paper }: PixelArea,
  strokes: readonly InkStroke[],
  dark: boolean,
) {
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.beginPath()
  ctx.rect(x, y, width, height)
  ctx.clip()
  ctx.clearRect(x, y, width, height)
  ctx.setTransform(...viewTransform(canvas, view))
  for (const stroke of strokes)
    if (overlaps(inkExtent(stroke), paper)) drawStroke(ctx, stroke, dark)
  ctx.restore()
}

/** Areas with fewer points are painted fast enough and are not worth storing. */
const MIN_STORED_POINTS = 400

function isSlow(strokes: readonly InkStroke[], area?: PixelArea) {
  let points = 0
  for (const stroke of strokes)
    if (!area || overlaps(inkExtent(stroke), area.paper))
      if ((points += stroke.points.length) > MIN_STORED_POINTS) return true
  return false
}

const startsWith = (strokes: readonly InkStroke[], first: readonly InkStroke[]) =>
  first.length <= strokes.length && first.every((stroke, n) => stroke === strokes[n])

/**
 * The strokes of `after` that are missing in `before`, if they can simply go on top of the others.
 * That is so if nothing disappears and no later stroke comes nearer than `gap`, which leaves room
 * for soft edges.
 */
function onTop(
  before: readonly InkStroke[],
  after: readonly InkStroke[],
  gap: number,
): InkStroke[] | null {
  const old = new Set(before)
  const added = after.filter((stroke) => !old.has(stroke))
  if (after.length !== before.length + added.length) return null
  const covered: Bounds[] = []
  for (let n = after.length - 1; n >= 0; n--) {
    const stroke = after[n]!
    const { minX, minY, maxX, maxY } = inkExtent(stroke)
    const near = { minX: minX - gap, minY: minY - gap, maxX: maxX + gap, maxY: maxY + gap }
    if (old.has(stroke)) covered.push(near)
    else if (covered.some((later) => overlaps(later, near))) return null
  }
  return added
}

export interface BasePainter {
  /** The view that was painted last, or null if the canvas has no valid content. */
  readonly painted: SurfaceView | null
  paint(
    canvas: HTMLCanvasElement,
    view: SurfaceView,
    strokes: readonly InkStroke[],
    dark: boolean,
    hidden?: ReadonlySet<string>,
  ): void
  /** Call when the canvas was cleared or its content was lost. */
  forget(): void
}

/**
 * Draws finished strokes. The browser needs up to half a second for a full page, so only what
 * changed is drawn. Strokes added at the end go over what is there. For any other change the
 * areas around it are cleared, and every stroke that reaches into them is drawn again, in order.
 * Both give the same pixels as a complete redraw. Unchanged strokes must keep their objects.
 *
 * Undo and Redo copy stored pictures instead of painting many curves while the user waits.
 *
 * An area painter is fast enough without stored pictures. It never shares a page with Canvas 2D,
 * because the soft edges of the two look slightly different.
 */
export function createBasePainter(areaPainter: () => AreaPainter | null = () => null): BasePainter {
  let painted: Painted | null = null
  const store = createRegionStore()

  function isCurrent(
    canvas: HTMLCanvasElement,
    view: SurfaceView,
    dark: boolean,
    by: AreaPainter | null,
  ) {
    return (
      painted !== null &&
      painted.canvas === canvas &&
      painted.pixelWidth === canvas.width &&
      painted.pixelHeight === canvas.height &&
      painted.width === view.width &&
      painted.height === view.height &&
      painted.zoom === view.zoom &&
      painted.pan.x === view.pan.x &&
      painted.pan.y === view.pan.y &&
      painted.dark === dark &&
      painted.by === by
    )
  }

  /** Shows `after` in an area where the canvas shows `before`. */
  function change(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    view: SurfaceView,
    area: PixelArea,
    before: readonly InkStroke[],
    after: readonly InkStroke[],
    dark: boolean,
  ) {
    const slow = isSlow(after, area)
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    const stored = slow ? store.find(canvas, view, area, before, after) : null
    if (slow || isSlow(before, area)) store.save(canvas, view, area, before, after, stored)
    if (stored) stored.show(ctx)
    else {
      const transform = viewTransform(canvas, view)
      const added = onTop(before, after, 1 / transform[0])
      if (added) {
        ctx.setTransform(...transform)
        for (const stroke of added) drawStroke(ctx, stroke, dark)
      } else drawArea(ctx, canvas, view, area, after, dark)
    }
    ctx.restore()
  }

  /** Changes `before`, or an empty canvas, to `after`. False if the canvas cannot be used. */
  function paintWithCanvas(
    canvas: HTMLCanvasElement,
    view: SurfaceView,
    before: readonly InkStroke[] | null,
    after: readonly InkStroke[],
    dark: boolean,
  ) {
    const adds = before !== null && startsWith(after, before)
    const start = adds ? before.length : 0
    const count = after.length - start
    if (adds && !count) return true
    // A stroke that was just written goes on top at once. Several can be an Undo.
    const goesOnTop = adds && (count < 2 || !isSlow(after.slice(start)))
    const areas = before && !goesOnTop ? changedAreas(canvas, view, before, after) : null
    const ctx = viewContext(canvas, view, !adds && !areas)
    if (!ctx) return false
    if (!before) store.clear()
    if (areas) for (const area of areas) change(ctx, canvas, view, area, before!, after, dark)
    else for (let n = start; n < after.length; n++) drawStroke(ctx, after[n]!, dark)
    return true
  }

  function paintWith(
    painter: AreaPainter,
    canvas: HTMLCanvasElement,
    view: SurfaceView,
    before: readonly InkStroke[] | null,
    after: readonly InkStroke[],
    dark: boolean,
  ) {
    const ctx = viewContext(canvas, view, false)
    if (!ctx) return false
    if (!before) store.clear()
    const areas = (before && changedAreas(canvas, view, before, after)) ?? [
      pixelArea(canvas, view, 0, 0, canvas.width, canvas.height),
    ]
    return areas.every((area) => painter.paint(ctx, canvas, view, area, after, dark))
  }

  return {
    get painted() {
      return painted
    },
    paint(canvas, view, strokes, dark, hidden) {
      const shown = hidden?.size ? strokes.filter((stroke) => !hidden.has(stroke.id)) : strokes
      sizeCanvas(canvas, view)
      let by = areaPainter()
      let before = isCurrent(canvas, view, dark, by) ? painted!.strokes : null
      if (by && !paintWith(by, canvas, view, before, shown, dark)) by = before = null
      if (!by && !paintWithCanvas(canvas, view, before, shown, dark)) {
        painted = null
        return
      }
      painted = {
        ...view,
        canvas,
        pixelWidth: canvas.width,
        pixelHeight: canvas.height,
        dark,
        strokes: shown,
        by,
      }
    },
    forget() {
      painted = null
      store.clear()
    },
  }
}

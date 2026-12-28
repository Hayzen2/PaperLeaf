import type { InkStroke } from '../types'
import { inkExtent, pixelArea, type PixelArea } from './changedAreas'
import { unionBounds } from './geometry'
import { drawStroke } from './renderer'
import { viewContext, viewTransform, type SurfaceView } from './surfaceCanvas'

/** A renderer that can take the place of Canvas 2D for finished ink. */
export interface AreaPainter {
  /**
   * Replaces everything in the area with the strokes that reach into it, in order. Each pixel must
   * depend only on the strokes and the view, never on the area, so that a small repair looks the
   * same as a complete redraw. False if it cannot draw now. The area is then undefined, and the
   * caller must draw the whole canvas with Canvas 2D.
   */
  paint(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    view: SurfaceView,
    area: PixelArea,
    strokes: readonly InkStroke[],
    dark: boolean,
  ): boolean
}

/**
 * Draws strokes on an empty canvas, with Canvas 2D if there is no painter or it fails. Ink in
 * progress uses this, so that it looks like the finished ink it will become. The strokes must not
 * change afterwards.
 */
export function drawStrokes(
  painter: AreaPainter | null,
  canvas: HTMLCanvasElement,
  view: SurfaceView,
  strokes: readonly InkStroke[],
  dark: boolean,
) {
  let ctx = viewContext(canvas, view, false)
  const extent = painter && unionBounds(strokes.map(inkExtent))
  if (!ctx) return
  if (painter && extent) {
    const [scale, , , , panX, panY] = viewTransform(canvas, view)
    // One pixel more on each side for the soft edge of the ink.
    const x = Math.max(0, Math.floor(extent.minX * scale + panX) - 1)
    const y = Math.max(0, Math.floor(extent.minY * scale + panY) - 1)
    const right = Math.min(canvas.width, Math.ceil(extent.maxX * scale + panX) + 1)
    const bottom = Math.min(canvas.height, Math.ceil(extent.maxY * scale + panY) + 1)
    if (right <= x || bottom <= y) return
    const area = pixelArea(canvas, view, x, y, right, bottom)
    if (painter.paint(ctx, canvas, view, area, strokes, dark)) return
    ctx = viewContext(canvas, view)!
  }
  for (const stroke of strokes) drawStroke(ctx, stroke, dark)
}

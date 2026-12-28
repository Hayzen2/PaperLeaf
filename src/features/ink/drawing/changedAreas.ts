import type { InkStroke } from '../types'
import { boundsOf, overlaps, unionBounds, type Bounds } from './geometry'
import { viewTransform, type SurfaceView } from './surfaceCanvas'

/** Part of a canvas in whole pixels, so that its edge never cuts through one. */
export interface PixelArea {
  x: number
  y: number
  width: number
  height: number
  /** The same area on the paper. */
  paper: Bounds
}

/**
 * What a stroke can cover. Full pressure draws 1.5 times the stroke width, and the square ends of
 * the highlighter reach a little further than its width when it runs diagonally.
 */
export function inkExtent(stroke: InkStroke): Bounds {
  const { minX, minY, maxX, maxY } = boundsOf(stroke)
  const extra = stroke.width / 4
  return { minX: minX - extra, minY: minY - extra, maxX: maxX + extra, maxY: maxY + extra }
}

/** The pixels from (x, y) up to `right` and `bottom`. */
export function pixelArea(
  canvas: HTMLCanvasElement,
  view: SurfaceView,
  x: number,
  y: number,
  right: number,
  bottom: number,
): PixelArea {
  const [scale, , , , offsetX, offsetY] = viewTransform(canvas, view)
  return {
    x,
    y,
    width: right - x,
    height: bottom - y,
    paper: {
      minX: (x - 1 - offsetX) / scale,
      minY: (y - 1 - offsetY) / scale,
      maxX: (right + 1 - offsetX) / scale,
      maxY: (bottom + 1 - offsetY) / scale,
    },
  }
}

/** Strokes that left or joined a list, or null if the strokes in both changed their order. */
function difference(before: readonly InkStroke[], after: readonly InkStroke[]) {
  const old = new Set(before)
  const now = new Set(after)
  const kept = after.filter((stroke) => old.has(stroke))
  let next = 0
  for (const stroke of before) if (now.has(stroke) && stroke !== kept[next++]) return null
  return {
    removed: before.filter((stroke) => !now.has(stroke)),
    added: after.filter((stroke) => !old.has(stroke)),
  }
}

/**
 * The parts of a canvas on which two lists of strokes can look different, at most two, or null if
 * all of it can. Strokes that moved far leave one area and arrive in another.
 */
export function changedAreas(
  canvas: HTMLCanvasElement,
  view: SurfaceView,
  before: readonly InkStroke[],
  after: readonly InkStroke[],
): PixelArea[] | null {
  const change = difference(before, after)
  if (!change) return null
  const left = unionBounds(change.removed.map(inkExtent))
  const joined = unionBounds(change.added.map(inkExtent))
  const parts =
    left && joined && overlaps(left, joined) ? [unionBounds([left, joined])] : [left, joined]
  const [scale, , , , offsetX, offsetY] = viewTransform(canvas, view)
  const areas: PixelArea[] = []
  for (const part of parts) {
    if (!part) continue
    // One pixel more on each side for the soft edge of the ink.
    const x = Math.max(0, Math.floor(part.minX * scale + offsetX) - 1)
    const y = Math.max(0, Math.floor(part.minY * scale + offsetY) - 1)
    const right = Math.min(canvas.width, Math.ceil(part.maxX * scale + offsetX) + 1)
    const bottom = Math.min(canvas.height, Math.ceil(part.maxY * scale + offsetY) + 1)
    if (right <= x || bottom <= y) continue
    areas.push(pixelArea(canvas, view, x, y, right, bottom))
  }
  return areas
}

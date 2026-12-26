import type { InkStroke } from '../types'
import { drawStroke } from './renderer'
import { sizeCanvas, viewContext, type SurfaceView } from './surfaceCanvas'

/** What the canvas of finished strokes shows. */
interface Painted extends SurfaceView {
  canvas: HTMLCanvasElement
  pixelWidth: number
  pixelHeight: number
  dark: boolean
  strokes: readonly InkStroke[]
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
 * Draws finished strokes. A full page takes the graphics card up to half a second, so strokes
 * added at the end are drawn over what is there. The result is the same as a complete redraw,
 * because that also draws one stroke over the other. Unchanged strokes must keep their objects.
 */
export function createBasePainter(): BasePainter {
  let painted: Painted | null = null

  function isCurrent(canvas: HTMLCanvasElement, view: SurfaceView, dark: boolean) {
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
      painted.dark === dark
    )
  }

  return {
    get painted() {
      return painted
    },
    paint(canvas, view, strokes, dark, hidden) {
      const shown = hidden?.size ? strokes.filter((stroke) => !hidden.has(stroke.id)) : strokes
      sizeCanvas(canvas, view)
      const before = isCurrent(canvas, view, dark) ? painted!.strokes : null
      const adds =
        before !== null &&
        before.length <= shown.length &&
        before.every((stroke, n) => stroke === shown[n])
      const start = adds ? before.length : 0
      if (!adds || start < shown.length) {
        const ctx = viewContext(canvas, view, !adds)
        if (!ctx) {
          painted = null
          return
        }
        for (let n = start; n < shown.length; n++) drawStroke(ctx, shown[n]!, dark)
      }
      painted = {
        ...view,
        canvas,
        pixelWidth: canvas.width,
        pixelHeight: canvas.height,
        dark,
        strokes: shown,
      }
    },
    forget() {
      painted = null
    },
  }
}

import { canvasScale } from './renderer'

/** Part of the paper that a canvas shows. Sizes and pan offset are in CSS pixels. */
export interface SurfaceView {
  width: number
  height: number
  zoom: number
  pan: { x: number; y: number }
}

/** Fits the pixels of a canvas to its size. Without `on` it keeps no memory. */
export function sizeCanvas(canvas: HTMLCanvasElement, view: SurfaceView, on = true) {
  const scale = canvasScale(view.width, view.height)
  const width = on ? Math.max(1, Math.round(view.width * scale)) : 0
  const height = on ? Math.max(1, Math.round(view.height * scale)) : 0
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
}

/** A context that draws in paper positions. Null if the canvas has no pixels. */
export function viewContext(
  canvas: HTMLCanvasElement,
  view: SurfaceView,
  clear = true,
): CanvasRenderingContext2D | null {
  const ctx = canvas.width ? canvas.getContext('2d') : null
  if (!ctx) return null
  if (clear) {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
  }
  const scale = canvas.width / Math.max(1, view.width)
  const zoom = scale * view.zoom
  ctx.setTransform(zoom, 0, 0, zoom, scale * view.pan.x, scale * view.pan.y)
  return ctx
}

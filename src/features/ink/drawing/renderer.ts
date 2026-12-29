import type { InkStroke } from '../types'
import { strokeStyle, traceStroke } from './strokeShape'

/** Kept free of Vue, because it runs for every pointer event. */

export function drawStroke(ctx: CanvasRenderingContext2D, stroke: InkStroke, dark: boolean) {
  if (!stroke.points.length) return
  const { color, alpha, blend, squareEnds } = strokeStyle(stroke, dark)
  ctx.save()
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineCap = squareEnds ? 'square' : 'round'
  ctx.lineJoin = 'round'
  ctx.globalAlpha = alpha
  ctx.globalCompositeOperation = blend
  traceStroke(stroke, {
    dot(x, y, radius) {
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.fill()
    },
    begin(width, x, y) {
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.moveTo(x, y)
    },
    curve: (controlX, controlY, x, y) => ctx.quadraticCurveTo(controlX, controlY, x, y),
    line: (x, y) => ctx.lineTo(x, y),
    end: () => ctx.stroke(),
  })
  ctx.restore()
}

/** The most pixels one canvas may use, about 32 MB of memory. */
export const MAX_CANVAS_PIXELS = 8_000_000

/** Limits the pixel ratio so large or zoomed canvases do not use too much memory. */
export function canvasScale(cssWidth = 0, cssHeight = 0): number {
  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1))
  const area = cssWidth * cssHeight
  if (!(area > 0)) return dpr
  return Math.max(0.5, Math.min(dpr, Math.sqrt(MAX_CANVAS_PIXELS / area)))
}

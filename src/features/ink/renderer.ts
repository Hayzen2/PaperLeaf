import { widthAt } from './geometry'
import type { InkStroke } from './types'

/** Canvas 2D stroke rendering. Kept free of Vue so it can run per pointer event. */

export function resolveInkColor(color: string, dark: boolean): string {
  // "ink" follows the theme so default handwriting stays legible in both modes.
  if (color === 'ink') return dark ? '#eee5e8' : '#352c33'
  return color
}

export function drawStroke(ctx: CanvasRenderingContext2D, stroke: InkStroke, dark: boolean) {
  const pts = stroke.points
  if (!pts.length) return
  const tool = stroke.tool ?? 'pen'
  ctx.save()
  ctx.strokeStyle = resolveInkColor(stroke.color, dark)
  ctx.fillStyle = ctx.strokeStyle
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  if (tool === 'highlighter') {
    ctx.globalAlpha = dark ? 0.4 : 0.32
    ctx.lineCap = 'square'
    ctx.globalCompositeOperation = dark ? 'screen' : 'multiply'
  } else if (tool === 'pencil') {
    ctx.globalAlpha = 0.82
  }

  if (pts.length === 1) {
    const p = pts[0]!
    ctx.beginPath()
    ctx.arc(
      p.x,
      p.y,
      widthAt(stroke.width, p.pressure, Boolean(stroke.pressure)) / 2,
      0,
      Math.PI * 2,
    )
    ctx.fill()
    ctx.restore()
    return
  }

  const variable = Boolean(stroke.pressure) && tool !== 'highlighter' && tool !== 'shape'
  if (!variable) {
    ctx.lineWidth = stroke.width
    ctx.beginPath()
    ctx.moveTo(pts[0]!.x, pts[0]!.y)
    if (tool === 'shape') {
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y)
    } else {
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i]!.x + pts[i + 1]!.x) / 2
        const my = (pts[i]!.y + pts[i + 1]!.y) / 2
        ctx.quadraticCurveTo(pts[i]!.x, pts[i]!.y, mx, my)
      }
      const last = pts[pts.length - 1]!
      ctx.lineTo(last.x, last.y)
    }
    ctx.stroke()
    ctx.restore()
    return
  }

  // Pressure-sensitive: short smoothed segments with per-segment width.
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!
    const b = pts[i]!
    const prev = pts[i - 2] ?? a
    ctx.lineWidth = widthAt(stroke.width, (a.pressure + b.pressure) / 2, true)
    ctx.beginPath()
    ctx.moveTo((prev.x + a.x) / 2, (prev.y + a.y) / 2)
    ctx.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2)
    ctx.stroke()
  }
  const last = pts[pts.length - 1]!
  const beforeLast = pts[pts.length - 2]!
  ctx.lineWidth = widthAt(stroke.width, last.pressure, true)
  ctx.beginPath()
  ctx.moveTo((beforeLast.x + last.x) / 2, (beforeLast.y + last.y) / 2)
  ctx.lineTo(last.x, last.y)
  ctx.stroke()
  ctx.restore()
}

/** Most backing-store pixels one canvas may use (about 32 MB at 4 bytes each). */
export const MAX_CANVAS_PIXELS = 8_000_000

/**
 * Device pixel ratio capped to bound canvas memory on high-density screens.
 * With a CSS size, large canvases (a zoomed full page) are scaled down further
 * to stay within `MAX_CANVAS_PIXELS`.
 */
export function canvasScale(cssWidth = 0, cssHeight = 0): number {
  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1))
  const area = cssWidth * cssHeight
  if (!(area > 0)) return dpr
  return Math.max(0.5, Math.min(dpr, Math.sqrt(MAX_CANVAS_PIXELS / area)))
}

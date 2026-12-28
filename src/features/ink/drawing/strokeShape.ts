import { dotPressure, widthAt } from './geometry'
import type { InkStroke } from '../types'

/** The rules for how a stroke looks. Every renderer and the export follow them. */

export function resolveInkColor(color: string, dark: boolean): string {
  // The "ink" colour follows the theme, so handwriting stays readable in light and dark
  // mode.
  if (color === 'ink') return dark ? '#eee5e8' : '#352c33'
  return color
}

export interface StrokeStyle {
  color: string
  alpha: number
  blend: 'source-over' | 'multiply' | 'screen'
  squareEnds: boolean
  /**
   * True if the parts of a stroke go over each other, because each has its own width. Otherwise
   * the stroke is one shape, which stays even where it crosses itself.
   */
  layered: boolean
}

export function strokeStyle(stroke: InkStroke, dark: boolean): StrokeStyle {
  const color = resolveInkColor(stroke.color, dark)
  const tool = stroke.tool ?? 'pen'
  if (tool === 'highlighter')
    return {
      color,
      alpha: dark ? 0.4 : 0.32,
      blend: dark ? 'screen' : 'multiply',
      squareEnds: true,
      layered: false,
    }
  return {
    color,
    alpha: tool === 'pencil' ? 0.82 : 1,
    blend: 'source-over',
    squareEnds: false,
    layered: Boolean(stroke.pressure) && tool !== 'shape',
  }
}

/** Receives a stroke as lines of one width each, or as a single dot. */
export interface StrokeTracer {
  dot(x: number, y: number, radius: number): void
  begin(width: number, x: number, y: number): void
  /** A quadratic curve from the last position. */
  curve(controlX: number, controlY: number, x: number, y: number): void
  line(x: number, y: number): void
  end(): void
}

export function traceStroke(stroke: InkStroke, to: StrokeTracer) {
  const { points, width } = stroke
  const first = points[0]
  if (!first) return
  // Browsers draw nothing for a line without length.
  const pressure = dotPressure(points)
  if (pressure !== null) {
    to.dot(first.x, first.y, widthAt(width, pressure, Boolean(stroke.pressure)) / 2)
    return
  }
  const last = points.at(-1)!
  // The look does not depend on the theme here.
  if (!strokeStyle(stroke, false).layered) {
    to.begin(width, first.x, first.y)
    if (stroke.tool === 'shape') {
      for (let i = 1; i < points.length; i++) to.line(points[i]!.x, points[i]!.y)
    } else {
      for (let i = 1; i < points.length - 1; i++) {
        const { x, y } = points[i]!
        const next = points[i + 1]!
        to.curve(x, y, (x + next.x) / 2, (y + next.y) / 2)
      }
      to.line(last.x, last.y)
    }
    to.end()
    return
  }
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    const before = points[i - 2] ?? a
    const pieceWidth = widthAt(width, (a.pressure + b.pressure) / 2, true)
    to.begin(pieceWidth, (before.x + a.x) / 2, (before.y + a.y) / 2)
    to.curve(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2)
    to.end()
  }
  const beforeLast = points.at(-2)!
  const lastWidth = widthAt(width, last.pressure, true)
  to.begin(lastWidth, (beforeLast.x + last.x) / 2, (beforeLast.y + last.y) / 2)
  to.line(last.x, last.y)
  to.end()
}

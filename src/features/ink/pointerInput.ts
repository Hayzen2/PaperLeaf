import type { Device } from './gestures'
import type { StrokePoint } from './types'

const RIGHT_OR_BARREL = 2
const ERASER = 32

/** Whether a pointer down can start an action, and with what. */
export function contactOf(event: {
  pointerType: string
  button: number
  buttons: number
}): { device: Device; eraser: boolean } | null {
  if (event.pointerType === 'touch') return { device: 'touch', eraser: false }
  if (event.pointerType === 'pen') {
    if (event.button === 5 || event.buttons & ERASER) return { device: 'pen', eraser: true }
    if (event.button !== 0 || event.buttons & RIGHT_OR_BARREL) return null
    return { device: 'pen', eraser: false }
  }
  // Unknown devices count as a mouse, so that they can still draw.
  return event.button === 0 ? { device: 'mouse', eraser: false } : null
}

/**
 * Where a pointer is on the paper. `rect` is the surface on the screen, which differs from its
 * own size in `view` when the document around it is zoomed.
 */
export function toSurfacePoint(
  client: { x: number; y: number },
  rect: { left: number; top: number; width: number; height: number },
  view: { width: number; height: number; pan: { x: number; y: number }; zoom: number },
): { x: number; y: number } {
  const scale = screenScale(rect, view)
  return {
    x: ((client.x - rect.left) / scale.x - view.pan.x) / view.zoom,
    y: ((client.y - rect.top) / scale.y - view.pan.y) / view.zoom,
  }
}

/** How much larger a surface is on the screen than its own size. */
export function screenScale(
  rect: { width: number; height: number },
  view: { width: number; height: number },
): { x: number; y: number } {
  return { x: rect.width / view.width || 1, y: rect.height / view.height || 1 }
}

const MEDIUM_PRESSURE = 0.5
/** The lightest value that is stored. A stored zero would be drawn with medium width. */
const MIN_PRESSURE = 0.01

/** The pressure to use for one position. `previous` is the last value in the same stroke. */
export function normalizePressure(
  device: Device,
  pressure: number | undefined,
  previous = MEDIUM_PRESSURE,
): number {
  if (device !== 'pen') return MEDIUM_PRESSURE
  if (pressure === undefined || !Number.isFinite(pressure)) return previous
  return Math.max(MIN_PRESSURE, Math.min(1, pressure))
}

/** Gives a finished stroke medium width if its pen `reported` no pressure at all. */
export function settlePressure(points: StrokePoint[], reported: boolean): StrokePoint[] {
  return reported ? points : points.map((point) => ({ ...point, pressure: MEDIUM_PRESSURE }))
}

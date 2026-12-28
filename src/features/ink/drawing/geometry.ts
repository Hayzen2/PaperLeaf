import type { EncodedStroke, InkStroke, ShapeKind, StrokePoint } from '../types'

export interface Bounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export function encodeStroke(stroke: InkStroke): EncodedStroke {
  const t0 = stroke.points[0]?.timestamp ?? 0
  const p: number[] = []
  for (const point of stroke.points) {
    p.push(
      Math.round(point.x * 10) / 10,
      Math.round(point.y * 10) / 10,
      Math.round(point.pressure * 100),
      Math.round(point.timestamp - t0),
    )
  }
  return {
    i: stroke.id,
    c: stroke.color,
    w: Math.round(stroke.width * 10) / 10,
    ...(stroke.tool && stroke.tool !== 'pen' ? { t: stroke.tool } : {}),
    ...(stroke.shape ? { s: stroke.shape } : {}),
    ...(stroke.pressure ? { pr: 1 as const } : {}),
    p,
    t0: Math.round(t0),
  }
}

export function decodeStroke(encoded: EncodedStroke): InkStroke {
  const points: StrokePoint[] = []
  const t0 = encoded.t0 ?? 0
  for (let i = 0; i + 3 < encoded.p.length; i += 4) {
    points.push({
      x: encoded.p[i]!,
      y: encoded.p[i + 1]!,
      pressure: encoded.p[i + 2]! / 100,
      timestamp: t0 + encoded.p[i + 3]!,
    })
  }
  return {
    id: encoded.i,
    color: encoded.c,
    width: encoded.w,
    points,
    tool: encoded.t ?? 'pen',
    shape: encoded.s,
    pressure: encoded.pr === 1,
  }
}

/**
 * A new list in which unchanged strokes keep their objects, so that each Undo step needs little
 * memory. `changed` has the new version of a stroke by id, or null to remove it.
 */
export function replaceStrokes(
  current: readonly EncodedStroke[],
  changed: ReadonlyMap<string, InkStroke | null>,
  added: readonly InkStroke[] = [],
): EncodedStroke[] {
  const next: EncodedStroke[] = []
  for (const stroke of current) {
    const change = changed.get(stroke.i)
    if (change === undefined) next.push(stroke)
    else if (change) next.push(encodeStroke(change))
  }
  for (const stroke of added) next.push(encodeStroke(stroke))
  return next
}

/** The strongest pressure if all points are in one place, otherwise null. */
export function dotPressure(points: readonly StrokePoint[]): number | null {
  const first = points[0]
  if (!first) return null
  let pressure = first.pressure
  for (const point of points) {
    if (point.x !== first.x || point.y !== first.y) return null
    pressure = Math.max(pressure, point.pressure)
  }
  return pressure
}

export function strokeBounds(stroke: InkStroke): Bounds {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const { x, y } of stroke.points) {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  const pad = stroke.width / 2
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad }
}

const knownBounds = new WeakMap<InkStroke, Bounds>()

/** Bounds of a finished stroke, which never changes. They are worked out only once. */
export function boundsOf(stroke: InkStroke): Bounds {
  let bounds = knownBounds.get(stroke)
  if (!bounds) knownBounds.set(stroke, (bounds = strokeBounds(stroke)))
  return bounds
}

export const overlaps = (a: Bounds, b: Bounds) =>
  a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY

export function unionBounds(list: Bounds[]): Bounds | null {
  if (!list.length) return null
  return list.reduce((acc, b) => ({
    minX: Math.min(acc.minX, b.minX),
    minY: Math.min(acc.minY, b.minY),
    maxX: Math.max(acc.maxX, b.maxX),
    maxY: Math.max(acc.maxY, b.maxY),
  }))
}

export function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax
  const dy = by - ay
  const lengthSq = dx * dx + dy * dy
  const t = lengthSq ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq)) : 0
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** True when a circle of `radius` at (x, y) touches the finished stroke. */
export function hitStroke(stroke: InkStroke, x: number, y: number, radius: number): boolean {
  const b = boundsOf(stroke)
  if (x < b.minX - radius || x > b.maxX + radius || y < b.minY - radius || y > b.maxY + radius) {
    return false
  }
  const reach = radius + stroke.width / 2
  const pts = stroke.points
  if (pts.length === 1) return Math.hypot(pts[0]!.x - x, pts[0]!.y - y) <= reach
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!
    const c = pts[i]!
    if (distanceToSegment(x, y, a.x, a.y, c.x, c.y) <= reach) return true
  }
  return false
}

export function pointInPolygon(
  x: number,
  y: number,
  polygon: readonly { x: number; y: number }[],
): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!
    const b = polygon[j]!
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** A stroke is lasso-selected when most of its points fall inside the polygon. */
export function strokeInLasso(
  stroke: InkStroke,
  polygon: readonly { x: number; y: number }[],
  threshold = 0.6,
): boolean {
  if (polygon.length < 3 || !stroke.points.length) return false
  let inside = 0
  for (const point of stroke.points) if (pointInPolygon(point.x, point.y, polygon)) inside++
  return inside / stroke.points.length >= threshold
}

export function translateStroke(stroke: InkStroke, dx: number, dy: number): InkStroke {
  return { ...stroke, points: stroke.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) }
}

/**
 * Removes points that barely change the shape of a stroke, so less is stored
 * (Ramer–Douglas–Peucker algorithm).
 */
export function simplify(points: StrokePoint[], tolerance = 0.4): StrokePoint[] {
  if (points.length <= 2) return points
  const keep = new Uint8Array(points.length)
  keep[0] = 1
  keep[points.length - 1] = 1
  const stack: [number, number][] = [[0, points.length - 1]]
  while (stack.length) {
    const [start, end] = stack.pop()!
    const a = points[start]!
    const b = points[end]!
    let maxDist = 0
    let index = -1
    for (let i = start + 1; i < end; i++) {
      const p = points[i]!
      const d = distanceToSegment(p.x, p.y, a.x, a.y, b.x, b.y)
      if (d > maxDist) {
        maxDist = d
        index = i
      }
    }
    if (maxDist > tolerance && index > 0) {
      keep[index] = 1
      stack.push([start, index], [index, end])
    }
  }
  return points.filter((_, i) => keep[i])
}

export function shapePoints(
  kind: ShapeKind,
  a: { x: number; y: number },
  b: { x: number; y: number },
  timestamp = 0,
): StrokePoint[] {
  const pt = (x: number, y: number): StrokePoint => ({ x, y, pressure: 0.5, timestamp })
  switch (kind) {
    case 'line':
      return [pt(a.x, a.y), pt(b.x, b.y)]
    case 'arrow': {
      const angle = Math.atan2(b.y - a.y, b.x - a.x)
      const head = Math.min(18, Math.hypot(b.x - a.x, b.y - a.y) * 0.35)
      const left = {
        x: b.x - head * Math.cos(angle - 0.45),
        y: b.y - head * Math.sin(angle - 0.45),
      }
      const right = {
        x: b.x - head * Math.cos(angle + 0.45),
        y: b.y - head * Math.sin(angle + 0.45),
      }
      return [pt(a.x, a.y), pt(b.x, b.y), pt(left.x, left.y), pt(b.x, b.y), pt(right.x, right.y)]
    }
    case 'rect':
      return [pt(a.x, a.y), pt(b.x, a.y), pt(b.x, b.y), pt(a.x, b.y), pt(a.x, a.y)]
    case 'ellipse': {
      const cx = (a.x + b.x) / 2
      const cy = (a.y + b.y) / 2
      const rx = Math.abs(b.x - a.x) / 2
      const ry = Math.abs(b.y - a.y) / 2
      const steps = Math.max(24, Math.round((rx + ry) / 3))
      return Array.from({ length: steps + 1 }, (_, i) => {
        const t = (i / steps) * Math.PI * 2
        return pt(cx + rx * Math.cos(t), cy + ry * Math.sin(t))
      })
    }
  }
}

/** Width at a point given pressure; mouse input reports a constant 0.5. */
export function widthAt(base: number, pressure: number, usePressure: boolean): number {
  if (!usePressure) return base
  const p = Math.max(0.05, Math.min(1, pressure || 0.5))
  return base * (0.35 + p * 1.15)
}

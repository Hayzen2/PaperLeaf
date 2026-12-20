import { describe, expect, it } from 'vitest'
import type { InkStroke } from '../../src/features/ink/types'
import {
  decodeStroke,
  encodeStroke,
  hitStroke,
  pointInPolygon,
  simplify,
  strokeBounds,
  widthAt,
} from '../../src/features/ink/geometry'

const stroke: InkStroke = {
  id: 's1',
  color: 'ink',
  width: 2,
  points: [
    { x: 0, y: 0, pressure: 0.5, timestamp: 0 },
    { x: 10, y: 0, pressure: 0.7, timestamp: 16 },
    { x: 20, y: 0, pressure: 0.5, timestamp: 32 },
  ],
} as InkStroke

describe('ink geometry', () => {
  it('round-trips encoded strokes', () => {
    const back = decodeStroke(encodeStroke(stroke))
    expect(back.points.map((p) => [p.x, p.y])).toEqual(stroke.points.map((p) => [p.x, p.y]))
    expect(back.points[1]!.pressure).toBeCloseTo(0.7, 2)
  })

  it('computes bounds and hit tests', () => {
    // Bounds include half the stroke width so thick strokes are fully covered.
    expect(strokeBounds(stroke)).toMatchObject({ minX: -1, maxX: 21 })
    expect(hitStroke(stroke, 10, 1, 2)).toBe(true)
    expect(hitStroke(stroke, 10, 10, 2)).toBe(false)
  })

  it('simplifies collinear points', () => {
    expect(simplify(stroke.points)).toHaveLength(2)
  })

  it('tests points in polygons', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ]
    expect(pointInPolygon(5, 5, square)).toBe(true)
    expect(pointInPolygon(15, 5, square)).toBe(false)
  })

  it('ignores pressure when disabled', () => {
    expect(widthAt(4, 1, false)).toBe(4)
    expect(widthAt(4, 1, true)).toBeGreaterThan(widthAt(4, 0.1, true))
  })
})

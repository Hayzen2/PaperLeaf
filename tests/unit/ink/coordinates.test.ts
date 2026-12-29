import { describe, expect, it, vi } from 'vitest'
import {
  decodeStroke,
  distanceToSegment,
  encodeStroke,
  simplify,
} from '@/features/ink/drawing/geometry'
import { toSurfacePoint } from '@/features/ink/pointerInput'
import type { StrokePoint } from '@/features/ink/types'

const view = { width: 800, height: 400, pan: { x: 0, y: 0 }, zoom: 1 }
const point = (x: number, y: number): StrokePoint => ({ x, y, pressure: 0.5, timestamp: 0 })

describe('position on a surface', () => {
  it('removes the zoom of the document around the surface', () => {
    const rect = { left: 100, top: 50, width: 1200, height: 600 }
    expect(toSurfacePoint({ x: 400, y: 200 }, rect, view)).toEqual({ x: 200, y: 100 })
  })

  it('combines document zoom, surface zoom and pan offset', () => {
    const rect = { left: 0, top: 0, width: 1600, height: 800 }
    const zoomed = { ...view, zoom: 3, pan: { x: 60, y: -30 } }
    expect(toSurfacePoint({ x: 660, y: 120 }, rect, zoomed)).toEqual({ x: 90, y: 30 })
  })

  it('measures both directions separately', () => {
    const rect = { left: 0, top: 0, width: 400, height: 800 }
    expect(toSurfacePoint({ x: 100, y: 100 }, rect, view)).toEqual({ x: 200, y: 50 })
  })

  it('does not depend on the pixel ratio', () => {
    const rect = { left: 0, top: 0, width: 800, height: 400 }
    for (const devicePixelRatio of [1, 1.25, 3]) {
      vi.stubGlobal('window', { devicePixelRatio })
      expect(toSurfacePoint({ x: 10, y: 20 }, rect, view)).toEqual({ x: 10, y: 20 })
    }
    vi.unstubAllGlobals()
  })

  it('gives usable numbers for a surface without a size', () => {
    const rect = { left: 0, top: 0, width: 0, height: 0 }
    expect(toSurfacePoint({ x: 10, y: 20 }, rect, view)).toEqual({ x: 10, y: 20 })
  })
})

describe('precision of stored positions', () => {
  const wave = Array.from({ length: 200 }, (_, n) => point(n * 1.37, 40 + 20 * Math.sin(n / 9)))

  it('moves a position by at most 0.05', () => {
    const stored = decodeStroke(encodeStroke({ id: 'a', color: 'ink', width: 2, points: wave }))
    stored.points.forEach((p, n) => {
      expect(Math.abs(p.x - wave[n]!.x)).toBeLessThanOrEqual(0.0501)
      expect(Math.abs(p.y - wave[n]!.y)).toBeLessThanOrEqual(0.0501)
    })
  })

  it('keeps both ends and moves the line by at most 0.4', () => {
    const kept = simplify(wave)
    expect(kept.length).toBeLessThan(wave.length)
    expect(kept[0]).toBe(wave[0])
    expect(kept.at(-1)).toBe(wave.at(-1))
    for (const p of wave) {
      const distances = kept
        .slice(1)
        .map((b, n) => distanceToSegment(p.x, p.y, kept[n]!.x, kept[n]!.y, b.x, b.y))
      expect(Math.min(...distances)).toBeLessThanOrEqual(0.4)
    }
  })
})

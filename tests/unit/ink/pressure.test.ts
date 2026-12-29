import { describe, expect, it } from 'vitest'
import { decodeStroke, encodeStroke, widthAt } from '@/features/ink/drawing/geometry'
import { normalizePressure, settlePressure } from '@/features/ink/pointerInput'
import type { StrokePoint } from '@/features/ink/types'

const points = (...values: number[]): StrokePoint[] =>
  values.map((pressure, n) => ({ x: n * 5, y: 0, pressure, timestamp: n }))
const pressures = (list: StrokePoint[]) => list.map((point) => point.pressure)

describe('pressure of one position', () => {
  it.each([0, 0.2, 1, NaN, undefined])('is medium for a mouse and a finger that report %s', (p) => {
    expect(normalizePressure('mouse', p)).toBe(0.5)
    expect(normalizePressure('touch', p, 0.3)).toBe(0.5)
  })

  it.each([
    [0.3, 0.3],
    [1, 1],
    [1.5, 1],
    [0.004, 0.01],
    [0, 0.01],
    [-1, 0.01],
  ])('of a pen that reports %s is %s', (reported, used) => {
    expect(normalizePressure('pen', reported)).toBe(used)
  })

  it.each([NaN, undefined, Infinity])('of a pen that reports %s follows the stroke', (reported) => {
    expect(normalizePressure('pen', reported, 0.7)).toBe(0.7)
    expect(normalizePressure('pen', reported)).toBe(0.5)
  })
})

describe('pressure of a finished stroke', () => {
  it('is medium if the pen reported only zeros', () => {
    expect(pressures(settlePressure(points(0.01, 0.01, 0.01), false))).toEqual([0.5, 0.5, 0.5])
  })

  it('stays as it is if the pen reported any pressure', () => {
    expect(pressures(settlePressure(points(0.01, 0.2, 0.01), true))).toEqual([0.01, 0.2, 0.01])
  })

  it('keeps a light point light after saving', () => {
    const stroke = {
      id: 'a',
      color: 'ink',
      width: 2,
      pressure: true,
      points: points(normalizePressure('pen', 0.004)),
    }
    const stored = decodeStroke(encodeStroke(stroke)).points[0]!
    expect(widthAt(2, stored.pressure, true)).toBe(widthAt(2, 0.05, true))
  })
})

import { describe, expect, it } from 'vitest'
import { strokeStyle, traceStroke, type StrokeTracer } from '@/features/ink/drawing/strokeShape'
import { widthAt } from '@/features/ink/drawing/geometry'
import type { InkStroke, StrokePoint } from '@/features/ink/types'

const at = (x: number, y: number, pressure = 0.5): StrokePoint => ({ x, y, pressure, timestamp: 0 })
const stroke = (points: StrokePoint[], more: Partial<InkStroke> = {}): InkStroke => ({
  id: 'a',
  color: 'ink',
  width: 4,
  points,
  ...more,
})

function traced(value: InkStroke) {
  const log: unknown[][] = []
  const add =
    (name: string) =>
    (...args: number[]) =>
      void log.push([name, ...args])
  const tracer: StrokeTracer = {
    dot: add('dot'),
    begin: add('begin'),
    curve: add('curve'),
    line: add('line'),
    end: add('end'),
  }
  traceStroke(value, tracer)
  return log
}

describe('the shape of a stroke', () => {
  it('is one line of curves if its width does not change', () => {
    expect(traced(stroke([at(0, 0), at(10, 0), at(20, 10)]))).toEqual([
      ['begin', 4, 0, 0],
      ['curve', 10, 0, 15, 5],
      ['line', 20, 10],
      ['end'],
    ])
  })

  it('is a line for every width if pressure counts', () => {
    const [first, second] = [at(0, 0, 0.2), at(10, 0, 1)]
    expect(traced(stroke([first, second], { pressure: true }))).toEqual([
      ['begin', widthAt(4, 0.6, true), 0, 0],
      ['curve', 0, 0, 5, 0],
      ['end'],
      ['begin', widthAt(4, 1, true), 5, 0],
      ['line', 10, 0],
      ['end'],
    ])
  })

  it('has straight sides for a shape', () => {
    const corners = [at(0, 0), at(10, 0), at(10, 10)]
    expect(traced(stroke(corners, { tool: 'shape', pressure: true }))).toEqual([
      ['begin', 4, 0, 0],
      ['line', 10, 0],
      ['line', 10, 10],
      ['end'],
    ])
  })

  it('is a dot if the pen did not move', () => {
    expect(traced(stroke([at(3, 4), at(3, 4)]))).toEqual([['dot', 3, 4, 2]])
  })

  it('is nothing without points', () => {
    expect(traced(stroke([]))).toEqual([])
  })
})

describe('the look of a stroke', () => {
  it.each([
    ['pen', false, { alpha: 1, blend: 'source-over', squareEnds: false }],
    ['pencil', false, { alpha: 0.82, blend: 'source-over', squareEnds: false }],
    ['highlighter', false, { alpha: 0.32, blend: 'multiply', squareEnds: true }],
    ['highlighter', true, { alpha: 0.4, blend: 'screen', squareEnds: true }],
  ] as const)('of the %s, dark: %s', (tool, dark, look) => {
    expect(strokeStyle(stroke([at(0, 0)], { tool }), dark)).toMatchObject(look)
  })

  it('has parts that go over each other only if its width changes', () => {
    const layered = (more: Partial<InkStroke>) =>
      strokeStyle(stroke([at(0, 0)], more), false).layered
    expect(layered({ pressure: true })).toBe(true)
    expect(layered({ pressure: true, tool: 'pencil' })).toBe(true)
    expect(layered({ pressure: true, tool: 'highlighter' })).toBe(false)
    expect(layered({ pressure: true, tool: 'shape' })).toBe(false)
    expect(layered({})).toBe(false)
  })

  it('follows the theme for the ink color only', () => {
    const color = (value: string, dark: boolean) =>
      strokeStyle(stroke([at(0, 0)], { color: value }), dark).color
    expect(color('ink', false)).not.toBe(color('ink', true))
    expect(color('#123456', true)).toBe('#123456')
  })
})

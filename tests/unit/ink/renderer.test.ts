import { describe, expect, it } from 'vitest'
import { decodeStroke } from '@/features/ink/drawing/geometry'
import { inkBlockSvg } from '@/features/ink/drawing/inkSvg'
import { drawStroke } from '@/features/ink/drawing/renderer'
import type { EncodedStroke, StrokeTool } from '@/features/ink/types'
import { recordedContext } from '../../support/canvasContext'

const stroke = (p: number[], extra: Partial<EncodedStroke> = {}): EncodedStroke => ({
  i: 'a',
  c: 'ink',
  w: 4,
  p,
  t0: 0,
  ...extra,
})
const still = [10, 20, 50, 0, 10, 20, 50, 8, 10, 20, 50, 16]

function calls(encoded: EncodedStroke) {
  const { ctx, log } = recordedContext()
  drawStroke(ctx, decodeStroke(encoded), false)
  return log
}
const named = (log: unknown[][], name: string) => log.filter(([call]) => call === name)

describe('a still press', () => {
  for (const t of ['pen', 'pencil', 'highlighter'] as StrokeTool[])
    for (const pr of [0, 1] as const)
      it(`is one circle: ${t}, pressure ${pr ? 'on' : 'off'}`, () => {
        const log = calls(stroke(still, { t, pr }))
        expect(named(log, 'arc')).toEqual([
          ['arc', 10, 20, pr ? expect.any(Number) : 2, 0, Math.PI * 2],
        ])
        expect(named(log, 'stroke')).toHaveLength(0)
      })

  it('is as wide as its strongest pressure', () => {
    const log = calls(stroke([10, 20, 10, 0, 10, 20, 100, 8, 10, 20, 10, 16], { pr: 1 }))
    expect(named(log, 'arc')[0]![3]).toBeCloseTo((4 * 1.5) / 2)
  })

  it('is a circle in exported SVG', () => {
    const svg = inkBlockSvg({ strokes: [stroke(still)] }, { guidelines: false })
    expect(svg).toContain('<circle cx="10" cy="20" r="2"')
    expect(svg).not.toContain('<path')
  })
})

describe('a stroke that moves', () => {
  it('keeps its drawing calls without pressure', () => {
    const log = calls(stroke([0, 0, 50, 0, 10, 0, 50, 8, 20, 10, 50, 16]))
    expect(log.filter(([name]) => name !== 'set')).toEqual([
      ['save'],
      ['beginPath'],
      ['moveTo', 0, 0],
      ['quadraticCurveTo', 10, 0, 15, 5],
      ['lineTo', 20, 10],
      ['stroke'],
      ['restore'],
    ])
  })

  it('keeps its drawing calls with pressure', () => {
    const log = calls(stroke([0, 0, 50, 0, 10, 0, 100, 8], { pr: 1 }))
    expect(log.filter(([name]) => name !== 'set')).toEqual([
      ['save'],
      ['beginPath'],
      ['moveTo', 0, 0],
      ['quadraticCurveTo', 0, 0, 5, 0],
      ['stroke'],
      ['beginPath'],
      ['moveTo', 5, 0],
      ['lineTo', 10, 0],
      ['stroke'],
      ['restore'],
    ])
  })
})

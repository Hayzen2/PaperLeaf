import { describe, expect, it } from 'vitest'
import { decodeStrokes } from '@/features/ink/drawing/decodedStrokes'
import type { EncodedStroke } from '@/features/ink/types'

const stroke = (i: string, x = 0): EncodedStroke => ({ i, c: 'ink', w: 2, p: [x, 0, 50, 0], t0: 1 })
const [a, b] = [stroke('a'), stroke('b')]
const first = decodeStrokes([a, b], new Map())

describe('decoded strokes', () => {
  it('stay the same objects while their stored strokes do', () => {
    const next = decodeStrokes([b, a, stroke('c')], first)
    expect(next.get(a)).toBe(first.get(a))
    expect(next.get(b)).toBe(first.get(b))
    expect([...next.values()].map(({ id }) => id)).toEqual(['b', 'a', 'c'])
  })

  it('stay the same objects for an equal copy, for example from another tab', () => {
    const copy = structuredClone([a, b])
    const next = decodeStrokes(copy, first)
    expect(next.get(copy[0]!)).toBe(first.get(a))
    expect(next.get(copy[1]!)).toBe(first.get(b))
  })

  it.each([
    ['position', stroke('a', 5)],
    ['colour', { ...a, c: '#123456' }],
    ['width', { ...a, w: 3 }],
    ['tool', { ...a, t: 'pencil' as const }],
    ['shape', { ...a, t: 'shape' as const, s: 'line' as const }],
    ['pressure', { ...a, pr: 1 as const }],
    ['number of points', { ...a, p: [...a.p, 1, 1, 50, 8] }],
  ])('are new after a change of %s', (_, changed) => {
    const next = decodeStrokes([changed, b], first)
    expect(next.get(changed)).not.toBe(first.get(a))
    expect(next.get(b)).toBe(first.get(b))
  })

  it('come back as the same objects while something still uses them', () => {
    const without = decodeStrokes([b], first)
    expect(decodeStrokes([a, b], without).get(a)).toBe(first.get(a))
  })

  it('are kept for the current list only', () => {
    expect(decodeStrokes([b], first).size).toBe(1)
  })
})

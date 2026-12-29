import { describe, expect, it } from 'vitest'
import {
  decodeStroke,
  encodeStroke,
  replaceStrokes,
  translateStroke,
} from '@/features/ink/drawing/geometry'
import type { EncodedStroke } from '@/features/ink/types'

const stroke = (i: string, x = 0): EncodedStroke => ({
  i,
  c: 'ink',
  w: 2.4,
  pr: 1,
  p: [x, 10, 50, 0, x + 20, 10, 60, 16],
  t0: 1000,
})
function frozen(list: EncodedStroke[]) {
  for (const item of list) Object.freeze(Object.freeze(item).p)
  return Object.freeze(list)
}
const none = new Map()

describe('a new list of strokes', () => {
  const list = frozen([stroke('a'), stroke('b', 50), stroke('c', 100)])

  it('adds a stroke and shares all others', () => {
    const added = decodeStroke(stroke('d', 150))
    const next = replaceStrokes(list, none, [added])
    expect(next.map((s) => s.i)).toEqual(['a', 'b', 'c', 'd'])
    expect(next.slice(0, 3).every((s, n) => s === list[n])).toBe(true)
    expect(next[3]).toEqual(encodeStroke(added))
  })

  it('removes a stroke and shares all others', () => {
    const next = replaceStrokes(list, new Map([['b', null]]))
    expect(next).toHaveLength(2)
    expect(next[0]).toBe(list[0])
    expect(next[1]).toBe(list[2])
  })

  it('moves a stroke without changing the old one', () => {
    const moved = translateStroke(decodeStroke(list[1]!), 5, -5)
    const next = replaceStrokes(list, new Map([['b', moved]]))
    expect(next[1]).toMatchObject({ i: 'b', p: [55, 5, 50, 0, 75, 5, 60, 16] })
    expect(list[1]).toEqual(stroke('b', 50))
    expect(next[0]).toBe(list[0])
    expect(next[2]).toBe(list[2])
  })
})

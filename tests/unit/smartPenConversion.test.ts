import { it, expect } from 'vitest'
import { digest, matchesInput } from '../../src/features/ink/smartPenStore'
it('requires every selected stroke with its original coordinates and tool', () => {
  const a = { i: 'a', p: [1, 2, 3, 4], c: '#000', w: 2 },
    b = { ...a, i: 'b' }
  const input = digest([a, b])
  for (const strokes of [[a], [], [a, { ...b, p: [2, 3, 4, 5] }], [{ ...a, w: 3 }, b]])
    expect(matchesInput(strokes, ['a', 'b'], input)).toBe(false)
  expect(matchesInput([b, a], ['a', 'b'], input)).toBe(true)
})

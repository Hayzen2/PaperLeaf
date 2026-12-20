import { describe, expect, it } from 'vitest'
import {
  editDistance,
  matchCase,
  rankCompletions,
  shouldCheck,
} from '../../src/features/writing/wordRules'

describe('writing assistance rules', () => {
  it('skips words that should not be spell checked', () => {
    expect(shouldCheck('hello')).toBe(true)
    expect(shouldCheck('NASA')).toBe(false)
    expect(shouldCheck('a')).toBe(false)
  })

  it('matches the case of the original word', () => {
    expect(matchCase('Teh', 'the')).toBe('The')
    expect(matchCase('TEH', 'the')).toBe('THE')
  })

  it('computes bounded edit distance', () => {
    expect(editDistance('kitten', 'sitting')).toBe(3)
    expect(editDistance('same', 'same')).toBe(0)
  })

  it('ranks document words before dictionary words', () => {
    const dictionary = ['archer', 'archive', 'archives', 'archway'].sort()
    const result = rankCompletions('arc', dictionary, [['archivist', 3]])
    expect(result[0]).toBe('archivist')
    expect(result).toContain('archive')
    expect(rankCompletions('a', dictionary, [])).toEqual([])
  })
})

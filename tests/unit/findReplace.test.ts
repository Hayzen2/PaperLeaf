import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { findMatches } from '../../src/features/editor/extensions/findReplace'

const schema = getSchema([StarterKit])
const doc = schema.nodeFromJSON({
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'The cat sat. Concat the cats.' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'CAT' }] },
  ],
})
const base = { caseSensitive: false, wholeWord: false, regex: false }

describe('find matches', () => {
  it('finds case-insensitive matches across blocks', () => {
    const found = findMatches(doc, 'cat', base)
    expect(Array.isArray(found) && found.length).toBe(4)
  })

  it('respects whole word and case options', () => {
    expect((findMatches(doc, 'cat', { ...base, wholeWord: true }) as unknown[]).length).toBe(2)
    expect((findMatches(doc, 'CAT', { ...base, caseSensitive: true }) as unknown[]).length).toBe(1)
  })

  it('maps matches to document positions', () => {
    const [first] = findMatches(doc, 'cat', base) as { from: number; to: number }[]
    expect(doc.textBetween(first!.from, first!.to)).toBe('cat')
  })

  it('reports invalid regular expressions instead of throwing', () => {
    expect(typeof findMatches(doc, '(', { ...base, regex: true })).toBe('string')
  })
})

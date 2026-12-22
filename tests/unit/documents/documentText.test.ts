import { describe, expect, it } from 'vitest'
import type { JSONContent } from '@tiptap/core'
import { countWords, excerptOf, outlineOf, plainText } from '@/features/documents/documentText'

const doc: JSONContent = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Low tide' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'The archive opened at six.' }] },
    { type: 'codeBlock', content: [{ type: 'text', text: 'const x = 1' }] },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Salt' }] },
  ],
}

describe('document text helpers', () => {
  it('counts words, optionally without code', () => {
    expect(countWords(plainText(doc, false))).toBe(8)
    expect(countWords('  ')).toBe(0)
  })

  it('builds an outline of headings', () => {
    expect(outlineOf(doc).map((h) => [h.level, h.text])).toEqual([
      [1, 'Low tide'],
      [2, 'Salt'],
    ])
  })

  it('limits excerpts', () => {
    expect(excerptOf(doc, 12).length).toBeLessThanOrEqual(13)
  })
})

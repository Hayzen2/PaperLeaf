import { describe, expect, it } from 'vitest'
import type { JSONContent } from '@tiptap/core'
import { fromMarkdown, toMarkdown } from '../../src/features/export/markdown'
import { escapeHtml, toHtml } from '../../src/features/export/html'
import { crc32, createZip } from '../../src/features/export/zip'
import { buildEpub } from '../../src/features/export/epub'

const doc: JSONContent = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Notes' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Plain and ' },
        { type: 'text', text: 'bold', marks: [{ type: 'bold' }] },
      ],
    },
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'One' }] }],
        },
      ],
    },
    {
      type: 'codeBlock',
      attrs: { language: 'ts' },
      content: [{ type: 'text', text: 'let a = 1' }],
    },
  ],
}

describe('markdown', () => {
  it('serialises common blocks', () => {
    const md = toMarkdown(doc, 'Title')
    expect(md).toContain('# Title')
    expect(md).toContain('## Notes')
    expect(md).toContain('**bold**')
    expect(md).toContain('- One')
    expect(md).toContain('```ts\nlet a = 1\n```')
  })

  it('round-trips headings, lists and code', () => {
    const back = fromMarkdown(toMarkdown(doc))
    const types = back.content?.map((node) => node.type)
    expect(types).toEqual(['heading', 'paragraph', 'bulletList', 'codeBlock'])
  })
})

describe('html', () => {
  it('escapes text and drops unsafe links', () => {
    expect(escapeHtml('<a & "b">')).toBe('&lt;a &amp; &quot;b&quot;&gt;')
    const html = toHtml({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'x',
              marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
            },
          ],
        },
      ],
    })
    expect(html).not.toContain('javascript:')
  })
})

describe('zip and epub', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })

  it('writes a valid zip signature and end record', () => {
    const zip = createZip([{ name: 'a.txt', data: 'hello' }])
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
    expect(view.getUint32(0, true)).toBe(0x04034b50)
    expect(view.getUint32(zip.length - 22, true)).toBe(0x06054b50)
  })

  it('stores the EPUB mimetype first and uncompressed', () => {
    const epub = buildEpub('Book', [{ title: 'One', html: '<p>Hi</p>' }], 'id1')
    const name = new TextDecoder().decode(epub.slice(30, 38))
    expect(name).toBe('mimetype')
    const view = new DataView(epub.buffer, epub.byteOffset)
    expect(view.getUint16(8, true)).toBe(0) // compression: stored
    expect(new TextDecoder().decode(epub.slice(38, 58))).toBe('application/epub+zip')
  })
})

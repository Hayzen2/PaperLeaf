import type { JSONContent } from '@tiptap/core'

/** Plain-text helpers over Tiptap JSON. Pure; unit tested. */

const blockTypes = new Set([
  'paragraph',
  'heading',
  'blockquote',
  'codeBlock',
  'listItem',
  'taskItem',
  'tableCell',
  'tableHeader',
  'horizontalRule',
])

export function plainText(node: JSONContent | undefined, includeCode = true): string {
  if (!node) return ''
  if (node.type === 'text') return node.text ?? ''
  if (node.type === 'hardBreak') return '\n'
  if (node.type === 'codeBlock' && !includeCode) return '\n'
  if (node.type === 'inkBlock') return ''
  const inner = (node.content ?? []).map((child) => plainText(child, includeCode)).join('')
  return blockTypes.has(node.type ?? '') ? `${inner}\n` : inner
}

export function countWords(text: string): number {
  const matches = text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)
  return matches ? matches.length : 0
}

export function countCharacters(text: string): number {
  return [...text.replace(/\n/g, '')].length
}

export function excerptOf(content: JSONContent, max = 140): string {
  const text = plainText(content, false).replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

export interface OutlineEntry {
  level: number
  text: string
  /** Index among heading nodes in document order. */
  index: number
}

export function outlineOf(content: JSONContent): OutlineEntry[] {
  const out: OutlineEntry[] = []
  const visit = (node: JSONContent) => {
    if (node.type === 'heading') {
      out.push({
        level: Number(node.attrs?.level ?? 1),
        text: plainText(node).trim(),
        index: out.length,
      })
      return
    }
    node.content?.forEach(visit)
  }
  visit(content)
  return out
}

export function emptyDocument(): JSONContent {
  return { type: 'doc', content: [{ type: 'paragraph' }] }
}

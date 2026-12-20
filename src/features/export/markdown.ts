import type { JSONContent } from '@tiptap/core'

/**
 * Tiptap JSON ⇄ Markdown. Pure; unit tested. Markdown has no handwriting, so
 * the exporter passes `ink` to turn each handwriting area into an image
 * reference; without it an area becomes a visible note saying so.
 */

function marksWrap(text: string, marks: JSONContent['marks']): string {
  let out = text
  for (const mark of marks ?? []) {
    if (mark.type === 'code') out = `\`${out}\``
    else if (mark.type === 'bold') out = `**${out}**`
    else if (mark.type === 'italic') out = `*${out}*`
    else if (mark.type === 'strike') out = `~~${out}~~`
    else if (mark.type === 'link') out = `[${out}](${String(mark.attrs?.href ?? '')})`
  }
  return out
}

function inline(node: JSONContent): string {
  return (node.content ?? [])
    .map((child) => {
      if (child.type === 'text') return marksWrap(child.text ?? '', child.marks)
      if (child.type === 'hardBreak') return '  \n'
      if (child.type === 'image')
        return `![${String(child.attrs?.alt ?? '')}](${String(child.attrs?.src ?? '')})`
      return inline(child)
    })
    .join('')
}

function block(node: JSONContent, indent = ''): string {
  switch (node.type) {
    case 'paragraph':
      return indent + inline(node)
    case 'heading':
      return `${'#'.repeat(Number(node.attrs?.level ?? 1))} ${inline(node)}`
    case 'blockquote':
      return (node.content ?? []).map((child) => block(child).replace(/^/gm, '> ')).join('\n>\n')
    case 'codeBlock': {
      const lang = String(node.attrs?.language ?? '')
      return `\`\`\`${lang === 'plaintext' ? '' : lang}\n${(node.content ?? []).map((t) => t.text ?? '').join('')}\n\`\`\``
    }
    case 'horizontalRule':
      return '---'
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return (node.content ?? [])
        .map((item, i) => {
          const marker =
            node.type === 'orderedList'
              ? `${i + 1}. `
              : node.type === 'taskList'
                ? `- [${item.attrs?.checked ? 'x' : ' '}] `
                : '- '
          const [first, ...rest] = item.content ?? []
          const head = indent + marker + (first ? block(first).trimStart() : '')
          const tail = rest.map((child) => block(child, `${indent}  `)).join('\n')
          return tail ? `${head}\n${tail}` : head
        })
        .join('\n')
    case 'table': {
      const rows = (node.content ?? []).map((row) =>
        (row.content ?? []).map((cell) =>
          (cell.content ?? [])
            .map((p) => inline(p))
            .join(' ')
            .replace(/\|/g, '\\|'),
        ),
      )
      if (!rows.length) return ''
      const width = Math.max(...rows.map((r) => r.length))
      const line = (cells: string[]) =>
        `| ${Array.from({ length: width }, (_, i) => cells[i] ?? '').join(' | ')} |`
      return [line(rows[0]!), line(Array(width).fill('---')), ...rows.slice(1).map(line)].join('\n')
    }
    case 'image':
      return `![${String(node.attrs?.alt ?? '')}](${String(node.attrs?.src ?? '')})`
    case 'inkBlock':
      return inkRenderer
        ? inkRenderer(node.attrs ?? {})
        : '> Handwriting area (not included in Markdown; open in Paperleaf to view it)'
    default:
      return inline(node)
  }
}

/** Set only while one `toMarkdown` call runs (the conversion is synchronous). */
let inkRenderer: ((attrs: Record<string, unknown>) => string) | null = null

export function toMarkdown(
  doc: JSONContent,
  title?: string,
  options: { ink?: (attrs: Record<string, unknown>) => string } = {},
): string {
  inkRenderer = options.ink ?? null
  try {
    return render(doc, title)
  } finally {
    inkRenderer = null
  }
}

function render(doc: JSONContent, title?: string): string {
  const body = (doc.content ?? [])
    .map((node) => block(node))
    .filter((text, i, all) => text || all[i - 1])
  const parts = title ? [`# ${title}`, ...body] : body
  return `${parts
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()}\n`
}

const textNode = (text: string): JSONContent[] => (text ? [{ type: 'text', text }] : [])

/** Parses a practical Markdown subset into Tiptap JSON for import. */
export function fromMarkdown(markdown: string): JSONContent {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const content: JSONContent[] = []
  let paragraph: string[] = []
  const flush = () => {
    if (paragraph.length)
      content.push({ type: 'paragraph', content: parseInline(paragraph.join(' ')) })
    paragraph = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const fence = /^```\s*([\w+-]*)/.exec(line)
    if (fence) {
      flush()
      const code: string[] = []
      while (++i < lines.length && !/^```/.test(lines[i]!)) code.push(lines[i]!)
      content.push({
        type: 'codeBlock',
        attrs: { language: fence[1] || 'plaintext' },
        content: textNode(code.join('\n')),
      })
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      flush()
      content.push({
        type: 'heading',
        attrs: { level: Math.min(4, heading[1]!.length) },
        content: parseInline(heading[2]!),
      })
      continue
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(line)) {
      flush()
      content.push({ type: 'horizontalRule' })
      continue
    }
    const task = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/.exec(line)
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line)
    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    if (task || bullet || ordered) {
      flush()
      const type = task ? 'taskList' : ordered ? 'orderedList' : 'bulletList'
      const itemType = task ? 'taskItem' : 'listItem'
      const text = task ? task[2]! : (ordered ?? bullet)![1]!
      const item: JSONContent = {
        type: itemType,
        ...(task ? { attrs: { checked: task[1] !== ' ' } } : {}),
        content: [{ type: 'paragraph', content: parseInline(text) }],
      }
      const last = content[content.length - 1]
      if (last?.type === type) last.content!.push(item)
      else content.push({ type, content: [item] })
      continue
    }
    const quote = /^>\s?(.*)$/.exec(line)
    if (quote) {
      flush()
      const last = content[content.length - 1]
      const para: JSONContent = { type: 'paragraph', content: parseInline(quote[1]!) }
      if (last?.type === 'blockquote') last.content!.push(para)
      else content.push({ type: 'blockquote', content: [para] })
      continue
    }
    if (!line.trim()) {
      flush()
      continue
    }
    paragraph.push(line.trim())
  }
  flush()
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }
}

function parseInline(text: string): JSONContent[] {
  const out: JSONContent[] = []
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|~~[^~]+~~|\[[^\]]+\]\([^)]+\))/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text))) {
    if (match.index > last) out.push({ type: 'text', text: text.slice(last, match.index) })
    const token = match[0]
    if (token.startsWith('**'))
      out.push({ type: 'text', text: token.slice(2, -2), marks: [{ type: 'bold' }] })
    else if (token.startsWith('~~'))
      out.push({ type: 'text', text: token.slice(2, -2), marks: [{ type: 'strike' }] })
    else if (token.startsWith('`'))
      out.push({ type: 'text', text: token.slice(1, -1), marks: [{ type: 'code' }] })
    else if (token.startsWith('[')) {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)!
      out.push({
        type: 'text',
        text: link[1]!,
        marks: [{ type: 'link', attrs: { href: link[2] } }],
      })
    } else out.push({ type: 'text', text: token.slice(1, -1), marks: [{ type: 'italic' }] })
    last = match.index + token.length
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) })
  return out.filter((node) => node.text)
}

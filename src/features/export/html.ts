import type { JSONContent } from '@tiptap/core'
import { inkBlockSvg } from '../ink/svg'

/** Minimal, escaped XHTML serializer for print/PDF and EPUB export. Pure. */

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function safeUrl(url: unknown): string {
  const value = String(url ?? '')
  return /^(https?:|mailto:|#|data:image\/)/i.test(value) ? escapeHtml(value) : '#'
}

function marks(text: string, list: JSONContent['marks']): string {
  let out = escapeHtml(text)
  for (const mark of list ?? []) {
    switch (mark.type) {
      case 'bold':
        out = `<strong>${out}</strong>`
        break
      case 'italic':
        out = `<em>${out}</em>`
        break
      case 'underline':
        out = `<u>${out}</u>`
        break
      case 'strike':
        out = `<s>${out}</s>`
        break
      case 'code':
        out = `<code>${out}</code>`
        break
      case 'highlight':
        out = `<mark>${out}</mark>`
        break
      case 'link':
        out = `<a href="${safeUrl(mark.attrs?.href)}">${out}</a>`
        break
    }
  }
  return out
}

export interface HtmlOptions {
  /** Draw notebook paper guidelines behind handwriting. Defaults to true. */
  guidelines?: boolean
}

function children(node: JSONContent, options: HtmlOptions): string {
  return (node.content ?? []).map((child) => render(child, options)).join('')
}

function render(node: JSONContent, options: HtmlOptions): string {
  const align =
    node.attrs?.textAlign && node.attrs.textAlign !== 'left'
      ? ` style="text-align:${escapeHtml(String(node.attrs.textAlign))}"`
      : ''
  switch (node.type) {
    case 'doc':
      return children(node, options)
    case 'text':
      return marks(node.text ?? '', node.marks)
    case 'hardBreak':
      return '<br/>'
    case 'paragraph':
      return `<p${align}>${children(node, options)}</p>`
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)))
      return `<h${level}${align}>${children(node, options)}</h${level}>`
    }
    case 'blockquote':
      return `<blockquote>${children(node, options)}</blockquote>`
    case 'bulletList':
      return `<ul>${children(node, options)}</ul>`
    case 'orderedList':
      return `<ol>${children(node, options)}</ol>`
    case 'taskList':
      return `<ul class="tasks">${children(node, options)}</ul>`
    case 'listItem':
      return `<li>${children(node, options)}</li>`
    case 'taskItem':
      return `<li>${node.attrs?.checked ? '☑' : '☐'} ${children(node, options)}</li>`
    case 'codeBlock':
      return `<pre><code>${escapeHtml((node.content ?? []).map((t) => t.text ?? '').join(''))}</code></pre>`
    case 'horizontalRule':
      return '<hr/>'
    case 'image':
      return `<img src="${safeUrl(node.attrs?.src)}" alt="${escapeHtml(String(node.attrs?.alt ?? ''))}"/>`
    case 'table':
      return `<table>${children(node, options)}</table>`
    case 'tableRow':
      return `<tr>${children(node, options)}</tr>`
    case 'tableHeader':
      return `<th>${children(node, options)}</th>`
    case 'tableCell':
      return `<td>${children(node, options)}</td>`
    case 'inkBlock':
      return `<figure class="ink-block">${inkBlockSvg(node.attrs ?? {}, { guidelines: options.guidelines !== false })}</figure>`
    default:
      return children(node, options)
  }
}

export function toHtml(doc: JSONContent, options: HtmlOptions = {}): string {
  return render(doc, options)
}

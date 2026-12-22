import { normalizePageSettings, type PageSettings } from '@/features/paper/paper'
import { inkBlockSvg } from '@/features/ink/drawing/inkSvg'
import { buildEpub, type EpubChapter } from './formats/epub'
import { escapeHtml, toHtml } from './formats/html'
import { buildPrintHtml, inkPageExport } from './formats/print'
import { toMarkdown } from './formats/markdown'
import { createZip } from './formats/zip'
import { collectDocuments, type ExportTarget } from './collectDocuments'
import { type Progress, yieldToUi } from './progress'
import { downloadBlob, safeFilename } from './download'

export interface MarkdownResult {
  /** Handwriting written out as SVG images beside the Markdown file. */
  images: number
}

/**
 * Exports a .md file. Markdown cannot hold handwriting, so documents with handwriting
 * become a .zip with SVG images beside the text.
 */
export async function exportMarkdown(
  itemId: ExportTarget,
  progress?: Progress,
  appDefaults: Partial<PageSettings> = {},
  guidelines = true,
): Promise<MarkdownResult> {
  const { root, docs } = await collectDocuments(itemId)
  const images: { name: string; data: string }[] = []
  const addImage = (svg: string, label: string) => {
    const name = `handwriting/${String(images.length + 1).padStart(3, '0')}-${slug(label)}.svg`
    images.push({ name, data: svg })
    return `![Handwriting: ${label.replace(/[[\]]/g, '')}](${name})`
  }
  const parts: string[] = []
  for (const [i, { item, record, layers, handwritten }] of docs.entries()) {
    if (item.surface === 'ink') {
      const { svg } = inkPageExport(item, record, layers, appDefaults, guidelines)
      parts.push(`## ${item.title}\n\n${addImage(svg, item.title)}\n`)
    } else if (handwritten) {
      parts.push(`# ${item.title}\n`)
    } else {
      let area = 0
      parts.push(
        toMarkdown(record.content, item.title, {
          ink: (attrs) => addImage(inkBlockSvg(attrs, { guidelines }), `${item.title} ${++area}`),
        }),
      )
    }
    progress?.(i + 1, docs.length, item.title)
    await yieldToUi()
  }
  const name = safeFilename(root.title)
  const markdown = parts.join('\n\n')
  if (!images.length) {
    downloadBlob(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }), `${name}.md`)
  } else {
    const zip = createZip([{ name: `${name}.md`, data: markdown }, ...images])
    downloadBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), `${name}.zip`)
  }
  return { images: images.length }
}

function slug(text: string): string {
  return (
    text
      .toLocaleLowerCase('en')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'page'
  )
}

/**
 * Creates one EPUB section per document. Handwritten pages join the section of their note
 * or chapter.
 */
export async function exportEpub(
  itemId: ExportTarget,
  progress?: Progress,
  guidelines = true,
  appDefaults: Partial<PageSettings> = {},
) {
  const { root, docs, manuscript } = await collectDocuments(itemId)
  if (!docs.length) throw new Error('There is nothing to export yet.')
  const chapters: (EpubChapter & { id: string })[] = []
  for (const [i, { item, record, layers, handwritten }] of docs.entries()) {
    if (item.surface === 'ink') {
      const { svg } = inkPageExport(item, record, layers, appDefaults, guidelines)
      const figure = `<figure class="ink-block" aria-label="${escapeHtml(item.title)}">${svg}</figure>`
      const owner = chapters.at(-1)
      if (owner && owner.id === item.parentId) owner.html += figure
      else chapters.push({ id: item.id, title: item.title, html: figure })
    } else {
      chapters.push({
        id: item.id,
        title: item.title,
        html: handwritten ? '' : toHtml(record.content, { guidelines }),
      })
    }
    progress?.(i + 1, docs.length, item.title)
    await yieldToUi()
  }
  const data = buildEpub(
    root.title,
    chapters,
    root.id,
    manuscript
      ? {
          author: manuscript.author,
          subtitle: manuscript.subtitle,
          cover: manuscript.cover,
          contents: manuscript.contents,
        }
      : {},
  )
  downloadBlob(
    new Blob([data as BlobPart], { type: 'application/epub+zip' }),
    `${safeFilename(root.title)}.epub`,
  )
}

/** Opens the browser's print dialog, where the user can choose "Save as PDF". */
export async function exportPdf(
  itemId: ExportTarget,
  defaultPage: Partial<PageSettings>,
  guidelines = true,
) {
  const { root, docs, manuscript } = await collectDocuments(itemId)
  if (!docs.length) throw new Error('There is nothing to export yet.')
  // Typed documents use the first typed document's page setup.
  const firstTyped = docs.find(({ item, handwritten }) => item.surface !== 'ink' && !handwritten)
  const typedPage = normalizePageSettings({ ...defaultPage, ...firstTyped?.record.page })
  const html = buildPrintHtml(root.title, docs, defaultPage, typedPage, { guidelines, manuscript })
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.append(frame)
  const doc = frame.contentDocument!
  doc.open()
  doc.write(html)
  doc.close()
  await new Promise((resolve) => setTimeout(resolve, 150))
  frame.contentWindow?.focus()
  frame.contentWindow?.print()
  setTimeout(() => frame.remove(), 1000)
}

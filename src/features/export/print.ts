import type { DocumentRecord } from '../documents/types'
import type { LibraryItem, ManuscriptOptions } from '../library/types'
import { inkPageSvg } from '../ink/svg'
import { pageDimensionsMm, type PageSettings } from '../paper/paper'
import {
  pageGuideArea,
  pagePaper,
  readInkPage,
  resolvePageSettings,
  type PaperLayer,
} from '../notebooks/notebooks'
import { escapeHtml, toHtml } from './html'

/** Builds the print document behind PDF export. Pure; unit tested. */

export interface PrintEntry {
  item: LibraryItem
  record: DocumentRecord
  /** Paper layers above a handwritten page (notebook, then document defaults). */
  layers: PaperLayer[]
  /** A note or chapter written as handwritten pages: no text of its own. */
  handwritten?: boolean
}

export interface PrintOptions {
  guidelines: boolean
  /** Front matter and page numbers of a manuscript export. */
  manuscript?: (ManuscriptOptions & { title: string }) | null
}

const typedCss = `body{font-family:Georgia,'Times New Roman',serif;font-size:11.5pt;line-height:1.55;color:#1d181c;margin:0}
h1,h2,h3{line-height:1.25;break-after:avoid}pre{white-space:pre-wrap;font:9pt ui-monospace,Consolas,monospace;background:#f5f0f2;padding:6pt;border-radius:3pt}
blockquote{margin-left:0;padding-left:10pt;border-left:1.5pt solid #b76e72;font-style:italic}
img{max-width:100%}table{border-collapse:collapse;width:100%}td,th{border:.5pt solid #888;padding:3pt 5pt}
ul.tasks{list-style:none;padding-left:0}figure.ink-block{margin:8pt 0;break-inside:avoid}
svg{-webkit-print-color-adjust:exact;print-color-adjust:exact}figure.ink-block svg{display:block;max-width:100%;height:auto}
section.ink{margin:0;padding:0;overflow:hidden}section.ink svg{display:block;width:100%;height:100%}
section.cover{page:cover;display:flex;flex-direction:column;justify-content:center;text-align:center;min-height:90vh}
section.cover h1{font-size:28pt;margin:0 0 10pt}section.cover p{margin:4pt 0;font-size:13pt;color:#5a4f57}
section.contents h1{font-size:18pt}section.contents ol{padding-left:16pt;line-height:1.9}`

function round(n: number): number {
  return Math.round(n * 100) / 100
}

/**
 * One handwritten page as a full-page SVG on its resolved paper, plus its
 * size in millimetres. Shared by PDF, EPUB and Markdown export.
 */
export function inkPageExport(
  item: LibraryItem,
  record: DocumentRecord,
  layers: readonly PaperLayer[],
  appDefaults: Partial<PageSettings>,
  guidelines: boolean,
): { svg: string; mm: { w: number; h: number } } {
  const settings = resolvePageSettings(appDefaults, [...layers, item.page])
  const mm = pageDimensionsMm(settings)
  const area = pageGuideArea(settings)
  const paper = pagePaper(settings)
  const ruled =
    paper.template === 'ruled' || paper.template === 'narrow' || paper.template === 'wide'
  const data = readInkPage(record.content)
  const svg = inkPageSvg(
    {
      id: item.id,
      strokes: data.strokes,
      conversions: data.conversions,
      width: area.width,
      height: area.height,
      paper,
      guideArea: {
        left: ruled ? 0 : area.left,
        top: area.top,
        width: ruled ? area.width : area.width - area.left - area.right,
        height: area.height - area.top - area.bottom,
      },
      marginX: area.left,
    },
    { guidelines },
  )
  return { svg, mm }
}

/**
 * Typed documents print with the typed page setup and margins. Each
 * handwritten page prints edge to edge on its own paper size through a named
 * CSS page, so one export can mix sizes and orientations.
 */
export function buildPrintHtml(
  title: string,
  entries: readonly PrintEntry[],
  appDefaults: Partial<PageSettings>,
  typedPage: PageSettings,
  options: PrintOptions,
): string {
  const { guidelines, manuscript } = options
  const named = new Map<string, { w: number; h: number }>()
  const sections: string[] = []
  if (manuscript?.cover) {
    sections.push(
      `<section class="cover"><h1>${escapeHtml(manuscript.title)}</h1>${
        manuscript.subtitle ? `<p>${escapeHtml(manuscript.subtitle)}</p>` : ''
      }${manuscript.author ? `<p>${escapeHtml(manuscript.author)}</p>` : ''}</section>`,
    )
  }
  if (manuscript?.contents) {
    const chapters = entries.filter(({ item }) => item.kind === 'chapter')
    const listed = chapters.length ? chapters : entries.filter(({ item }) => item.kind !== 'page')
    if (listed.length) {
      const breakBefore = sections.length ? 'break-before:page;' : ''
      sections.push(
        `<section class="contents typed" style="${breakBefore}"><h1>Contents</h1><ol>${listed
          .map(({ item }) => `<li>${escapeHtml(item.title)}</li>`)
          .join('')}</ol></section>`,
      )
    }
  }
  for (const { item, record, layers, handwritten } of entries) {
    const breakBefore = sections.length ? 'break-before:page;' : ''
    if (item.surface === 'ink') {
      const { svg, mm } = inkPageExport(item, record, layers, appDefaults, guidelines)
      const name = `ink-${Math.round(mm.w * 10)}x${Math.round(mm.h * 10)}`
      named.set(name, mm)
      sections.push(
        `<section class="ink" style="${breakBefore}page:${name};width:${round(mm.w)}mm;height:${round(mm.h)}mm">${svg}</section>`,
      )
      continue
    }
    // Handwritten notes and chapters hold pages, not text: a chapter keeps
    // its title page, a note goes straight to its pages.
    if (handwritten && item.kind !== 'chapter') continue
    sections.push(
      `<section class="typed" style="${breakBefore}"><h1>${escapeHtml(item.title)}</h1>${
        handwritten ? '' : toHtml(record.content, { guidelines })
      }</section>`,
    )
  }
  const { w, h } = pageDimensionsMm(typedPage)
  const m = typedPage.margins
  const pages = [...named.entries()]
    .map(([name, mm]) => `@page ${name}{size:${round(mm.w)}mm ${round(mm.h)}mm;margin:0}`)
    .join('')
  // Numbers sit in the bottom margin of typed pages; the cover and
  // edge-to-edge handwritten pages have no margin to hold them.
  const numbers = manuscript?.pageNumbers
    ? `@page{@bottom-center{content:counter(page);font:9pt Georgia,serif;color:#5a4f57}}@page cover{@bottom-center{content:none}}`
    : ''
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>@page{size:${round(w)}mm ${round(h)}mm;margin:${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm}${pages}${numbers}
${typedCss}</style></head><body>${sections.join('')}</body></html>`
}

import { describe, expect, it } from 'vitest'
import {
  currentSlot,
  layoutPages,
  slotsInView,
} from '@/features/notebooks/pageStack/pageStackLayout'
import {
  inkPageContent,
  readInkPage,
  writeInkPage,
} from '@/features/notebooks/pageStack/inkPageContent'
import { notebookTemplates, templateOf } from '@/features/notebooks/notebookTemplates'
import { pagePaper, paperLayers, resolvePageSettings } from '@/features/notebooks/pageSettings'
import { InkHistory } from '@/features/notebooks/pageStack/inkHistory'
import { isDefaultPageTitle } from '@/features/notebooks/pageStack/inkPageContent'
import { buildPrintHtml } from '@/features/export/formats/print'
import { buildEpub } from '@/features/export/formats/epub'
import { toMarkdown } from '@/features/export/formats/markdown'
import { encodeStroke } from '@/features/ink/drawing/geometry'
import { itemLabel, writingOf, type LibraryItem } from '@/features/library/types'
import { defaultPageSettings, normalizePageSettings } from '@/features/paper/paper'

function item(partial: Partial<LibraryItem>): LibraryItem {
  return {
    id: 'x',
    kind: 'page',
    parentId: null,
    title: 'Page 1',
    order: 1024,
    favorite: false,
    tags: [],
    createdAt: 0,
    updatedAt: 0,
    lastOpenedAt: null,
    trashedAt: null,
    ...partial,
  }
}

const stroke = encodeStroke({
  id: 's1',
  color: 'ink',
  width: 2,
  points: [
    { x: 100, y: 100, pressure: 0.6, timestamp: 0 },
    { x: 140, y: 110, pressure: 0.7, timestamp: 8 },
    { x: 180, y: 104, pressure: 0.5, timestamp: 16 },
  ],
})

describe('notebook templates', () => {
  it('configure settings instead of creating new kinds of entity', () => {
    for (const option of notebookTemplates) {
      const notebook = item({
        kind: 'notebook',
        structure: option.structure,
        writing: option.writing,
      })
      expect(notebook.kind).toBe('notebook')
      expect(templateOf(notebook)).toBe(option.id)
    }
  })

  it('keeps a manuscript a manuscript whatever its writing mode', () => {
    for (const writing of ['typed', 'handwritten', 'mixed'] as const) {
      expect(templateOf({ structure: 'manuscript', writing })).toBe('manuscript')
    }
    expect(templateOf(null)).toBe('standard')
  })

  it('labels items by structure and writing mode', () => {
    expect(itemLabel(item({ kind: 'notebook', structure: 'manuscript' }))).toBe('Manuscript')
    expect(itemLabel(item({ kind: 'note', writing: 'handwritten' }))).toBe('Handwritten note')
    expect(itemLabel(item({ kind: 'page', surface: 'ink' }))).toBe('Handwritten page')
    expect(itemLabel(item({ kind: 'notebook' }))).toBe('Notebook')
    expect(writingOf(item({ kind: 'note' }))).toBe('typed')
  })
})

describe('handwritten page settings', () => {
  const notebook = item({
    kind: 'notebook',
    pageDefaults: { template: 'dotted', size: 'A5', margins: { top: 10 } as never },
  })
  const note = item({ kind: 'note', writing: 'handwritten', pageDefaults: { template: 'wide' } })

  it('defaults to ruled paper', () => {
    expect(resolvePageSettings(defaultPageSettings, []).template).toBe('ruled')
  })

  it('inherits app, notebook, document and page settings in that order', () => {
    const fromNotebook = resolvePageSettings(
      defaultPageSettings,
      paperLayers(notebook, null, item({})),
    )
    expect(fromNotebook.template).toBe('dotted')
    expect(fromNotebook.size).toBe('A5')
    expect(fromNotebook.margins.top).toBe(10)
    expect(fromNotebook.margins.left).toBeGreaterThan(0)

    // The note's defaults beat the notebook's; untouched keys still inherit.
    const fromNote = resolvePageSettings(defaultPageSettings, paperLayers(notebook, note, item({})))
    expect(fromNote.template).toBe('wide')
    expect(fromNote.size).toBe('A5')

    // An explicit page override wins over everything above it.
    const own = resolvePageSettings(
      defaultPageSettings,
      paperLayers(notebook, note, item({ page: { template: 'grid', orientation: 'landscape' } })),
    )
    expect(own.template).toBe('grid')
    expect(own.orientation).toBe('landscape')
    expect(own.size).toBe('A5')
  })

  it('works for a standalone note outside any notebook', () => {
    const settings = resolvePageSettings(defaultPageSettings, paperLayers(null, note, item({})))
    expect(settings.template).toBe('wide')
  })

  it('reads a stored Cornell page as ruled', () => {
    const page = item({ page: { template: 'cornell' as never } })
    expect(
      resolvePageSettings(defaultPageSettings, paperLayers(notebook, null, page)).template,
    ).toBe('ruled')
  })

  it('turns line spacing in millimetres into guideline pixels', () => {
    const paper = pagePaper(normalizePageSettings({ template: 'ruled', lineSpacingMm: 10 }))
    expect(paper.spacing).toBeCloseTo(37.8, 1)
    expect(pagePaper(normalizePageSettings({ template: 'blank' })).margin).toBe(false)
  })
})

describe('handwritten page content', () => {
  it('round-trips strokes through a document with one ink node', () => {
    const content = inkPageContent([stroke])
    expect(content.content).toHaveLength(1)
    expect(readInkPage(content).strokes).toEqual([stroke])
    const next = writeInkPage(content, { strokes: [] })
    expect(readInkPage(next).strokes).toEqual([])
    expect(next.content![0]!.attrs!.id).toBe(content.content![0]!.attrs!.id)
  })

  it('reads typed content as an empty page instead of failing', () => {
    expect(readInkPage({ type: 'doc', content: [{ type: 'paragraph' }] }).strokes).toEqual([])
  })
})

describe('page stack virtualisation', () => {
  const pages = Array.from({ length: 50 }, (_, i) => ({ id: `p${i}`, width: 794, height: 1123 }))

  it('knows every page position before any page loads', () => {
    const { slots, total } = layoutPages(pages, 0.5, 20)
    expect(slots[1]!.top).toBe(20 + 562 + 20)
    expect(total).toBe(20 + 50 * (562 + 20))
  })

  it('mounts only the pages near the viewport', () => {
    const { slots } = layoutPages(pages, 1)
    const range = slotsInView(slots, 1151 * 10, 800, 800)
    expect(range.end - range.start).toBeLessThanOrEqual(3)
    expect(range.start).toBeGreaterThan(8)
    expect(currentSlot(slots, 1151 * 10, 800)).toBe(10)
  })
})

describe('handwritten page history', () => {
  it('undoes and redoes per page and clears redo on a new change', () => {
    const history = new InkHistory(2)
    const a = { strokes: [], conversions: [] }
    const b = { strokes: [stroke], conversions: [] }
    history.push({ pageId: 'p1', before: a, after: b })
    expect(history.undo()!.before).toBe(a)
    expect(history.canRedo).toBe(true)
    expect(history.redo()!.after).toBe(b)
    history.push({ pageId: 'p2', before: a, after: b })
    history.push({ pageId: 'p3', before: a, after: b })
    expect(history.undo()!.pageId).toBe('p3')
    expect(history.undo()!.pageId).toBe('p2')
    expect(history.undo()).toBeNull()
  })

  it('forgets pages that left the view', () => {
    const history = new InkHistory()
    history.push({
      pageId: 'gone',
      before: { strokes: [], conversions: [] },
      after: { strokes: [], conversions: [] },
    })
    history.forget(new Set(['kept']))
    expect(history.canUndo).toBe(false)
  })

  it('recognises default page titles', () => {
    expect(isDefaultPageTitle('Page 3')).toBe(true)
    expect(isDefaultPageTitle('Page 3 (copy 2)')).toBe(true)
    expect(isDefaultPageTitle('Sketch of the harbour')).toBe(false)
  })
})

describe('PDF print document', () => {
  const page = item({
    id: 'p1',
    parentId: 'c1',
    surface: 'ink',
    page: { orientation: 'landscape' },
  })
  const record = { id: 'p1', title: 'Page 1', content: inkPageContent([stroke]), updatedAt: 0 }
  const entry = { item: page, record, layers: [] }

  it('prints each handwritten page edge to edge on its own paper size', () => {
    const html = buildPrintHtml('Field notes', [entry], defaultPageSettings, defaultPageSettings, {
      guidelines: true,
    })
    expect(html).toContain('@page ink-2970x2100{size:297mm 210mm;margin:0}')
    expect(html).toContain('page:ink-2970x2100')
    expect(html).toContain('<pattern')
    expect(html).toContain('<path')
  })

  it('leaves guidelines out on request but keeps the strokes', () => {
    const html = buildPrintHtml('x', [entry], defaultPageSettings, defaultPageSettings, {
      guidelines: false,
    })
    expect(html).not.toContain('<pattern')
    expect(html.match(/<path/g)).toHaveLength(1)
  })

  it('uses notebook paper inherited through the layers', () => {
    const plain = item({ id: 'p2', surface: 'ink' })
    const html = buildPrintHtml(
      'x',
      [{ item: plain, record, layers: [{ size: 'A5' }] }],
      defaultPageSettings,
      defaultPageSettings,
      { guidelines: true },
    )
    expect(html).toContain('@page ink-1480x2100{size:148mm 210mm;margin:0}')
  })

  const chapter = (id: string, title: string) => ({
    item: item({ id, kind: 'chapter', title }),
    record: {
      id,
      title,
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Body' }] }],
      },
      updatedAt: 0,
    },
    layers: [],
  })

  it('adds a manuscript cover, contents and page numbers', () => {
    const html = buildPrintHtml(
      'The Salt Archive',
      [chapter('c1', 'Low Tide'), chapter('c2', 'Crystals')],
      defaultPageSettings,
      defaultPageSettings,
      {
        guidelines: true,
        manuscript: {
          title: 'The Salt Archive',
          author: 'A. Writer',
          cover: true,
          contents: true,
          pageNumbers: true,
        },
      },
    )
    expect(html).toContain('<section class="cover"><h1>The Salt Archive</h1><p>A. Writer</p>')
    expect(html).toContain('<h1>Contents</h1><ol><li>Low Tide</li><li>Crystals</li></ol>')
    expect(html).toContain('@bottom-center{content:counter(page)')
    expect(html).toContain('@page cover{@bottom-center{content:none}}')
    // Chapters keep their order after the front matter.
    expect(html.indexOf('Low Tide</h1>')).toBeLessThan(html.indexOf('Crystals</h1>'))
  })

  it('omits front matter for a plain notebook or single chapter', () => {
    const html = buildPrintHtml(
      'x',
      [chapter('c1', 'Low Tide')],
      defaultPageSettings,
      defaultPageSettings,
      {
        guidelines: true,
      },
    )
    expect(html).not.toContain('class="cover"')
    expect(html).not.toContain('Contents')
    expect(html).not.toContain('counter(page)')
  })

  it('prints a handwritten note as its pages only', () => {
    const note = {
      item: item({ id: 'n1', kind: 'note', title: 'Exercises', writing: 'handwritten' }),
      record: { id: 'n1', title: 'Exercises', content: { type: 'doc' }, updatedAt: 0 },
      layers: [],
      handwritten: true,
    }
    const html = buildPrintHtml('x', [note, entry], defaultPageSettings, defaultPageSettings, {
      guidelines: true,
    })
    expect(html).not.toContain('<h1>Exercises</h1>')
    expect(html).toContain('section class="ink"')
  })
})

describe('EPUB and Markdown export', () => {
  it('puts a manuscript cover and contents in the reading order', () => {
    const zip = buildEpub('Novel', [{ title: 'One', html: '<p>x</p>' }], 'id1', {
      author: 'A. Writer',
      cover: true,
      contents: true,
    })
    const text = new TextDecoder().decode(zip)
    expect(text).toContain('<dc:creator>A. Writer</dc:creator>')
    expect(text).toContain(
      '<spine><itemref idref="cover"/><itemref idref="nav"/><itemref idref="c1"/>',
    )
    expect(text).toContain('OEBPS/cover.xhtml')
  })

  it('never drops handwriting from Markdown silently', () => {
    const doc = { type: 'doc', content: [{ type: 'inkBlock', attrs: { id: 'i1' } }] }
    expect(toMarkdown(doc)).toContain('Handwriting area (not included in Markdown')
    expect(
      toMarkdown(doc, undefined, { ink: () => '![Handwriting](handwriting/001.svg)' }),
    ).toContain('![Handwriting](handwriting/001.svg)')
  })
})

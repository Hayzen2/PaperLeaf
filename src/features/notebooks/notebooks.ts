import type { JSONContent } from '@tiptap/core'
import type {
  LibraryItem,
  ManuscriptOptions,
  NotebookStructure,
  WritingMode,
} from '../library/types'
import { createId } from '../../lib/id'
import type { EncodedStroke, InkConversion } from '../ink/types'
import { defaultInkPaper, type InkPaper } from '../paper/guidelines'
import {
  MM_TO_PX,
  normalizePageSettings,
  pageDimensionsPx,
  type PageSettings,
} from '../paper/paper'

/**
 * Notebook templates, writing modes, page settings and handwritten pages.
 * Pure functions; unit tested.
 */

export interface WritingOption {
  id: WritingMode
  label: string
  description: string
}

/** Choices in the New Note dialog. */
export const noteModes: WritingOption[] = [
  {
    id: 'typed',
    label: 'Typed note',
    description: 'Rich text, code and tables, with optional handwriting areas.',
  },
  {
    id: 'handwritten',
    label: 'Handwritten note',
    description: 'Full pages of notebook paper. Write anywhere with a stylus or mouse.',
  },
  {
    id: 'mixed',
    label: 'Mixed note',
    description: 'Typed text with full handwritten pages wherever you want them.',
  },
]

/** Writing choices for a manuscript's chapters. */
export const chapterModes: WritingOption[] = [
  { id: 'typed', label: 'Typed', description: 'Chapters of typed text.' },
  { id: 'handwritten', label: 'Handwritten', description: 'Chapters of full handwritten pages.' },
  { id: 'mixed', label: 'Mixed', description: 'Typed chapters with handwritten pages.' },
]

export type NotebookTemplate = 'standard' | 'handwritten' | 'manuscript' | 'mixed'

export interface TemplateOption {
  id: NotebookTemplate
  label: string
  description: string
  structure: NotebookStructure
  writing: WritingMode
}

/**
 * Templates only set a notebook's starting configuration (structure, default
 * writing mode and paper); every setting can be changed later.
 */
export const notebookTemplates: TemplateOption[] = [
  {
    id: 'standard',
    label: 'Standard notebook',
    description: 'General notes in any order, grouped in folders.',
    structure: 'collection',
    writing: 'typed',
  },
  {
    id: 'handwritten',
    label: 'Handwritten notebook',
    description: 'New notes start as full pages of notebook paper.',
    structure: 'collection',
    writing: 'handwritten',
  },
  {
    id: 'manuscript',
    label: 'Manuscript',
    description: 'Ordered chapters with a cover, contents and page numbers.',
    structure: 'manuscript',
    writing: 'typed',
  },
  {
    id: 'mixed',
    label: 'Mixed notebook',
    description: 'Typed notes with handwritten pages wherever you want them.',
    structure: 'collection',
    writing: 'mixed',
  },
]

/** The template a notebook's current settings correspond to. */
export function templateOf(
  notebook: Pick<LibraryItem, 'structure' | 'writing'> | null | undefined,
): NotebookTemplate {
  if (notebook?.structure === 'manuscript') return 'manuscript'
  if (notebook?.writing === 'handwritten') return 'handwritten'
  if (notebook?.writing === 'mixed') return 'mixed'
  return 'standard'
}

export const defaultManuscript: ManuscriptOptions = {
  cover: true,
  contents: true,
  pageNumbers: true,
}

/** Paper for new handwritten pages: ruled, with a margin line. */
export const defaultHandwrittenPage: Partial<PageSettings> = {
  template: 'ruled',
  layout: 'paginated',
  marginLine: true,
  margins: { top: 20, right: 12, bottom: 12, left: 24 },
}

/** Paper defaults stored at one level: a notebook, a document or a page. */
export type PaperLayer = Partial<PageSettings> | null | undefined

/**
 * Settings for one handwritten page: app defaults, the handwritten-page
 * defaults, then each layer in order (notebook defaults, document defaults,
 * the page's own overrides). A later layer wins.
 */
export function resolvePageSettings(
  appDefaults: Partial<PageSettings>,
  layers: readonly PaperLayer[],
): PageSettings {
  const merged: Partial<PageSettings> = { ...appDefaults, ...defaultHandwrittenPage }
  let margins = {
    ...normalizePageSettings(appDefaults).margins,
    ...defaultHandwrittenPage.margins,
  }
  for (const layer of layers) {
    if (!layer) continue
    Object.assign(merged, layer)
    margins = { ...margins, ...layer.margins }
  }
  return normalizePageSettings({ ...merged, margins })
}

/** The paper layers above a page: its notebook's, then its document's defaults. */
export function paperLayers(
  notebook: LibraryItem | null | undefined,
  document: LibraryItem | null | undefined,
  page?: LibraryItem | null,
): PaperLayer[] {
  return [notebook?.pageDefaults, document?.pageDefaults, page?.page]
}

export function hasOverrides(page: LibraryItem | null | undefined): boolean {
  return Boolean(page?.page && Object.keys(page.page).length)
}

export const LINE_SPACING_MM: [number, number] = [4, 16]

/** Notebook guideline style for a page, in page pixels. */
export function pagePaper(settings: PageSettings): InkPaper {
  return {
    ...defaultInkPaper,
    template: settings.template,
    spacing:
      settings.lineSpacingMm == null
        ? null
        : Math.round(
            Math.min(LINE_SPACING_MM[1], Math.max(LINE_SPACING_MM[0], settings.lineSpacingMm)) *
              MM_TO_PX *
              10,
          ) / 10,
    margin: settings.marginLine && settings.template !== 'blank',
  }
}

/** Writable area and margin rule of a page in page pixels. */
export function pageGuideArea(settings: PageSettings): {
  width: number
  height: number
  top: number
  bottom: number
  left: number
  right: number
} {
  const { w, h } = pageDimensionsPx(settings)
  const m = settings.margins
  return {
    width: w,
    height: h,
    top: m.top * MM_TO_PX,
    bottom: m.bottom * MM_TO_PX,
    left: m.left * MM_TO_PX,
    right: m.right * MM_TO_PX,
  }
}

// --- Handwritten page content -------------------------------------------

/**
 * A handwritten page is stored as a document holding one ink node. Autosave,
 * versions, backup, recovery and EPUB export then work unchanged, and the
 * page still opens if it is ever viewed as a typed document.
 */
export function inkPageContent(
  strokes: EncodedStroke[] = [],
  conversions: InkConversion[] = [],
  size?: { width: number; height: number },
): JSONContent {
  return {
    type: 'doc',
    content: [
      {
        type: 'inkBlock',
        attrs: {
          id: createId('ink'),
          height: Math.round(size?.height ?? 1123),
          strokes,
          conversions,
          paper: null,
        },
      },
    ],
  }
}

export interface InkPageData {
  strokes: EncodedStroke[]
  conversions: InkConversion[]
}

/** Reads strokes from a page document; any non-ink content is ignored. */
export function readInkPage(content: JSONContent | undefined): InkPageData {
  const node = content?.content?.find((child) => child.type === 'inkBlock')
  return {
    strokes: (node?.attrs?.strokes as EncodedStroke[] | undefined) ?? [],
    conversions: (node?.attrs?.conversions as InkConversion[] | undefined) ?? [],
  }
}

/** Writes strokes back into a page document, keeping the node's other attributes. */
export function writeInkPage(
  content: JSONContent | undefined,
  data: Partial<InkPageData>,
): JSONContent {
  const base = content?.content?.some((child) => child.type === 'inkBlock')
    ? content
    : inkPageContent()
  return {
    ...base,
    content: base.content!.map((child) =>
      child.type === 'inkBlock' ? { ...child, attrs: { ...child.attrs, ...data } } : child,
    ),
  }
}

// --- Page stack layout and virtualisation ---------------------------------

export const PAGE_GAP = 28

export interface PageSlot {
  id: string
  top: number
  width: number
  height: number
}

/** Positions of every page in the stack at a zoom, known before any page loads. */
export function layoutPages(
  pages: { id: string; width: number; height: number }[],
  zoom: number,
  gap = PAGE_GAP,
): { slots: PageSlot[]; total: number; maxWidth: number } {
  let top = gap
  let maxWidth = 0
  const slots = pages.map((page) => {
    const slot = {
      id: page.id,
      top,
      width: Math.round(page.width * zoom),
      height: Math.round(page.height * zoom),
    }
    top += slot.height + gap
    maxWidth = Math.max(maxWidth, slot.width)
    return slot
  })
  return { slots, total: top, maxWidth }
}

/** Indices [start, end) of slots overlapping the viewport widened by `overscan` px. */
export function slotsInView(
  slots: readonly PageSlot[],
  scrollTop: number,
  viewportHeight: number,
  overscan: number,
): { start: number; end: number } {
  const top = scrollTop - overscan
  const bottom = scrollTop + viewportHeight + overscan
  let start = 0
  while (start < slots.length && slots[start]!.top + slots[start]!.height < top) start++
  let end = start
  while (end < slots.length && slots[end]!.top <= bottom) end++
  return { start, end }
}

/** Index of the page whose area covers most of the upper third of the viewport. */
export function currentSlot(
  slots: readonly PageSlot[],
  scrollTop: number,
  viewportHeight: number,
): number {
  const probe = scrollTop + viewportHeight / 3
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i]!
    if (probe < slot.top + slot.height + PAGE_GAP / 2) return i
  }
  return Math.max(0, slots.length - 1)
}

/** Paper sizes, templates and page geometry. Pure functions; unit tested. */

export type PaperSizeId = 'A3' | 'A4' | 'A5' | 'B5' | 'Letter' | 'Legal' | 'custom'
export type PaperTemplate = 'blank' | 'ruled' | 'narrow' | 'wide' | 'dotted' | 'grid'
export type Orientation = 'portrait' | 'landscape'
export type LayoutMode = 'paginated' | 'continuous'

export interface PageSettings {
  size: PaperSizeId
  /** Custom dimensions in millimetres, used when size is "custom". */
  customWidthMm: number
  customHeightMm: number
  orientation: Orientation
  template: PaperTemplate
  layout: LayoutMode
  /** Margins in millimetres. */
  margins: { top: number; right: number; bottom: number; left: number }
  /** Null follows the theme's paper colour. */
  color: string | null
  /** Handwritten pages: rule or grid pitch in millimetres; null uses the template's. */
  lineSpacingMm: number | null
  /** Handwritten pages: vertical rule at the left margin. */
  marginLine: boolean
}

export const paperSizes: Record<
  Exclude<PaperSizeId, 'custom'>,
  { label: string; w: number; h: number }
> = {
  A3: { label: 'A3', w: 297, h: 420 },
  A4: { label: 'A4', w: 210, h: 297 },
  A5: { label: 'A5', w: 148, h: 210 },
  B5: { label: 'B5', w: 176, h: 250 },
  Letter: { label: 'US Letter', w: 215.9, h: 279.4 },
  Legal: { label: 'US Legal', w: 215.9, h: 355.6 },
}

export const paperTemplates: { id: PaperTemplate; label: string; description: string }[] = [
  { id: 'blank', label: 'Blank', description: 'Plain sheet' },
  { id: 'ruled', label: 'Ruled', description: 'Horizontal writing lines, 7.1 mm apart' },
  { id: 'narrow', label: 'Narrow', description: 'Narrow-ruled lines, 6.4 mm apart' },
  { id: 'wide', label: 'Wide', description: 'Wide-ruled lines, 8.7 mm apart' },
  { id: 'dotted', label: 'Dotted', description: '5 mm dot grid' },
  { id: 'grid', label: 'Grid', description: '5 mm squares' },
]

const templateIds = new Set<string>(paperTemplates.map((t) => t.id))

/**
 * Maps stored template ids to the current set. "lined" was renamed to
 * "ruled"; the removed Cornell layout falls back to ruled paper. Document
 * content is never touched, only the page background changes.
 */
export function normalizeTemplate(
  value: unknown,
  fallback: PaperTemplate = 'blank',
): PaperTemplate {
  if (value === 'lined' || value === 'cornell') return 'ruled'
  return typeof value === 'string' && templateIds.has(value) ? (value as PaperTemplate) : fallback
}

/** Paper colours offered in addition to the theme default. */
export const paperColors: { id: string; label: string; value: string | null }[] = [
  { id: 'theme', label: 'Theme paper', value: null },
  { id: 'white', label: 'White', value: '#ffffff' },
  { id: 'ivory', label: 'Ivory', value: '#fbf6e9' },
  { id: 'rose', label: 'Rose', value: '#f8ecee' },
  { id: 'sage', label: 'Sage', value: '#eef2ea' },
  { id: 'slate', label: 'Slate', value: '#2a2d33' },
]

export const defaultPageSettings: PageSettings = {
  size: 'A4',
  customWidthMm: 180,
  customHeightMm: 240,
  orientation: 'portrait',
  template: 'blank',
  layout: 'continuous',
  margins: { top: 22, right: 22, bottom: 22, left: 22 },
  color: null,
  lineSpacingMm: null,
  marginLine: true,
}

export const MM_TO_PX = 96 / 25.4

export function mmToPx(mm: number): number {
  return Math.round(mm * MM_TO_PX * 100) / 100
}

export function clampMm(value: number, min = 50, max = 600): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

/** Page dimensions in millimetres after orientation. */
export function pageDimensionsMm(settings: PageSettings): { w: number; h: number } {
  const base =
    settings.size === 'custom'
      ? { w: clampMm(settings.customWidthMm), h: clampMm(settings.customHeightMm) }
      : paperSizes[settings.size]
  const [short, long] = base.w <= base.h ? [base.w, base.h] : [base.h, base.w]
  return settings.orientation === 'portrait' ? { w: short, h: long } : { w: long, h: short }
}

export function pageDimensionsPx(settings: PageSettings): { w: number; h: number } {
  const mm = pageDimensionsMm(settings)
  return { w: mmToPx(mm.w), h: mmToPx(mm.h) }
}

/**
 * Number of pages needed for content of a given rendered height, where every
 * page holds `pageHeight` px including its own margins.
 */
export function pageCount(contentHeightPx: number, pageHeightPx: number): number {
  if (!(pageHeightPx > 0) || !(contentHeightPx > 0)) return 1
  return Math.max(1, Math.ceil(contentHeightPx / pageHeightPx - 0.001))
}

/** Indices of pages intersecting the viewport window, with overscan. */
export function visiblePageRange(
  scrollTop: number,
  viewportHeight: number,
  pageHeightPx: number,
  total: number,
  overscan = 1,
): { start: number; end: number } {
  if (!(pageHeightPx > 0) || total < 1) return { start: 0, end: 0 }
  const start = Math.max(0, Math.floor(scrollTop / pageHeightPx) - overscan)
  const end = Math.min(total, Math.ceil((scrollTop + viewportHeight) / pageHeightPx) + overscan)
  return { start, end: Math.max(start, end) }
}

export function describePage(settings: PageSettings): string {
  const { w, h } = pageDimensionsMm(settings)
  const name = settings.size === 'custom' ? 'Custom' : paperSizes[settings.size].label
  return `${name} · ${Math.round(w)} × ${Math.round(h)} mm · ${settings.orientation}`
}

export function normalizePageSettings(value: Partial<PageSettings> | undefined): PageSettings {
  return {
    ...defaultPageSettings,
    ...value,
    template: normalizeTemplate(value?.template, defaultPageSettings.template),
    margins: { ...defaultPageSettings.margins, ...value?.margins },
  }
}

import { MM_TO_PX, normalizeTemplate, type PaperTemplate } from './paper'

/**
 * Notebook paper for handwriting areas. Guidelines are drawn as a vector
 * pattern underneath the ink canvases and are never part of the strokes, so
 * erasing or clearing handwriting cannot remove them. Pure; unit tested.
 */

export interface InkPaper {
  template: PaperTemplate
  /** Line or dot pitch in block pixels; null uses the template's default. */
  spacing: number | null
  /** Line thickness (dot diameter for dotted paper) in block pixels. */
  thickness: number
  /** Hex colour; null follows the theme. */
  color: string | null
  opacity: number
  /** Vertical margin rule near the left edge. */
  margin: boolean
}

export const SPACING_RANGE: [number, number] = [12, 64]
export const THICKNESS_RANGE: [number, number] = [0.5, 3]
export const OPACITY_RANGE: [number, number] = [0.1, 1]
/** Distance of the margin rule from the left edge, in block pixels. */
export const MARGIN_X = 64

const defaultSpacingMm: Record<PaperTemplate, number> = {
  blank: 7.1,
  ruled: 7.1,
  narrow: 6.4,
  wide: 8.7,
  dotted: 5,
  grid: 5,
}

/** Paper for new handwriting areas: ruled, with a margin rule. */
export const defaultInkPaper: InkPaper = {
  template: 'ruled',
  spacing: null,
  thickness: 1,
  color: null,
  opacity: 0.35,
  margin: true,
}

/** Areas saved before paper existed keep the blank look they had. */
export const legacyInkPaper: InkPaper = { ...defaultInkPaper, template: 'blank', margin: false }

export const paperLineColors: { id: string; label: string; value: string | null }[] = [
  { id: 'auto', label: 'Theme', value: null },
  { id: 'blue', label: 'Blue', value: '#4a78b5' },
  { id: 'grey', label: 'Grey', value: '#8a8590' },
  { id: 'green', label: 'Green', value: '#5b8a6a' },
  { id: 'rose', label: 'Rose', value: '#b76e72' },
]

function clamp(value: unknown, [min, max]: [number, number], fallback: number): number {
  const n = typeof value === 'number' ? value : Number.NaN
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

function isHex(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

/** Reads a stored paper attribute; missing or partial values get safe defaults. */
export function normalizeInkPaper(value: unknown): InkPaper {
  if (!value || typeof value !== 'object') return { ...legacyInkPaper }
  const raw = value as Partial<Record<keyof InkPaper, unknown>>
  return {
    template: normalizeTemplate(raw.template, defaultInkPaper.template),
    spacing: raw.spacing == null ? null : clamp(raw.spacing, SPACING_RANGE, 27),
    thickness: clamp(raw.thickness, THICKNESS_RANGE, defaultInkPaper.thickness),
    color: isHex(raw.color) ? raw.color.toLowerCase() : null,
    opacity: clamp(raw.opacity, OPACITY_RANGE, defaultInkPaper.opacity),
    margin: typeof raw.margin === 'boolean' ? raw.margin : defaultInkPaper.margin,
  }
}

export function defaultSpacing(template: PaperTemplate): number {
  return Math.round(defaultSpacingMm[template] * MM_TO_PX * 10) / 10
}

export function effectiveSpacing(paper: InkPaper): number {
  return paper.spacing ?? defaultSpacing(paper.template)
}

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

function mix(hex: string, toward: string, amount: number): string {
  const out = [1, 3, 5].map((i) => {
    const a = parseInt(hex.slice(i, i + 2), 16)
    const b = parseInt(toward.slice(i, i + 2), 16)
    return Math.round(a + (b - a) * amount)
      .toString(16)
      .padStart(2, '0')
  })
  return `#${out.join('')}`
}

export interface GuideColors {
  line: string
  margin: string
  opacity: number
}

/**
 * Line colours for the current theme. Theme colours swap per mode; a custom
 * colour too dark to read on dark paper is lifted toward the paper's text
 * colour so the guidelines keep their contrast.
 */
export function guideColors(paper: InkPaper, dark: boolean): GuideColors {
  let line = paper.color ?? (dark ? '#c58aa6' : '#78405c')
  if (dark && paper.color && luminance(paper.color) < 0.12) line = mix(paper.color, '#eee5e8', 0.6)
  return {
    line,
    margin: dark ? '#df9b96' : '#b76e72',
    opacity: Math.min(1, dark ? paper.opacity * 1.3 : paper.opacity),
  }
}

export interface GuideTile {
  /** Tile size in block pixels (before zoom). */
  size: number
  /** Rectangles or a dot inside one tile, in block pixels. */
  rects: { x: number; y: number; w: number; h: number }[]
  dot: { cx: number; cy: number; r: number } | null
}

/** One repeating tile of the template, or null for blank paper. */
export function guideTile(paper: InkPaper): GuideTile | null {
  if (paper.template === 'blank') return null
  const s = effectiveSpacing(paper)
  const t = Math.min(paper.thickness, s / 2)
  switch (paper.template) {
    case 'dotted':
      return { size: s, rects: [], dot: { cx: s / 2, cy: s / 2, r: Math.max(0.6, t) } }
    case 'grid':
      return {
        size: s,
        rects: [
          { x: 0, y: s - t, w: s, h: t },
          { x: s - t, y: 0, w: t, h: s },
        ],
        dot: null,
      }
    default:
      return { size: s, rects: [{ x: 0, y: s - t, w: s, h: t }], dot: null }
  }
}

function round(n: number): number {
  return Math.round(n * 100) / 100
}

/** Pattern contents as SVG markup in block pixels; shared by screen and export. */
export function tileMarkup(tile: GuideTile, color: string): string {
  const rects = tile.rects
    .map(
      (r) =>
        `<rect x="${round(r.x)}" y="${round(r.y)}" width="${round(r.w)}" height="${round(r.h)}" fill="${color}"/>`,
    )
    .join('')
  const dot = tile.dot
    ? `<circle cx="${round(tile.dot.cx)}" cy="${round(tile.dot.cy)}" r="${round(tile.dot.r)}" fill="${color}"/>`
    : ''
  return rects + dot
}

/**
 * Standalone guideline layer for an export of a `width` x `height` area,
 * always in light colours. Returns an empty string for blank paper.
 */
export function guidelinesSvg(
  paper: InkPaper,
  width: number,
  height: number,
  id: string,
  options: {
    area?: { left: number; top: number; width: number; height: number }
    marginX?: number
  } = {},
): string {
  const tile = guideTile(paper)
  const colors = guideColors(paper, false)
  const area = options.area ?? { left: 0, top: 0, width, height }
  const parts: string[] = []
  if (tile) {
    const origin =
      area.left || area.top
        ? ` patternTransform="translate(${round(area.left)} ${round(area.top)})"`
        : ''
    parts.push(
      `<defs><pattern id="${id}" width="${round(tile.size)}" height="${round(tile.size)}" patternUnits="userSpaceOnUse"${origin}>${tileMarkup(tile, colors.line)}</pattern></defs>`,
      `<rect x="${round(area.left)}" y="${round(area.top)}" width="${round(area.width)}" height="${round(area.height)}" fill="url(#${id})" opacity="${round(colors.opacity)}"/>`,
    )
  }
  if (paper.margin) {
    parts.push(
      `<rect x="${round(options.marginX ?? MARGIN_X)}" y="0" width="${round(Math.max(1, paper.thickness))}" height="${height}" fill="${colors.margin}" opacity="${round(Math.min(1, colors.opacity + 0.25))}"/>`,
    )
  }
  return parts.join('')
}

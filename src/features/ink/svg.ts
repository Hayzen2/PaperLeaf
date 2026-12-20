import { guidelinesSvg, normalizeInkPaper, type InkPaper } from '../paper/guidelines'
import { decodeStroke, widthAt } from './geometry'
import { resolveInkColor } from './renderer'
import type { EncodedStroke, InkConversion, InkStroke } from './types'

/** Vector export of a handwriting area for print, PDF and EPUB. Pure. */

function escapeAttr(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
}

/** Width used when the original block width is not stored. */
export const EXPORT_MIN_WIDTH = 640

function r(n: number): number {
  return Math.round(n * 10) / 10
}

function pathData(stroke: InkStroke): string {
  const pts = stroke.points
  const first = pts[0]!
  let d = `M${r(first.x)} ${r(first.y)}`
  if (stroke.tool === 'shape' || pts.length < 3) {
    for (let i = 1; i < pts.length; i++) d += `L${r(pts[i]!.x)} ${r(pts[i]!.y)}`
    return d
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i]!
    const b = pts[i + 1]!
    d += `Q${r(a.x)} ${r(a.y)} ${r((a.x + b.x) / 2)} ${r((a.y + b.y) / 2)}`
  }
  const last = pts[pts.length - 1]!
  return `${d}L${r(last.x)} ${r(last.y)}`
}

function strokeMarkup(stroke: InkStroke): string {
  const pts = stroke.points
  if (!pts.length) return ''
  const color = escapeAttr(resolveInkColor(stroke.color, false))
  const tool = stroke.tool ?? 'pen'
  const alpha = tool === 'highlighter' ? 0.32 : tool === 'pencil' ? 0.82 : 1
  const opacity = alpha < 1 ? ` opacity="${alpha}"` : ''
  const avgPressure = pts.reduce((sum, p) => sum + p.pressure, 0) / pts.length
  const width = widthAt(stroke.width, avgPressure, Boolean(stroke.pressure) && tool !== 'shape')
  if (pts.length === 1) {
    return `<circle cx="${r(pts[0]!.x)}" cy="${r(pts[0]!.y)}" r="${r(width / 2)}" fill="${color}"${opacity}/>`
  }
  const cap = tool === 'highlighter' ? 'square' : 'round'
  return `<path d="${pathData(stroke)}" fill="none" stroke="${color}" stroke-width="${r(width)}" stroke-linecap="${cap}" stroke-linejoin="round"${opacity}/>`
}

export interface InkSvgOptions {
  guidelines: boolean
}

/**
 * Inline SVG for one handwriting area. With `guidelines` off only the
 * strokes are exported; the paper pattern lives in its own layer either way.
 */
export function inkBlockSvg(attrs: Record<string, unknown>, options: InkSvgOptions): string {
  const strokes = ((attrs.strokes as EncodedStroke[] | undefined) ?? []).map(decodeStroke)
  const paper = normalizeInkPaper(attrs.paper)
  let maxX = 0
  for (const stroke of strokes) for (const p of stroke.points) maxX = Math.max(maxX, p.x)
  const width = Math.ceil(Math.max(EXPORT_MIN_WIDTH, maxX + 8))
  const height = Math.max(40, Math.round(Number(attrs.height) || 360))
  const id = `pl-paper-${String(attrs.id ?? 'ink').replace(/[^\w-]/g, '')}`
  const guides = options.guidelines ? guidelinesSvg(paper, width, height, id) : ''
  const label = `Handwriting, ${strokes.length} ${strokes.length === 1 ? 'stroke' : 'strokes'}`
  return `<svg xmlns="http://www.w3.org/2000/svg" class="ink-figure" viewBox="0 0 ${width} ${height}" width="100%" preserveAspectRatio="xMinYMin meet" role="img" aria-label="${label}">${guides}<g>${strokes.map(strokeMarkup).join('')}</g></svg>`
}

export interface InkPageSvgInput {
  id: string
  strokes: EncodedStroke[]
  conversions: InkConversion[]
  width: number
  height: number
  paper: InkPaper
  guideArea: { left: number; top: number; width: number; height: number }
  marginX: number
}

/** Plain text for SVG; also strips characters XML does not allow. */
function escapeText(text: string): string {
  return (
    escapeAttr(text)
      .replace(/>/g, '&gt;')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  )
}

/**
 * A full handwritten page as SVG at its paper size: optional guidelines,
 * the strokes, and any Smart Pen text placed where it was written.
 */
export function inkPageSvg(page: InkPageSvgInput, options: InkSvgOptions): string {
  const strokes = page.strokes.map(decodeStroke)
  const id = `pl-page-${page.id.replace(/[^\w-]/g, '')}`
  const guides = options.guidelines
    ? guidelinesSvg(page.paper, page.width, page.height, id, {
        area: page.guideArea,
        marginX: page.marginX,
      })
    : ''
  const texts = page.conversions
    .filter((c) => c.box)
    .map((c) => {
      const size = Math.min(56, Math.max(12, c.box!.h * 0.62))
      const font = c.font ? ` font-family="${escapeAttr(c.font)}"` : ''
      return `<text x="${r(c.box!.x)}" y="${r(c.box!.y + size)}" font-size="${r(size)}"${font} fill="#352c33">${escapeText(c.text)}</text>`
    })
    .join('')
  const w = Math.round(page.width)
  const h = Math.round(page.height)
  const label = `Handwritten page, ${strokes.length} ${strokes.length === 1 ? 'stroke' : 'strokes'}`
  return `<svg xmlns="http://www.w3.org/2000/svg" class="ink-page-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">${guides}<g>${strokes.map(strokeMarkup).join('')}</g>${texts}</svg>`
}

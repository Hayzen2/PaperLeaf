import { describe, expect, it } from 'vitest'
import {
  defaultInkPaper,
  defaultSpacing,
  effectiveSpacing,
  guideColors,
  guidelinesSvg,
  guideTile,
  normalizeInkPaper,
} from '../../src/features/paper/guidelines'
import { inkBlockSvg } from '../../src/features/ink/svg'
import { encodeStroke } from '../../src/features/ink/geometry'

describe('ink paper settings', () => {
  it('starts new handwriting areas on ruled paper with a margin', () => {
    expect(defaultInkPaper.template).toBe('ruled')
    expect(defaultInkPaper.margin).toBe(true)
  })

  it('keeps areas saved before paper existed blank', () => {
    expect(normalizeInkPaper(null).template).toBe('blank')
    expect(normalizeInkPaper(undefined).margin).toBe(false)
  })

  it('fills partial values and clamps out-of-range ones', () => {
    const paper = normalizeInkPaper({ template: 'grid', spacing: 500, opacity: -1, color: 'red' })
    expect(paper.template).toBe('grid')
    expect(paper.spacing).toBe(64)
    expect(paper.opacity).toBe(0.1)
    expect(paper.color).toBeNull()
    expect(paper.thickness).toBe(defaultInkPaper.thickness)
  })

  it('maps legacy template names', () => {
    expect(normalizeInkPaper({ template: 'lined' }).template).toBe('ruled')
    expect(normalizeInkPaper({ template: 'cornell' }).template).toBe('ruled')
    expect(normalizeInkPaper({ template: 'unknown' }).template).toBe('ruled')
  })

  it('orders ruled pitches narrow < ruled < wide', () => {
    expect(defaultSpacing('narrow')).toBeLessThan(defaultSpacing('ruled'))
    expect(defaultSpacing('ruled')).toBeLessThan(defaultSpacing('wide'))
    expect(effectiveSpacing({ ...defaultInkPaper, spacing: 40 })).toBe(40)
  })
})

describe('guideline geometry', () => {
  it('has no tile for blank paper', () => {
    expect(guideTile({ ...defaultInkPaper, template: 'blank' })).toBeNull()
  })

  it('draws one rule per tile on ruled paper, two on grid, a dot on dotted', () => {
    const ruled = guideTile({ ...defaultInkPaper, spacing: 30, thickness: 1 })!
    expect(ruled.size).toBe(30)
    expect(ruled.rects).toEqual([{ x: 0, y: 29, w: 30, h: 1 }])
    expect(guideTile({ ...defaultInkPaper, template: 'grid' })!.rects).toHaveLength(2)
    expect(guideTile({ ...defaultInkPaper, template: 'dotted' })!.dot).not.toBeNull()
  })

  it('swaps theme colours and lifts dark custom colours in dark mode', () => {
    expect(guideColors(defaultInkPaper, false).line).toBe('#78405c')
    expect(guideColors(defaultInkPaper, true).line).toBe('#c58aa6')
    const dark = guideColors({ ...defaultInkPaper, color: '#111111' }, true).line
    expect(dark).not.toBe('#111111')
    expect(guideColors({ ...defaultInkPaper, color: '#111111' }, false).line).toBe('#111111')
  })

  it('exports nothing for blank paper without a margin', () => {
    expect(
      guidelinesSvg({ ...defaultInkPaper, template: 'blank', margin: false }, 640, 360, 'p'),
    ).toBe('')
    expect(guidelinesSvg(defaultInkPaper, 640, 360, 'p')).toContain('<pattern id="p"')
  })
})

describe('handwriting SVG export', () => {
  const stroke = encodeStroke({
    id: 's1',
    color: 'ink',
    width: 2,
    points: [
      { x: 10, y: 10, pressure: 0.5, timestamp: 0 },
      { x: 40, y: 20, pressure: 0.5, timestamp: 8 },
      { x: 80, y: 15, pressure: 0.5, timestamp: 16 },
    ],
  })
  const attrs = { id: 'ink-1', height: 200, strokes: [stroke], paper: defaultInkPaper }

  it('draws strokes with the guidelines in their own layer', () => {
    const svg = inkBlockSvg(attrs, { guidelines: true })
    expect(svg).toContain('<pattern')
    expect(svg).toContain('<path')
    expect(svg).toContain('viewBox="0 0 640 200"')
  })

  it('omits guidelines when asked but keeps every stroke', () => {
    const svg = inkBlockSvg(attrs, { guidelines: false })
    expect(svg).not.toContain('<pattern')
    expect(svg.match(/<path/g)).toHaveLength(1)
  })
})

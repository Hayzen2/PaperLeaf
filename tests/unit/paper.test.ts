import { describe, expect, it } from 'vitest'
import {
  defaultPageSettings,
  normalizePageSettings,
  normalizeTemplate,
  paperTemplates,
  pageCount,
  pageDimensionsMm,
  visiblePageRange,
} from '../../src/features/paper/paper'

describe('paper sizes', () => {
  it('swaps dimensions in landscape', () => {
    const portrait = pageDimensionsMm({
      ...defaultPageSettings,
      size: 'A4',
      orientation: 'portrait',
    })
    const landscape = pageDimensionsMm({
      ...defaultPageSettings,
      size: 'A4',
      orientation: 'landscape',
    })
    expect(portrait).toEqual({ w: 210, h: 297 })
    expect(landscape).toEqual({ w: 297, h: 210 })
  })

  it('fills missing margins from defaults', () => {
    const page = normalizePageSettings({ margins: { top: 10 } as never })
    expect(page.margins.top).toBe(10)
    expect(page.margins.left).toBe(defaultPageSettings.margins.left)
  })
})

describe('pagination helpers', () => {
  it('counts at least one page', () => {
    expect(pageCount(0, 1000)).toBe(1)
    expect(pageCount(1000, 1000)).toBe(1)
    // Sub-pixel overshoot from rounding must not create a phantom page.
    expect(pageCount(1000.5, 1000)).toBe(1)
    expect(pageCount(1100, 1000)).toBe(2)
  })

  it('returns a virtualised window with overscan', () => {
    expect(visiblePageRange(2500, 800, 1000, 50)).toEqual({ start: 1, end: 5 })
    expect(visiblePageRange(0, 800, 1000, 1)).toEqual({ start: 0, end: 1 })
  })
})

describe('paper templates', () => {
  it('offers the six notebook templates and no Cornell layout', () => {
    expect(paperTemplates.map((t) => t.id)).toEqual([
      'blank',
      'ruled',
      'narrow',
      'wide',
      'dotted',
      'grid',
    ])
  })

  it('reads removed or renamed templates as ruled without touching other settings', () => {
    const page = normalizePageSettings({
      template: 'cornell' as never,
      size: 'A5',
      margins: { top: 12 } as never,
    })
    expect(page.template).toBe('ruled')
    expect(page.size).toBe('A5')
    expect(page.margins.top).toBe(12)
    expect(normalizeTemplate('lined')).toBe('ruled')
    expect(normalizeTemplate('nonsense')).toBe('blank')
  })
})

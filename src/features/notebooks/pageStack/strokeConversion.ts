import { decodeStroke, strokeBounds, unionBounds } from '@/features/ink/drawing/geometry'
import type { InkConversion } from '@/features/ink/types'
import { createId } from '@/lib/id'
import type { InkPageData } from './inkPageContent'

/** Replaces strokes with text. Returns null when any of the strokes is no longer on the page. */
export function convertStrokes(
  page: InkPageData,
  strokeIds: string[],
  text: string,
  font: string,
): { page: InkPageData; conversionId: string } | null {
  const ids = new Set(strokeIds)
  const removed = page.strokes.filter((stroke) => ids.has(stroke.i))
  if (removed.length !== ids.size || !removed.length) return null
  const bounds = unionBounds(removed.map((stroke) => strokeBounds(decodeStroke(stroke))))!
  const conversion: InkConversion = {
    id: createId('conv'),
    text,
    strokes: removed,
    at: Date.now(),
    box: {
      x: bounds.minX,
      y: bounds.minY,
      w: bounds.maxX - bounds.minX,
      h: bounds.maxY - bounds.minY,
    },
    font,
  }
  return {
    page: {
      strokes: page.strokes.filter((stroke) => !ids.has(stroke.i)),
      conversions: [...page.conversions, conversion],
    },
    conversionId: conversion.id,
  }
}

/** Puts the original strokes back, or returns null when the page has no such conversion. */
export function restoreStrokes(page: InkPageData, conversionId: string): InkPageData | null {
  const conversion = page.conversions.find((entry) => entry.id === conversionId)
  if (!conversion) return null
  return {
    strokes: [...page.strokes, ...conversion.strokes],
    conversions: page.conversions.filter((entry) => entry.id !== conversionId),
  }
}

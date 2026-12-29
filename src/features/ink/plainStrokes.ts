import { toRaw } from 'vue'
import type { EncodedStroke } from './types'

/**
 * Stroke data without Vue proxies. The text editor passes its data through one, and IndexedDB
 * cannot store proxies. Unwrapping the list alone would leave wrapped strokes inside it.
 */
export function plainStrokes(strokes: readonly EncodedStroke[]): readonly EncodedStroke[] {
  const list = toRaw(strokes)
  return list.every((stroke) => toRaw(stroke) === stroke) ? list : list.map((s) => toRaw(s))
}

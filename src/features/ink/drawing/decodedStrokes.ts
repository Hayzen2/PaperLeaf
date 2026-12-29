import type { EncodedStroke, InkStroke } from '../types'
import { decodeStroke } from './geometry'

export function isSameStroke(a: EncodedStroke, b: EncodedStroke): boolean {
  return (
    a.c === b.c &&
    a.w === b.w &&
    a.t === b.t &&
    a.s === b.s &&
    a.pr === b.pr &&
    a.t0 === b.t0 &&
    a.p.length === b.p.length &&
    a.p.every((value, n) => value === b.p[n])
  )
}

/** Finds decoded strokes that something still uses, such as a stored picture. Keeps none alive. */
const known = new WeakMap<EncodedStroke, WeakRef<InkStroke>>()

/**
 * Decodes a list of strokes. Unchanged strokes keep their decoded objects from `previous`, which
 * tells the painter that they need no drawing. A page that was read again, for example after a
 * change in another tab, consists of copies, so those are compared by content. Undo brings back
 * strokes that are not in `previous`.
 */
export function decodeStrokes(
  strokes: readonly EncodedStroke[],
  previous: ReadonlyMap<EncodedStroke, InkStroke>,
): Map<EncodedStroke, InkStroke> {
  let byId: Map<string, EncodedStroke> | null = null
  const next = new Map<EncodedStroke, InkStroke>()
  for (const stroke of strokes) {
    let decoded = previous.get(stroke)
    if (!decoded) {
      byId ??= new Map([...previous.keys()].map((old) => [old.i, old]))
      const old = byId.get(stroke.i)
      if (old && isSameStroke(old, stroke)) decoded = previous.get(old)
    }
    decoded ??= known.get(stroke)?.deref() ?? decodeStroke(stroke)
    known.set(stroke, new WeakRef(decoded))
    next.set(stroke, decoded)
  }
  return next
}

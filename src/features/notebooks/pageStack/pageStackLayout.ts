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

/**
 * The slots from `start` up to (not including) `end` that are within `overscan` pixels of
 * the viewport.
 */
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

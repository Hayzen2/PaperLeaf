import { computed, ref, type Ref } from 'vue'
import { useResizeObserver } from '@vueuse/core'

/** Rows rendered beyond each edge of the viewport, so fast scrolling shows no gaps. */
const OVERSCAN = 8

export interface RowWindow {
  /** First rendered row. */
  first: number
  /** One past the last rendered row. */
  last: number
}

/**
 * The rows of a scrolling list that are near the viewport. Large folders
 * render only these, so selecting, scrolling and refreshing cost the same
 * for 100 items as for 10,000.
 *
 * `pitch` is the distance from one row to the next. Content above the first
 * row (headers, padding) is smaller than the overscan and needs no offset.
 */
export function useRowWindow(
  scroller: Ref<HTMLElement | undefined>,
  rowCount: () => number,
  pitch: () => number,
) {
  const scrollTop = ref(0)
  const height = ref(800)

  useResizeObserver(scroller, () => {
    if (scroller.value) height.value = scroller.value.clientHeight
  })

  function onScroll() {
    if (scroller.value) scrollTop.value = scroller.value.scrollTop
  }

  const range = computed<RowWindow>(() => {
    const step = Math.max(1, pitch())
    const count = rowCount()
    const first = Math.max(0, Math.floor(scrollTop.value / step) - OVERSCAN)
    const last = Math.min(count, Math.ceil((scrollTop.value + height.value) / step) + OVERSCAN)
    return { first, last: Math.max(first, last) }
  })

  return { range, onScroll }
}

import { useResizeObserver } from '@vueuse/core'
import { computed, type ComputedRef, ref, type Ref, watch } from 'vue'
import { useLibraryStore } from '../state/libraryStore'
import type { LibraryItem } from '../types'
import { useRowWindow } from './useRowWindow'

/** Smaller folders render every row. */
const WINDOW_MIN = 150

/**
 * Chooses which items of a large folder to render. Empty space above and below them keeps
 * the full scroll height, in the list and in the grid.
 */
export function useBrowserRows(
  bodyEl: Ref<HTMLElement | undefined>,
  items: ComputedRef<LibraryItem[]>,
) {
  const library = useLibraryStore()
  const windowed = computed(() => items.value.length > WINDOW_MIN)
  /** Items per row: 1 in the list, the number of grid columns in the grid. */
  const columns = ref(1)
  /** Distance between the tops of two rows, measured from the rendered rows. */
  const pitch = ref(37)
  const rowCount = () => Math.ceil(items.value.length / columns.value)
  const { range, onScroll } = useRowWindow(bodyEl, rowCount, () => pitch.value)
  const shownItems = computed(() => {
    if (!windowed.value) return items.value
    const { first, last } = range.value
    return items.value.slice(first * columns.value, last * columns.value)
  })
  const pads = computed(() => {
    if (!windowed.value) return { top: 0, bottom: 0 }
    const { first, last } = range.value
    return { top: first * pitch.value, bottom: (rowCount() - last) * pitch.value }
  })
  /** Space between grid rows, read from the stylesheet (it follows the text size). */
  const gridGap = ref(20)

  /** Reads the real row size and column count after rendering, so spacers match exactly. */
  function measure() {
    const body = bodyEl.value
    if (!windowed.value || !body) return
    if (library.view === 'grid') {
      const grid = body.querySelector<HTMLElement>('.browser-grid')
      const cells = body.querySelectorAll<HTMLElement>('.tile-cell')
      if (!grid || !cells.length) return
      const style = getComputedStyle(grid)
      const count = style.gridTemplateColumns.split(' ').length
      if (count !== columns.value) columns.value = count
      gridGap.value = parseFloat(style.rowGap) || 0
      const step = cells[0]!.offsetHeight + gridGap.value
      if (Math.abs(step - pitch.value) > 0.5) pitch.value = step
    } else {
      if (columns.value !== 1) columns.value = 1
      const row = body.querySelector<HTMLElement>('.browser-table tbody tr[data-row]')
      const step = row?.getBoundingClientRect().height
      if (step && Math.abs(step - pitch.value) > 0.5) pitch.value = step
    }
  }
  watch([shownItems, () => library.view], measure, { flush: 'post' })
  useResizeObserver(bodyEl, measure)

  return { shownItems, pads, gridGap, onScroll }
}

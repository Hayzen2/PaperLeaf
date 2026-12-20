import { onBeforeUnmount, onMounted, reactive, ref, watch, type Ref } from 'vue'

/**
 * Horizontal toolbar overflow. Reports whether tools are hidden past either
 * edge, scrolls by most of a screen for the edge buttons, and turns a mouse
 * wheel's vertical movement into horizontal scrolling so the hidden tools are
 * reachable without a touchpad or a visible scrollbar.
 */
export function useOverflowStrip(enabled: Ref<boolean> = ref(true)) {
  const strip = ref<HTMLElement>()
  const overflow = reactive({ start: false, end: false })

  function measure() {
    const el = strip.value
    if (!el || !enabled.value) {
      overflow.start = false
      overflow.end = false
      return
    }
    overflow.start = el.scrollLeft > 2
    overflow.end = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
  }

  function scrollBy(direction: 1 | -1) {
    const el = strip.value
    if (!el) return
    el.scrollBy({ left: direction * Math.max(80, el.clientWidth * 0.7), behavior: 'smooth' })
  }

  function onWheel(event: WheelEvent) {
    const el = strip.value
    if (!el || !enabled.value || event.ctrlKey) return
    if (el.scrollWidth <= el.clientWidth + 2) return
    if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
    const max = el.scrollWidth - el.clientWidth
    const next = Math.min(max, Math.max(0, el.scrollLeft + delta))
    if (next === el.scrollLeft) return
    event.preventDefault()
    el.scrollLeft = next
  }

  let observer: ResizeObserver | null = null
  let children: MutationObserver | null = null
  function observeChildren() {
    if (!observer || !strip.value) return
    observer.disconnect()
    observer.observe(strip.value)
    for (const child of strip.value.children) observer.observe(child)
    measure()
  }
  onMounted(() => {
    observer = new ResizeObserver(measure)
    children = new MutationObserver(observeChildren)
    if (strip.value) children.observe(strip.value, { childList: true })
    observeChildren()
  })
  watch(enabled, () => requestAnimationFrame(measure))
  onBeforeUnmount(() => {
    observer?.disconnect()
    children?.disconnect()
  })

  return { strip, overflow, measure, scrollBy, onWheel }
}

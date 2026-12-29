import { onBeforeUnmount, onMounted, ref } from 'vue'

/** The screen's pixel ratio. It changes with browser zoom and when a window moves to another screen. */
export function usePixelRatio() {
  const ratio = ref(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1)
  let query: MediaQueryList | null = null

  // A query matches one ratio only, so every change needs a new one.
  function follow() {
    query?.removeEventListener('change', follow)
    ratio.value = window.devicePixelRatio || 1
    query = window.matchMedia(`(resolution: ${ratio.value}dppx)`)
    query.addEventListener('change', follow)
  }
  onMounted(follow)
  onBeforeUnmount(() => query?.removeEventListener('change', follow))
  return ratio
}

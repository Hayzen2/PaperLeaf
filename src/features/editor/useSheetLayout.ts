import { useMediaQuery } from '@vueuse/core'
import { computed, ref, type Ref } from 'vue'
import type { DocumentRecord } from '@/features/documents/types'
import {
  mmToPx,
  normalizePageSettings,
  pageCount,
  pageDimensionsMm,
  pageDimensionsPx,
  visiblePageRange,
} from '@/features/paper/paper'
import { useSettingsStore } from '@/features/settings/settingsStore'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import { fontById } from './fonts'

function isDarkPaper(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16)
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255
  return lum < 0.4
}

/** Paper size, margins and page breaks of a typed document. */
export function useSheetLayout(
  pageSettings: () => DocumentRecord['page'],
  contentEl: Ref<HTMLElement | undefined>,
) {
  const settings = useSettingsStore()
  const workspace = useWorkspaceStore()
  const narrow = useMediaQuery('(max-width: 639px)')

  const page = computed(() =>
    normalizePageSettings({ ...settings.settings.defaultPage, ...pageSettings() }),
  )
  const dims = computed(() => pageDimensionsPx(page.value))
  const paginated = computed(() => page.value.layout === 'paginated' && !narrow.value)
  const sheetHeight = ref(0)
  const pages = computed(() => (paginated.value ? pageCount(sheetHeight.value, dims.value.h) : 1))
  const scrollTop = ref(0)
  const viewportHeight = ref(800)
  const range = computed(() =>
    paginated.value
      ? visiblePageRange(
          Math.max(0, scrollTop.value / workspace.zoom - 24),
          viewportHeight.value / workspace.zoom,
          dims.value.h,
          pages.value,
        )
      : { start: 0, end: 0 },
  )
  const boundaries = computed(() => {
    const out: number[] = []
    for (
      let i = Math.max(1, range.value.start);
      i < Math.min(pages.value, range.value.end + 1);
      i++
    )
      out.push(i)
    return out
  })

  const sheetStyle = computed(() => {
    const m = page.value.margins
    const pageWidthMm = pageDimensionsMm(page.value).w
    // On a screen narrower than the page, margins shrink with it so the text stays wide
    // enough to read.
    const margin = (mm: number) =>
      `clamp(16px, ${((mm / pageWidthMm) * 100).toFixed(3)}%, ${mmToPx(mm).toFixed(1)}px)`
    const font = fontById(settings.settings.defaultFont)
    return {
      '--sheet-w': `${dims.value.w}px`,
      '--sheet-min-h': paginated.value
        ? `${pages.value * dims.value.h}px`
        : narrow.value
          ? 'auto'
          : `${dims.value.h}px`,
      '--m-top': narrow.value ? '28px' : margin(m.top),
      '--m-right': narrow.value ? '20px' : margin(m.right),
      '--m-bottom': narrow.value ? '40px' : margin(m.bottom),
      '--m-left': narrow.value ? '20px' : margin(m.left),
      '--sheet-color': page.value.color ?? undefined,
      '--doc-font': font.stack,
      '--doc-size': `${settings.settings.defaultFontSize}px`,
      '--doc-lh': String(settings.settings.defaultLineHeight),
      color: page.value.color && isDarkPaper(page.value.color) ? '#eee5e8' : undefined,
    } as Record<string, string | undefined>
  })

  function measure() {
    // The height of the title, text and margins decides the number of pages.
    const el = contentEl.value
    if (!el) return
    const m = page.value.margins
    sheetHeight.value = el.offsetHeight + mmToPx(m.top) + mmToPx(m.bottom)
  }

  return {
    page,
    dims,
    paginated,
    pages,
    scrollTop,
    viewportHeight,
    boundaries,
    sheetStyle,
    measure,
  }
}

import type { LibraryItem } from '@/features/library/types'
import { defaultInkPaper, type InkPaper } from '@/features/paper/guidelines'
import {
  MM_TO_PX,
  normalizePageSettings,
  pageDimensionsPx,
  type PageSettings,
} from '@/features/paper/paper'

/** Paper for new handwritten pages: ruled, with a margin line. */
export const defaultHandwrittenPage: Partial<PageSettings> = {
  template: 'ruled',
  layout: 'paginated',
  marginLine: true,
  margins: { top: 20, right: 12, bottom: 12, left: 24 },
}

/** Paper defaults stored at one level: a notebook, a document or a page. */
export type PaperLayer = Partial<PageSettings> | null | undefined

/** Combines the app defaults with each layer in order. A later layer wins. */
export function resolvePageSettings(
  appDefaults: Partial<PageSettings>,
  layers: readonly PaperLayer[],
): PageSettings {
  const merged: Partial<PageSettings> = { ...appDefaults, ...defaultHandwrittenPage }
  let margins = {
    ...normalizePageSettings(appDefaults).margins,
    ...defaultHandwrittenPage.margins,
  }
  for (const layer of layers) {
    if (!layer) continue
    Object.assign(merged, layer)
    margins = { ...margins, ...layer.margins }
  }
  return normalizePageSettings({ ...merged, margins })
}

/** The paper layers above a page: its notebook's, then its document's defaults. */
export function paperLayers(
  notebook: LibraryItem | null | undefined,
  document: LibraryItem | null | undefined,
  page?: LibraryItem | null,
): PaperLayer[] {
  return [notebook?.pageDefaults, document?.pageDefaults, page?.page]
}

export function hasOverrides(page: LibraryItem | null | undefined): boolean {
  return Boolean(page?.page && Object.keys(page.page).length)
}

export const LINE_SPACING_MM: [number, number] = [4, 16]

/** Notebook guideline style for a page, in page pixels. */
export function pagePaper(settings: PageSettings): InkPaper {
  return {
    ...defaultInkPaper,
    template: settings.template,
    spacing:
      settings.lineSpacingMm == null
        ? null
        : Math.round(
            Math.min(LINE_SPACING_MM[1], Math.max(LINE_SPACING_MM[0], settings.lineSpacingMm)) *
              MM_TO_PX *
              10,
          ) / 10,
    margin: settings.marginLine && settings.template !== 'blank',
  }
}

/** Writable area and margin rule of a page in page pixels. */
export function pageGuideArea(settings: PageSettings): {
  width: number
  height: number
  top: number
  bottom: number
  left: number
  right: number
} {
  const { w, h } = pageDimensionsPx(settings)
  const m = settings.margins
  return {
    width: w,
    height: h,
    top: m.top * MM_TO_PX,
    bottom: m.bottom * MM_TO_PX,
    left: m.left * MM_TO_PX,
    right: m.right * MM_TO_PX,
  }
}

import type { JSONContent } from '@tiptap/core'
import { createId } from '@/lib/id'
import type { EncodedStroke, InkConversion } from '@/features/ink/types'

/**
 * A handwritten page is a document with one ink node, so saving, versions, backup and
 * recovery work as for any other document.
 */
export function inkPageContent(
  strokes: EncodedStroke[] = [],
  conversions: InkConversion[] = [],
  size?: { width: number; height: number },
): JSONContent {
  return {
    type: 'doc',
    content: [
      {
        type: 'inkBlock',
        attrs: {
          id: createId('ink'),
          height: Math.round(size?.height ?? 1123),
          strokes,
          conversions,
          paper: null,
        },
      },
    ],
  }
}

export interface InkPageData {
  strokes: EncodedStroke[]
  conversions: InkConversion[]
}

/** Reads strokes from a page document; any non-ink content is ignored. */
export function readInkPage(content: JSONContent | undefined): InkPageData {
  const node = content?.content?.find((child) => child.type === 'inkBlock')
  return {
    strokes: (node?.attrs?.strokes as EncodedStroke[] | undefined) ?? [],
    conversions: (node?.attrs?.conversions as InkConversion[] | undefined) ?? [],
  }
}

/** Writes strokes back into a page document, keeping the node's other attributes. */
export function writeInkPage(
  content: JSONContent | undefined,
  data: Partial<InkPageData>,
): JSONContent {
  const base = content?.content?.some((child) => child.type === 'inkBlock')
    ? content
    : inkPageContent()
  return {
    ...base,
    content: base.content!.map((child) =>
      child.type === 'inkBlock' ? { ...child, attrs: { ...child.attrs, ...data } } : child,
    ),
  }
}

/** Default page titles ("Page 3", "Page 3 (copy)") that follow the page's position. */
export function isDefaultPageTitle(title: string): boolean {
  return /^Page \d+(?: \(copy(?: \d+)?\))?$/.test(title)
}

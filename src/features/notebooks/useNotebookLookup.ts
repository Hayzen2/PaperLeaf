import { useLibraryStore } from '@/features/library/state/libraryStore'
import { type LibraryItem, writingOf } from '@/features/library/types'

/**
 * Finds the notebook, document and pages an item belongs to. The document itself decides
 * which editor it uses, not the notebook it is in.
 */
export function useNotebookLookup() {
  const library = useLibraryStore()

  /** The notebook an item belongs to (or the item itself). */
  function notebookOf(id: string | null | undefined): LibraryItem | null {
    if (!id) return null
    const item = library.get(id)
    if (item?.kind === 'notebook') return item
    return (
      library
        .path(id)
        .reverse()
        .find((a) => a.kind === 'notebook') ?? null
    )
  }

  function isInkPage(item: LibraryItem | null | undefined): boolean {
    return item?.kind === 'page' && item.surface === 'ink'
  }

  /** A note or chapter written as a stack of full handwritten pages. */
  function isHandwrittenDocument(item: LibraryItem | null | undefined): boolean {
    return (item?.kind === 'note' || item?.kind === 'chapter') && writingOf(item) === 'handwritten'
  }

  /** The note or chapter a handwritten page belongs to, if any. */
  function documentOf(page: LibraryItem | null | undefined): LibraryItem | null {
    const parent = library.get(page?.parentId)
    return parent && (parent.kind === 'note' || parent.kind === 'chapter') ? parent : null
  }

  /** True when a tab shows handwritten pages instead of the text editor. */
  function isInkView(id: string | null | undefined): boolean {
    const item = library.get(id)
    return isInkPage(item) || isHandwrittenDocument(item)
  }

  /** The handwritten pages a view shows, in order. */
  function inkPagesFor(viewId: string): LibraryItem[] {
    const item = library.get(viewId)
    if (!item) return []
    if (isHandwrittenDocument(item)) return library.children(item.id).filter(isInkPage)
    return isInkPage(item) ? [item] : []
  }

  /** The view that shows a page: its handwritten document, or the page on its own. */
  function viewFor(pageId: string): string {
    const item = library.get(pageId)
    if (!isInkPage(item)) return pageId
    const parent = documentOf(item)
    return isHandwrittenDocument(parent) ? parent!.id : pageId
  }

  return {
    notebookOf,
    documentOf,
    isInkPage,
    isHandwrittenDocument,
    isInkView,
    inkPagesFor,
    viewFor,
  }
}

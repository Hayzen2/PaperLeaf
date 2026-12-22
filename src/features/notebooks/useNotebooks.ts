import { useLibraryStore } from '../library/libraryStore'
import { useBulkStore } from '../library/bulkStore'
import { writingOf, type LibraryItem, type WritingMode } from '../library/types'
import { pageDimensionsPx, type PageSettings } from '../paper/paper'
import { useSettingsStore } from '../settings/settingsStore'
import { inkPageContent, paperLayers, resolvePageSettings } from './notebooks'

/**
 * Notebook and handwritten-page helpers over the library store, shared by
 * views, menus and actions. Which editor a tab uses depends only on the
 * document (or page) itself, never on the container it sits in.
 */
export function useNotebooks() {
  const library = useLibraryStore()
  const settings = useSettingsStore()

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

  /**
   * Whether a tab shows handwritten pages instead of the text editor: a
   * handwritten note or chapter, or a single handwritten page.
   */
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

  /**
   * Where opening a handwritten page lands: the page stack of its handwritten
   * note or chapter, otherwise the page on its own.
   */
  function viewFor(pageId: string): string {
    const item = library.get(pageId)
    if (!isInkPage(item)) return pageId
    const parent = documentOf(item)
    return isHandwrittenDocument(parent) ? parent!.id : pageId
  }

  function pageSettings(page: LibraryItem | null | undefined): PageSettings {
    return resolvePageSettings(
      settings.settings.defaultPage,
      paperLayers(notebookOf(page?.id), documentOf(page), page),
    )
  }

  /** Default writing mode for a new note or chapter inside `parentId`. */
  function defaultWriting(parentId: string | null): WritingMode {
    return writingOf(notebookOf(parentId))
  }

  /**
   * Adds a handwritten page to a note, chapter or other container, after
   * `afterId` when given. The new page inherits the overrides of the page it
   * follows; otherwise it uses the inherited defaults. Adding one to a typed
   * note or chapter makes it mixed.
   */
  async function createInkPage(parentId: string, afterId?: string | null): Promise<LibraryItem> {
    const parent = library.get(parentId)
    const siblings = library.children(parentId)
    const after = afterId ? library.get(afterId) : null
    const pageCount = siblings.filter(isInkPage).length
    const overrides = after?.page ? structuredClone(after.page) : undefined
    const document = parent && (parent.kind === 'note' || parent.kind === 'chapter') ? parent : null
    const size = pageDimensionsPx(
      resolvePageSettings(settings.settings.defaultPage, [
        notebookOf(parentId)?.pageDefaults,
        document?.pageDefaults,
        overrides,
      ]),
    )
    if (document && writingOf(document) === 'typed') {
      await library.configure(document.id, { writing: 'mixed' })
    }
    const item = await library.create('page', parentId, {
      title: `Page ${pageCount + 1}`,
      content: inkPageContent([], [], { width: size.w, height: size.h }),
      extra: { surface: 'ink', pageOverrides: overrides },
    })
    if (after) {
      const index = siblings.findIndex((s) => s.id === after.id)
      if (index >= 0 && index < siblings.length - 1) await placeAt(item.id, parentId, index + 1)
    }
    return item
  }

  /**
   * Moves an item to a position among its visible (not trashed) siblings,
   * through the shared checked move. The position is sent as the sibling to
   * insert before, so the move stays correct if another tab reorders pages
   * meanwhile; when there is none, the item goes to the end.
   */
  async function placeAt(id: string, parentId: string, visibleIndex: number) {
    const others = library.children(parentId).filter((item) => item.id !== id)
    const anchor = others[visibleIndex]
    await useBulkStore().run(
      {
        kind: 'move',
        destination: parentId,
        placement: anchor ? { kind: 'before', id: anchor.id } : { kind: 'end' },
      },
      [id],
    )
  }

  return {
    notebookOf,
    documentOf,
    isInkPage,
    isHandwrittenDocument,
    isInkView,
    inkPagesFor,
    viewFor,
    pageSettings,
    defaultWriting,
    createInkPage,
    placeAt,
  }
}

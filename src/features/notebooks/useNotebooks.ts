import { useLibraryStore } from '@/features/library/state/libraryStore'
import { useBulkStore } from '@/features/library/bulk/bulkStore'
import { writingOf, type LibraryItem, type WritingMode } from '@/features/library/types'
import { pageDimensionsPx, type PageSettings } from '@/features/paper/paper'
import { useSettingsStore } from '@/features/settings/settingsStore'
import { inkPageContent } from './pageStack/inkPageContent'
import { paperLayers, resolvePageSettings } from './pageSettings'
import { useNotebookLookup } from './useNotebookLookup'

/** Notebook lookups, plus paper settings and changes to handwritten pages. */
export function useNotebooks() {
  const library = useLibraryStore()
  const settings = useSettingsStore()
  const lookup = useNotebookLookup()
  const { notebookOf, documentOf, isInkPage } = lookup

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
   * Adds a handwritten page with the paper of the page before it. Adding one to a typed
   * document makes that document mixed.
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
   * Names the page to go before instead of a number, so the move stays correct if another
   * tab reorders pages.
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
    ...lookup,
    pageSettings,
    defaultWriting,
    createInkPage,
    placeAt,
  }
}

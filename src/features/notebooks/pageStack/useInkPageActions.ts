import { nextTick, type Ref } from 'vue'
import { toast } from 'vue-sonner'
import { useDocumentStore } from '@/features/documents/documentStore'
import { useLibraryActions } from '@/features/library/composables/useLibraryActions'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import type { LibraryItem } from '@/features/library/types'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import { useNotebooks } from '../useNotebooks'
import { isDefaultPageTitle } from './inkPageContent'

/** Adds, duplicates, moves and deletes the handwritten pages of one view. */
export function useInkPageActions(view: {
  id: () => string
  pages: Ref<LibraryItem[]>
  /** The note or chapter that holds the pages. */
  parentId: Ref<string | null>
  scrollToPage: (id: string) => void
  focusPage: (id: string | null) => void
}) {
  const documents = useDocumentStore()
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const notebooks = useNotebooks()
  const actions = useLibraryActions()

  /** Keeps default titles in page order; titles the user chose stay unchanged. */
  async function renumber() {
    const parentId = view.parentId.value
    if (!parentId) return
    const list = library.children(parentId).filter(notebooks.isInkPage)
    for (const [i, page] of list.entries()) {
      const title = `Page ${i + 1}`
      if (isDefaultPageTitle(page.title) && page.title !== title)
        await library.rename(page.id, title)
    }
  }

  async function reportFailure(message: string, task: () => Promise<unknown>) {
    try {
      await workspace.track(task())
    } catch (cause) {
      toast.error(message, {
        description: cause instanceof Error ? cause.message : 'Storage error.',
      })
    }
  }

  function showPage(id: string) {
    view.scrollToPage(id)
    view.focusPage(id)
  }

  function addPage(afterId?: string) {
    const parentId = view.parentId.value
    if (!parentId) return
    const after = afterId ?? view.pages.value.at(-1)?.id ?? null
    void reportFailure('Could not add a page', async () => {
      const page = await notebooks.createInkPage(parentId, after)
      await renumber()
      await nextTick()
      if (notebooks.viewFor(page.id) === view.id()) showPage(page.id)
      else await workspace.openDocument(page.id)
    })
  }

  function duplicatePage(id: string) {
    void reportFailure('Could not duplicate the page', async () => {
      await documents.flush(id)
      const copy = await library.duplicate(id)
      await renumber()
      if (copy) {
        await nextTick()
        showPage(copy.id)
      }
    })
  }

  function siblingIndex(id: string): { parentId: string; index: number; count: number } | null {
    const page = library.get(id)
    if (!page?.parentId) return null
    const siblings = library.children(page.parentId)
    return {
      parentId: page.parentId,
      index: siblings.findIndex((sibling) => sibling.id === id),
      count: siblings.length,
    }
  }

  function movePage(id: string, delta: -1 | 1) {
    const at = siblingIndex(id)
    if (!at) return
    const target = at.index + delta
    if (target < 0 || target >= at.count) return
    void reportFailure('Could not move the page', async () => {
      await notebooks.placeAt(id, at.parentId, target)
      await renumber()
      await nextTick()
      showPage(id)
    })
  }

  async function deletePage(id: string) {
    await documents.flush(id)
    await actions.trash(id)
    await renumber()
    view.focusPage(null)
  }

  return { addPage, duplicatePage, siblingIndex, movePage, deletePage }
}

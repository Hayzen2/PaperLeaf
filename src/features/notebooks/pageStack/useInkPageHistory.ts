import { reactive, watch, type Ref } from 'vue'
import { useDocumentStore } from '@/features/documents/documentStore'
import type { HistoryTarget } from '@/features/editor/editorBridgeStore'
import { useInkStore } from '@/features/ink/inkStore'
import type { LibraryItem } from '@/features/library/types'
import { InkHistory } from './inkHistory'
import { type InkPageData, readInkPage } from './inkPageContent'
import type { InkPageRecords } from './useInkPageRecords'

/** One undo history for all pages in the stack. `reveal` shows the page a step changed. */
export function useInkPageHistory(
  records: InkPageRecords,
  pages: Ref<LibraryItem[]>,
  reveal: (pageId: string) => void,
) {
  const documents = useDocumentStore()
  const ink = useInkStore()
  const history = new InkHistory()
  const historyTarget: { -readonly [K in keyof HistoryTarget]: HistoryTarget[K] } = reactive({
    canUndo: false,
    canRedo: false,
    undo: () => void step('undo'),
    redo: () => void step('redo'),
  })

  function syncFlags() {
    historyTarget.canUndo = history.canUndo
    historyTarget.canRedo = history.canRedo
  }

  /** Changes a page and records the change for Undo. */
  function apply(id: string, next: InkPageData) {
    const before = records.data.value.get(id)
    if (!before) return
    history.push({ pageId: id, before, after: next })
    syncFlags()
    records.write(id, next)
  }

  async function step(direction: 'undo' | 'redo') {
    if (ink.drawing) return
    const entry = direction === 'undo' ? history.undo() : history.redo()
    syncFlags()
    if (!entry) return
    const { data, load, write } = records
    if (!data.value.has(entry.pageId)) await load(entry.pageId)
    if (!data.value.has(entry.pageId)) return
    write(entry.pageId, direction === 'undo' ? entry.before : entry.after)
    reveal(entry.pageId)
  }

  // Forget history for pages that left this view (deleted or moved).
  watch(pages, (list) => {
    history.forget(new Set(list.map((page) => page.id)))
    syncFlags()
  })

  // A restored version replaces the page, so its older undo steps no longer apply.
  watch(
    () => documents.replaced,
    (change) => {
      if (!change || !records.data.value.has(change.id)) return
      const record = documents.get(change.id)
      if (record) records.setData(change.id, readInkPage(record.content))
      history.forget(new Set(pages.value.map((page) => page.id).filter((id) => id !== change.id)))
      syncFlags()
    },
    { flush: 'sync' },
  )

  return { historyTarget, apply }
}

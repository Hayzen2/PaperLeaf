import { shallowRef, triggerRef, watch, type Ref } from 'vue'
import { useDocumentStore } from '@/features/documents/documentStore'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import type { InkHistory } from './inkHistory'
import { type InkPageData, readInkPage, writeInkPage } from './inkPageContent'
import { type PageSlot, slotsInView } from './pageStackLayout'

/** Loads the strokes of pages near the viewport and releases distant ones to save memory. */
export function useInkPageRecords(
  view: {
    slots: Ref<PageSlot[]>
    scrollTop: Ref<number>
    height: Ref<number>
  },
  history: InkHistory,
) {
  const documents = useDocumentStore()
  const workspace = useWorkspaceStore()
  const data = shallowRef(new Map<string, InkPageData>())
  const failed = shallowRef(new Set<string>())
  const loading = new Set<string>()

  function setData(id: string, value: InkPageData | null) {
    if (value) data.value.set(id, value)
    else data.value.delete(id)
    triggerRef(data)
  }

  async function load(id: string) {
    if (data.value.has(id) || loading.has(id)) return
    loading.add(id)
    try {
      const record = await documents.open(id)
      if (record) setData(id, history.share(id, readInkPage(record.content)))
      else {
        failed.value.add(id)
        triggerRef(failed)
      }
    } finally {
      loading.delete(id)
    }
  }

  function write(id: string, next: InkPageData) {
    setData(id, next)
    documents.update(id, { content: writeInkPage(documents.get(id)?.content, next) })
  }

  /** Loads pages within two screens of the viewport; releases those beyond five. */
  function syncLoaded() {
    const slots = view.slots.value
    const height = view.height.value
    const near = slotsInView(slots, view.scrollTop.value, height, height * 2)
    for (let i = near.start; i < near.end; i++) void load(slots[i]!.id)
    const keep = slotsInView(slots, view.scrollTop.value, height, height * 5)
    const keepIds = new Set(slots.slice(keep.start, keep.end).map((slot) => slot.id))
    for (const id of [...data.value.keys()]) {
      // Never drop a page with unsaved strokes; its save is still pending.
      if (
        keepIds.has(id) ||
        documents.statusOf(id) !== 'saved' ||
        documents.busy.has(id) ||
        documents.blocked(id)
      )
        continue
      setData(id, null)
      if (!workspace.tabs.includes(id)) documents.close(id)
    }
  }
  watch([view.slots, view.scrollTop, view.height], syncLoaded, { immediate: true })

  function closeAll() {
    for (const id of data.value.keys()) {
      if (!workspace.tabs.includes(id)) documents.close(id)
    }
  }

  return { data, failed, load, setData, write, closeAll }
}

export type InkPageRecords = ReturnType<typeof useInkPageRecords>

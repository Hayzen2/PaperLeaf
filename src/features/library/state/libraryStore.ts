import { db } from '@/storage/db'
import { announce } from '@/features/documents/coordination/messages'
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { readJson, writeJson } from '@/lib/persist'
import type { DocumentRecord } from '@/features/documents/types'
import type { JSONContent } from '@tiptap/core'
import {
  createItem,
  deleteItemsForever,
  duplicateItems,
  type ItemOptions,
  loadLibrary,
  type NewItemInput,
  patchItems,
  readAllItems,
} from '../persistence/libraryRepository'
import {
  allTags,
  ancestors,
  canContain,
  copyTitle,
  descendantIds,
  indexItems,
  isHidden,
  nextOrder,
} from '../libraryTree'
import { isDocumentKind, kindLabels, type ItemKind, type LibraryItem } from '../types'
import { createPendingPatches, type ItemPatch, type PendingPatches } from './pendingPatches'
import { createTitleDrafts } from './titleDrafts'

const UI_KEY = 'paperleaf.libraryUi'

interface LibraryUi {
  expanded: string[]
  view: 'list' | 'grid'
}

export type LibrarySection = 'library' | 'recent' | 'favorites' | 'trash' | 'tag'

export const useLibraryStore = defineStore('library', () => {
  const items = shallowRef<LibraryItem[]>([])
  const status = ref<'loading' | 'ready' | 'error'>('loading')
  const error = ref<string | null>(null)
  const ui = readJson<LibraryUi>(UI_KEY, { expanded: [], view: 'list' })
  const expanded = ref(new Set(ui.expanded))
  const view = ref<'list' | 'grid'>(ui.view)
  const section = ref<LibrarySection>('library')
  const activeTag = ref<string | null>(null)
  const query = ref('')

  const index = computed(() => indexItems(items.value))
  const visibleItems = computed(() => items.value.filter((item) => !isHidden(index.value, item.id)))
  const documents = computed(() => visibleItems.value.filter((item) => isDocumentKind(item.kind)))
  const recent = computed(() =>
    documents.value
      .filter((item) => item.lastOpenedAt)
      .sort((a, b) => b.lastOpenedAt! - a.lastOpenedAt!)
      .slice(0, 20),
  )
  const favorites = computed(() => visibleItems.value.filter((item) => item.favorite))
  const trash = computed(() =>
    items.value.filter((item) => item.trashedAt).sort((a, b) => b.trashedAt! - a.trashedAt!),
  )
  const tags = computed(() => allTags(visibleItems.value))

  function persistUi() {
    writeJson(UI_KEY, { expanded: [...expanded.value], view: view.value })
  }

  // Reads of the stored library run one at a time, so a slow refresh can never
  // replace newer data with an older read.
  let queue: Promise<unknown> = Promise.resolve()
  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const task = queue.then(work)
    queue = task.catch(() => undefined)
    return task
  }

  /** Changes when the whole library is replaced, for example by a restore. */
  const generation = ref(0)

  const pendingPatches = createPendingPatches()

  /** Re-reads the given items, or all of them. Rows in `preserve` stay as they are in memory. */
  function refresh(
    ids?: readonly string[],
    options: { preserve?: ReadonlySet<string> } = {},
  ): Promise<void> {
    return enqueue(async () => {
      const before = pendingPatches.snapshot(ids)
      const rows = ids ? await db.items.bulkGet([...ids]) : await readAllItems()
      applyStored(rows, ids, options.preserve ?? new Set(), before)
    })
  }

  function applyStored(
    rows: (LibraryItem | undefined)[],
    ids: readonly string[] | undefined,
    preserve: ReadonlySet<string>,
    before: ReturnType<PendingPatches['snapshot']>,
  ) {
    const map = new Map(items.value.map((row) => [row.id, row]))
    const fresh = new Map(rows.flatMap((row) => (row ? [[row.id, row] as const] : [])))
    let changed = false
    for (const id of ids ?? new Set([...map.keys(), ...fresh.keys()])) {
      if (preserve.has(id)) continue
      const stored = fresh.get(id)
      const next = stored ? pendingPatches.applyTo(stored, before) : undefined
      if (JSON.stringify(next) === JSON.stringify(map.get(id))) continue
      changed = true
      if (next) map.set(id, next)
      else map.delete(id)
      const draft = titles.drafts.value.get(id)
      if (draft?.conflict !== undefined && stored) draft.conflict = stored.title
    }
    if (changed) items.value = [...map.values()]
  }

  async function load() {
    status.value = 'loading'
    error.value = null
    try {
      await enqueue(async () => {
        items.value = await loadLibrary()
      })
      status.value = 'ready'
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Local storage could not be opened.'
      status.value = 'error'
    }
  }

  function get(id: string | null | undefined): LibraryItem | undefined {
    return id ? index.value.byId.get(id) : undefined
  }

  function reloadItems(ids?: string[], preserve = new Set<string>()) {
    return refresh(ids, { preserve })
  }
  function children(parentId: string | null): LibraryItem[] {
    return (index.value.children.get(parentId) ?? []).filter((item) => !item.trashedAt)
  }

  function path(id: string): LibraryItem[] {
    return ancestors(index.value, id)
  }

  /** Applies changes in memory first so the UI never waits on IndexedDB. */
  function applyLocal(patches: ItemPatch[]) {
    const map = new Map(patches.map((patch) => [patch.id, patch.changes]))
    items.value = items.value.map((item) =>
      map.has(item.id) ? { ...item, ...map.get(item.id) } : item,
    )
  }

  /** Shows a patch at once, then saves it. A failed save restores the stored values. */
  async function patch(patches: ItemPatch[]) {
    const release = pendingPatches.hold(patches)
    applyLocal(patches)
    try {
      await patchItems(patches)
      release()
      if (patches.some((p) => !p.changes.lastOpenedAt))
        announce({ type: 'items-changed', ids: patches.map((p) => p.id) })
    } catch (cause) {
      release()
      await refresh(patches.map((p) => p.id)).catch(() => undefined)
      throw cause
    }
  }

  function setExpanded(id: string, open: boolean) {
    const next = new Set(expanded.value)
    if (open) next.add(id)
    else next.delete(id)
    expanded.value = next
    persistUi()
  }

  function reveal(id: string) {
    for (const ancestor of path(id)) expanded.value.add(ancestor.id)
    expanded.value = new Set(expanded.value)
    persistUi()
  }

  function setView(value: 'list' | 'grid') {
    view.value = value
    persistUi()
  }

  /**
   * The nearest valid parent for a new item, starting at `contextId`.
   * Returns undefined when neither an ancestor nor the root can hold it.
   */
  function parentFor(kind: ItemKind, contextId: string | null): string | null | undefined {
    let current = get(contextId)
    while (current) {
      if (canContain(current.kind, kind)) return current.id
      current = get(current.parentId)
    }
    return canContain(null, kind) ? null : undefined
  }

  async function create(
    kind: ItemKind,
    parentId: string | null,
    options: {
      title?: string
      content?: JSONContent
      page?: DocumentRecord['page']
      tags?: string[]
      extra?: NewItemInput['extra']
    } = {},
  ): Promise<LibraryItem> {
    const parent = get(parentId)
    if (!canContain(parent?.kind ?? null, kind)) {
      throw new Error(`${parent ? kindLabels[parent.kind] : 'Library'} cannot hold a ${kind}.`)
    }
    const siblings = children(parentId).filter((item) => item.kind === kind).length
    const defaultTitle =
      kind === 'chapter'
        ? `Chapter ${siblings + 1}`
        : kind === 'note'
          ? 'Untitled note'
          : `Untitled ${kind}`
    const item = await createItem({
      kind,
      parentId,
      title: options.title ?? defaultTitle,
      order: nextOrder(index.value, parentId),
      content: options.content,
      page: options.page,
      tags: options.tags,
      extra: options.extra,
    })
    await refresh([item.id])
    announce({ type: 'items-changed', ids: [item.id] })
    if (parentId) setExpanded(parentId, true)
    return get(item.id) ?? item
  }

  const titles = createTitleDrafts({
    storedTitle: (id) => get(id)?.title,
    showTitle: (id, title) => applyLocal([{ id, changes: { title } }]),
  })

  /** Changes item settings. A key set to `undefined` makes the item inherit it again. */
  async function configure(id: string, changes: ItemOptions & Pick<LibraryItem, 'page'>) {
    await patch([{ id, changes: { ...changes, updatedAt: Date.now() } }])
  }

  async function duplicate(id: string): Promise<LibraryItem | undefined> {
    const item = get(id)
    if (!item) return
    const subtree = [item, ...descendantIds(index.value, id).map((childId) => get(childId)!)]
    const siblingTitles = children(item.parentId).map((s) => s.title)
    const copies = await duplicateItems(subtree, {
      title: copyTitle(item.title, siblingTitles),
      order: item.order + 1,
      tags: item.tags.filter((tag) => tag !== 'sample'),
    })
    await refresh(copies.map((copy) => copy.id))
    announce({ type: 'items-changed', ids: copies.map((item) => item.id) })
    return get(copies[0]?.id) ?? copies[0]
  }

  async function restore(id: string) {
    const item = get(id)
    if (!item) return
    // If the original parent is gone or also trashed, restore to the library root when allowed.
    const parent = get(item.parentId)
    const parentOk = !item.parentId || (parent && !isHidden(index.value, parent.id))
    const changes: Partial<LibraryItem> = { trashedAt: null }
    if (!parentOk) {
      changes.parentId = canContain(null, item.kind) ? null : item.parentId
    }
    await patch([{ id, changes }])
  }

  async function deleteForever(id: string) {
    const ids = [id, ...descendantIds(index.value, id)]
    await deleteItemsForever(ids)
    announce({ type: 'items-deleted', ids: [...ids] })
    await refresh(ids)
  }

  async function emptyTrash() {
    const roots = trash.value.map((item) => item.id)
    const ids = new Set<string>()
    for (const id of roots) {
      ids.add(id)
      for (const child of descendantIds(index.value, id)) ids.add(child)
    }
    await deleteItemsForever([...ids])
    announce({ type: 'items-deleted', ids: [...ids] })
    await refresh([...ids])
  }

  function touchOpened(id: string) {
    const item = get(id)
    if (!item) return
    void patch([{ id, changes: { lastOpenedAt: Date.now() } }]).catch(() => undefined)
  }

  /** Keeps excerpt and word count in sync after a document save. */
  function syncDocumentMeta(
    id: string,
    changes: Pick<LibraryItem, 'excerpt' | 'words' | 'updatedAt'>,
  ) {
    const release = pendingPatches.hold([{ id, changes }])
    applyLocal([{ id, changes }])
    void patchItems([{ id, changes }]).then(release, () => {
      release()
      void refresh([id]).catch(() => undefined)
    })
  }

  /** Replaces the in-memory list after a backup restore or import. */
  async function reload() {
    generation.value++
    await load()
  }

  return {
    items,
    status,
    error,
    index,
    visibleItems,
    documents,
    recent,
    favorites,
    trash,
    tags,
    expanded,
    view,
    section,
    activeTag,
    query,
    generation,
    load,
    reload,
    reloadItems,
    refresh,
    get,
    children,
    path,
    setExpanded,
    reveal,
    setView,
    parentFor,
    create,
    ...titles,
    configure,
    duplicate,
    restore,
    deleteForever,
    emptyTrash,
    touchOpened,
    syncDocumentMeta,
  }
})

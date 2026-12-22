import { db } from '../../storage/db'
import { announce } from '../documents/coordination/messages'
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { readJson, writeJson } from '../../lib/persist'
import type { DocumentRecord } from '../documents/types'
import type { JSONContent } from '@tiptap/core'
import {
  createItem,
  deleteItemsForever,
  duplicateItems,
  loadLibrary,
  readAllItems,
  patchItems,
  renameChecked,
  TitleConflict,
  type ItemOptions,
  type NewItemInput,
} from './libraryRepository'
import {
  allTags,
  ancestors,
  canContain,
  copyTitle,
  descendantIds,
  indexItems,
  isHidden,
  nextOrder,
} from './tree'
import { isDocumentKind, kindLabels, type ItemKind, type LibraryItem } from './types'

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

  // ---- Library update queue ---------------------------------------------------------
  // Every update of `items` from IndexedDB runs here, one at a time, and reads
  // the database when its turn comes. A later task therefore reads data at
  // least as new as any earlier one, so a slow refresh can never put back an
  // older stored state after a newer one was shown, whichever of this tab's
  // results and other tabs' reloads finishes first.
  let queue: Promise<unknown> = Promise.resolve()
  function enqueue<T>(work: () => Promise<T>): Promise<T> {
    const task = queue.then(work)
    queue = task.catch(() => undefined)
    return task
  }

  /** Bumped when the whole library is reloaded (for example after a restore). */
  const generation = ref(0)

  // Optimistic patches that are still being written, per item, in the order
  // they were made. Each patch has its own token, so two overlapping patches
  // of one item never remove each other's pending state when one settles.
  const pending = new Map<string, Map<number, Partial<LibraryItem>>>()
  let nextToken = 0
  function hold(patches: { id: string; changes: Partial<LibraryItem> }[]): () => void {
    const held = patches.map(({ id, changes }) => {
      const token = ++nextToken
      let forItem = pending.get(id)
      if (!forItem) pending.set(id, (forItem = new Map()))
      forItem.set(token, changes)
      return { id, token }
    })
    return () => {
      for (const { id, token } of held) {
        const forItem = pending.get(id)
        forItem?.delete(token)
        if (forItem && !forItem.size) pending.delete(id)
      }
    }
  }
  function snapshotPending(ids?: readonly string[]) {
    const copy = new Map<string, Map<number, Partial<LibraryItem>>>()
    for (const id of ids ?? pending.keys()) {
      const forItem = pending.get(id)
      if (forItem) copy.set(id, new Map(forItem))
    }
    return copy
  }
  /**
   * A stored row with the optimistic patches that were pending when it was
   * read, or still are, applied on top. A patch that committed after the read
   * is applied too, so the row never briefly shows the value before it.
   */
  function withPending(
    row: LibraryItem,
    before: Map<string, Map<number, Partial<LibraryItem>>>,
  ): LibraryItem {
    const merged = new Map([...(before.get(row.id) ?? []), ...(pending.get(row.id) ?? [])])
    if (!merged.size) return row
    let next = row
    for (const token of [...merged.keys()].sort((a, b) => a - b))
      next = { ...next, ...merged.get(token) }
    return next
  }

  /**
   * Re-reads items from IndexedDB through the queue and applies them: the
   * given ids, or the whole library. Rows in `preserve` keep their in-memory
   * state (used while a document there awaits a decision).
   */
  function refresh(
    ids?: readonly string[],
    options: { preserve?: ReadonlySet<string> } = {},
  ): Promise<void> {
    return enqueue(async () => {
      const before = snapshotPending(ids)
      const rows = ids ? await db.items.bulkGet([...ids]) : await readAllItems()
      applyStored(rows, ids, options.preserve ?? new Set(), before)
    })
  }

  function applyStored(
    rows: (LibraryItem | undefined)[],
    ids: readonly string[] | undefined,
    preserve: ReadonlySet<string>,
    before: Map<string, Map<number, Partial<LibraryItem>>>,
  ) {
    const map = new Map(items.value.map((row) => [row.id, row]))
    const fresh = new Map(rows.flatMap((row) => (row ? [[row.id, row] as const] : [])))
    let changed = false
    for (const id of ids ?? new Set([...map.keys(), ...fresh.keys()])) {
      if (preserve.has(id)) continue
      const stored = fresh.get(id)
      const next = stored ? withPending(stored, before) : undefined
      if (JSON.stringify(next) === JSON.stringify(map.get(id))) continue
      changed = true
      if (next) map.set(id, next)
      else map.delete(id)
      const draft = drafts.value.get(id)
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

  /** Reloads items changed elsewhere; kept for callers from before the queue. */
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
  function applyLocal(patches: { id: string; changes: Partial<LibraryItem> }[]) {
    const map = new Map(patches.map((patch) => [patch.id, patch.changes]))
    items.value = items.value.map((item) =>
      map.has(item.id) ? { ...item, ...map.get(item.id) } : item,
    )
  }

  /**
   * Applies an optimistic patch in memory, then writes it. Until the write
   * settles the patch is re-applied over any reloaded row. If the write fails,
   * the stored state is read back before the error reaches the caller.
   */
  async function patch(patches: { id: string; changes: Partial<LibraryItem> }[]) {
    const release = hold(patches)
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
   * Picks the nearest valid parent for a new item of `kind`, starting at
   * `contextId`. Returns undefined when no ancestor (nor the root) can hold it.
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

  const drafts = ref(
    new Map<string, { draft: string; expected: string; conflict?: string; failed?: boolean }>(),
  )
  const renames = new Map<string, Promise<void>>()
  const titleTimers = new Map<string, ReturnType<typeof setTimeout>>()
  const titleHooks: { journal: (id: string) => void; clear: (id: string) => void } = {
    journal: () => {},
    clear: () => {},
  }
  let stopped = false
  function stopRenames() {
    stopped = true
    for (const timer of titleTimers.values()) clearTimeout(timer)
    titleTimers.clear()
  }
  function editTitle(id: string, draft: string, expected = get(id)?.title ?? '') {
    const previous = drafts.value.get(id)
    drafts.value.set(id, { ...previous, draft, expected: previous?.expected ?? expected })
    if (stopped || previous?.conflict !== undefined) {
      if (!titleTimers.has(id))
        titleTimers.set(
          id,
          setTimeout(() => {
            titleTimers.delete(id)
            titleHooks.journal(id)
          }, 1000),
        )
      return
    }
    clearTimeout(titleTimers.get(id))
    titleTimers.set(
      id,
      setTimeout(() => void commitTitle(id), 400),
    )
  }
  function discardTitle(id: string) {
    clearTimeout(titleTimers.get(id))
    titleTimers.delete(id)
    drafts.value.delete(id)
    titleHooks.clear(id)
  }
  function commitTitle(id: string): Promise<void> {
    clearTimeout(titleTimers.get(id))
    titleTimers.delete(id)
    if (stopped) return Promise.resolve()
    const active = renames.get(id)
    if (active) return active
    const run = async () => {
      while (!stopped && drafts.value.has(id)) {
        const part = drafts.value.get(id)!
        if (part.conflict !== undefined) return
        const title = part.draft.trim() || 'Untitled'
        const stuck = setTimeout(() => titleHooks.journal(id), 5000)
        try {
          await renameChecked(id, part.expected, title)
          applyLocal([{ id, changes: { title } }])
          announce({ type: 'items-changed', ids: [id] })
          const latest = drafts.value.get(id)
          if (!latest || latest === part) {
            discardTitle(id)
            return
          }
          latest.expected = title
          titleHooks.journal(id)
        } catch (cause) {
          const latest = drafts.value.get(id)
          if (!latest) return
          if (cause instanceof TitleConflict) {
            latest.conflict = cause.current
            applyLocal([{ id, changes: { title: cause.current } }])
          } else latest.failed = true
          titleHooks.journal(id)
          return
        } finally {
          clearTimeout(stuck)
        }
      }
    }
    const task = run().finally(() => renames.delete(id))
    renames.set(id, task)
    return task
  }
  function keepTitle(id: string) {
    const part = drafts.value.get(id)
    if (!part || part.conflict === undefined) return
    part.expected = part.conflict
    delete part.conflict
    return commitTitle(id)
  }
  function rename(id: string, title: string, expected?: string) {
    editTitle(id, title, expected)
    return commitTitle(id)
  }

  /**
   * Settings of an item: a notebook's structure, manuscript options, default
   * writing mode and paper; a document's writing mode and paper defaults; a
   * handwritten page's overrides. Passing a key as `undefined` clears it, so
   * the level inherits again.
   */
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
    const release = hold([{ id, changes }])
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
    rename,
    drafts,
    stopRenames,
    editTitle,
    commitTitle,
    keepTitle,
    discardTitle,
    titleHooks,
    configure,
    duplicate,
    restore,
    deleteForever,
    emptyTrash,
    touchOpened,
    syncDocumentMeta,
  }
})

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
  patchItems,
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
  moveError,
  nextOrder,
  normalizeTag,
  reorder,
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

  async function load() {
    status.value = 'loading'
    error.value = null
    try {
      items.value = await loadLibrary()
      status.value = 'ready'
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : 'Local storage could not be opened.'
      status.value = 'error'
    }
  }

  function get(id: string | null | undefined): LibraryItem | undefined {
    return id ? index.value.byId.get(id) : undefined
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

  async function patch(patches: { id: string; changes: Partial<LibraryItem> }[]) {
    const previous = items.value
    applyLocal(patches)
    try {
      await patchItems(patches)
    } catch (cause) {
      items.value = previous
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
    items.value = [...items.value, item]
    if (parentId) setExpanded(parentId, true)
    return item
  }

  async function rename(id: string, title: string) {
    const clean = title.trim() || 'Untitled'
    await patch([{ id, changes: { title: clean, updatedAt: Date.now() } }])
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

  async function toggleFavorite(id: string) {
    const item = get(id)
    if (item) await patch([{ id, changes: { favorite: !item.favorite } }])
  }

  async function setTags(id: string, tags: string[]) {
    const clean = [...new Set(tags.map(normalizeTag).filter(Boolean))]
    await patch([{ id, changes: { tags: clean, updatedAt: Date.now() } }])
  }

  async function move(id: string, parentId: string | null, position?: number) {
    const reason = moveError(index.value, id, parentId)
    if (reason) throw new Error(reason)
    const target = position ?? children(parentId).length
    const orders = reorder(index.value, id, parentId, target)
    const patches = [...orders.entries()].map(([itemId, order]) => ({
      id: itemId,
      changes: itemId === id ? { order, parentId } : { order },
    }))
    if (!orders.has(id))
      patches.push({ id, changes: { parentId, order: nextOrder(index.value, parentId) } })
    await patch(patches)
    if (parentId) setExpanded(parentId, true)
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
    items.value = [...items.value, ...copies]
    return copies[0]
  }

  async function moveToTrash(id: string) {
    await patch([{ id, changes: { trashedAt: Date.now() } }])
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
    const remove = new Set(ids)
    items.value = items.value.filter((item) => !remove.has(item.id))
  }

  async function emptyTrash() {
    const roots = trash.value.map((item) => item.id)
    const ids = new Set<string>()
    for (const id of roots) {
      ids.add(id)
      for (const child of descendantIds(index.value, id)) ids.add(child)
    }
    await deleteItemsForever([...ids])
    items.value = items.value.filter((item) => !ids.has(item.id))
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
    applyLocal([{ id, changes }])
    void patchItems([{ id, changes }]).catch(() => undefined)
  }

  /** Replaces the in-memory list after a backup restore or import. */
  async function reload() {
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
    load,
    reload,
    get,
    children,
    path,
    setExpanded,
    reveal,
    setView,
    parentFor,
    create,
    rename,
    toggleFavorite,
    configure,
    setTags,
    move,
    duplicate,
    moveToTrash,
    restore,
    deleteForever,
    emptyTrash,
    touchOpened,
    syncDocumentMeta,
  }
})

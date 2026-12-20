import type { JSONContent } from '@tiptap/core'
import { db } from '../../storage/db'
import { createId } from '../../lib/id'
import type { DocumentRecord } from '../documents/types'
import { emptyDocument } from '../documents/text'
import { isDocumentKind, type ItemKind, type LegacyLibraryItem, type LibraryItem } from './types'
import { upgradeLegacyItems } from './migrate'

const SEEDED_KEY = 'paperleaf.seeded'

/**
 * Loads library metadata, seeding labelled sample content on a first run only.
 *
 * Items are normalized on every load, not only by the v3 upgrade: an older
 * Paperleaf tab can keep writing to an upgraded database (Dexie opens newer
 * databases), so a legacy `book` may appear after the upgrade has run.
 */
export async function loadLibrary(): Promise<LibraryItem[]> {
  const stored = await db.items.toArray()
  const { items, changed } = upgradeLegacyItems(stored as LegacyLibraryItem[])
  if (changed.length) await db.items.bulkPut(changed)
  if (items.length || hasSeeded()) return items
  // Sample content is only needed on a first run, so it loads on demand.
  const { buildSampleLibrary } = await import('./sampleLibrary')
  const sample = buildSampleLibrary()
  await db.transaction('rw', db.items, db.documents, async () => {
    await db.items.bulkPut(sample.items)
    await db.documents.bulkPut(sample.documents)
  })
  markSeeded()
  return sample.items
}

function hasSeeded(): boolean {
  try {
    return localStorage.getItem(SEEDED_KEY) === '1'
  } catch {
    return false
  }
}

function markSeeded() {
  try {
    localStorage.setItem(SEEDED_KEY, '1')
  } catch {
    /* Private mode: seeding may repeat, which is harmless. */
  }
}

/** Settings an item may carry besides its title and place. */
export type ItemOptions = Partial<
  Pick<LibraryItem, 'structure' | 'manuscript' | 'writing' | 'pageDefaults'>
>

export interface NewItemInput {
  kind: ItemKind
  parentId: string | null
  title: string
  order: number
  content?: JSONContent
  page?: DocumentRecord['page']
  tags?: string[]
  /** Notebook structure and options, writing mode, paper defaults and page surface. */
  extra?: ItemOptions & {
    surface?: LibraryItem['surface']
    pageOverrides?: LibraryItem['page']
  }
}

export async function createItem(input: NewItemInput): Promise<LibraryItem> {
  const now = Date.now()
  const item: LibraryItem = {
    id: createId(input.kind),
    kind: input.kind,
    parentId: input.parentId,
    title: input.title,
    order: input.order,
    favorite: false,
    tags: input.tags ?? [],
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: isDocumentKind(input.kind) ? now : null,
    trashedAt: null,
    words: 0,
    excerpt: '',
  }
  const extra = input.extra
  if (extra?.structure) item.structure = extra.structure
  if (extra?.manuscript) item.manuscript = extra.manuscript
  if (extra?.writing) item.writing = extra.writing
  if (extra?.pageDefaults && Object.keys(extra.pageDefaults).length)
    item.pageDefaults = extra.pageDefaults
  if (extra?.surface) item.surface = extra.surface
  if (extra?.pageOverrides && Object.keys(extra.pageOverrides).length)
    item.page = extra.pageOverrides
  await db.transaction('rw', db.items, db.documents, async () => {
    await db.items.put(item)
    if (isDocumentKind(input.kind)) {
      await db.documents.put({
        id: item.id,
        title: item.title,
        content: input.content ?? emptyDocument(),
        updatedAt: now,
        page: input.page,
      })
    }
  })
  return item
}

export async function patchItems(
  patches: { id: string; changes: Partial<LibraryItem> }[],
): Promise<void> {
  await db.transaction('rw', db.items, db.documents, async () => {
    for (const { id, changes } of patches) {
      await db.items.update(id, changes)
      if (changes.title !== undefined) await db.documents.update(id, { title: changes.title })
    }
  })
}

/** Deep-copies items (and their documents) under new ids. */
export async function duplicateItems(
  sources: LibraryItem[],
  rootChanges: Partial<LibraryItem>,
): Promise<LibraryItem[]> {
  const idMap = new Map(sources.map((item) => [item.id, createId(item.kind)]))
  const now = Date.now()
  const copies = sources.map((item, i) => ({
    ...item,
    ...(i === 0 ? rootChanges : {}),
    id: idMap.get(item.id)!,
    parentId:
      i === 0 ? (rootChanges.parentId ?? item.parentId) : (idMap.get(item.parentId!) ?? null),
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: null,
    trashedAt: null,
    favorite: i === 0 ? false : item.favorite,
    sample: false,
  }))
  await db.transaction('rw', db.items, db.documents, async () => {
    const docs = await db.documents.bulkGet(sources.map((item) => item.id))
    await db.items.bulkPut(copies)
    const newDocs = docs.flatMap((record, i) =>
      record ? [{ ...record, id: copies[i]!.id, title: copies[i]!.title, updatedAt: now }] : [],
    )
    await db.documents.bulkPut(newDocs)
  })
  return copies
}

export async function deleteItemsForever(ids: string[]): Promise<void> {
  await db.transaction('rw', db.items, db.documents, db.versions, async () => {
    await db.items.bulkDelete(ids)
    await db.documents.bulkDelete(ids)
    await db.versions.where('documentId').anyOf(ids).delete()
  })
}

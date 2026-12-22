import type { JSONContent } from '@tiptap/core'
import { guardedWrite } from '@/storage/guardedWrite'
import { withFreshRevision } from '@/features/documents/revision'
import { db } from '@/storage/db'
import { hasStaleRootOrder } from '@/storage/rootOrder'
import { createId } from '@/lib/id'
import type { DocumentRecord } from '@/features/documents/types'
import { emptyDocument } from '@/features/documents/documentText'
import {
  isDocumentKind,
  type ItemKind,
  type LegacyLibraryItem,
  type LibraryItem,
  withoutLocalFields,
} from '../types'
import { stampChanges } from '../bulk/undoFields'
import { validOrder } from '../ordering/positions'
import { repairPositions } from '../ordering/repairPositions'
import { upgradeLegacyItems } from './legacyItems'

const SEEDED_KEY = 'paperleaf.seeded'

/**
 * Loads the library and adds sample content on the first run. Old items are converted on
 * every load, because a tab with an older version can still write them.
 */
export async function loadLibrary(): Promise<LibraryItem[]> {
  const stored = await readAllItems()
  const { items, changed } = upgradeLegacyItems(stored as LegacyLibraryItem[])
  if (changed.length)
    return guardedWrite([db.items], async () => {
      const latest = upgradeLegacyItems((await db.items.toArray()) as LegacyLibraryItem[])
      if (latest.changed.length) await db.items.bulkPut(latest.changed)
      return latest.items
    })
  if (items.length || hasSeeded()) return items
  // Sample content is only needed on a first run, so it loads on demand.
  const { buildSampleLibrary } = await import('./sampleLibrary')
  const sample = buildSampleLibrary()
  await guardedWrite([db.items, db.documents], async () => {
    if (await db.items.count()) return
    await db.items.bulkAdd(sample.items)
    await db.documents.bulkAdd(sample.documents.map(withFreshRevision))
  })
  markSeeded()
  return db.items.toArray()
}

/**
 * Reads all items and repairs damaged positions at the same time. A failed repair must not
 * hide the library, and moves check their positions again.
 */
export async function readAllItems(): Promise<LibraryItem[]> {
  const rows = await db.items.toArray()
  if (!rows.some((row) => hasStaleRootOrder(row) || !validOrder(row.order))) return rows
  try {
    await guardedWrite([db.items], () => repairPositions())
  } catch {
    return rows
  }
  return db.items.toArray()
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
  await guardedWrite([db.items, db.documents], async () => {
    await db.items.put(item)
    if (isDocumentKind(input.kind)) {
      await db.documents.add(
        withFreshRevision({
          id: item.id,
          title: item.title,
          content: input.content ?? emptyDocument(),
          updatedAt: now,
          page: input.page,
        }),
      )
    }
  })
  return item
}

/**
 * Changed fields that Undo can revert also get a new stamp, so an older Undo knows about
 * the change.
 */
export async function patchItems(
  patches: { id: string; changes: Partial<LibraryItem> }[],
): Promise<void> {
  const opId = createId('op')
  await guardedWrite([db.items, db.documents], async () => {
    for (const { id, changes } of patches) {
      if (changes.title !== undefined) throw Error('Use a checked rename')
      await db.items.update(id, stampChanges(changes, opId) as Partial<LibraryItem>)
    }
  })
}

export class TitleConflict extends Error {
  constructor(readonly current: string) {
    super('Renamed in another tab')
  }
}

export async function writeTitle(id: string, expected: string, title: string, database = db) {
  const item = await database.items.get(id)
  if (!item) throw Error('Item deleted')
  if (item.title === title) return
  if (item.title !== expected) throw new TitleConflict(item.title)
  await database.items.update(id, { title, updatedAt: Date.now() })
  await database.documents.update(id, { title })
}

export function renameChecked(id: string, expected: string, title: string) {
  return guardedWrite([db.items, db.documents], () => writeTitle(id, expected, title))
}

/** Deep-copies items (and their documents) under new ids. */
export async function duplicateItems(
  sources: LibraryItem[],
  rootChanges: Partial<LibraryItem>,
): Promise<LibraryItem[]> {
  const idMap = new Map(sources.map((item) => [item.id, createId(item.kind)]))
  const now = Date.now()
  // Copies are new rows: they must not inherit the source's Undo stamps.
  const copies = sources.map((item, i) => ({
    ...withoutLocalFields(item),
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
    importedFrom: undefined,
  }))
  await guardedWrite([db.items, db.documents], async () => {
    const docs = await db.documents.bulkGet(sources.map((item) => item.id))
    await db.items.bulkPut(copies)
    const newDocs = docs.flatMap((record, i) =>
      record ? [{ ...record, id: copies[i]!.id, title: copies[i]!.title, updatedAt: now }] : [],
    )
    await db.documents.bulkAdd(newDocs.map(withFreshRevision))
  })
  return copies
}

export async function deleteItemsForever(ids: string[]): Promise<void> {
  await guardedWrite([db.items, db.documents, db.versions], async () => {
    await db.items.bulkDelete(ids)
    await db.documents.bulkDelete(ids)
    await db.versions.where('documentId').anyOf(ids).delete()
  })
}

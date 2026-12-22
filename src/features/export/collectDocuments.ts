import { db } from '@/storage/db'
import type { DocumentRecord } from '@/features/documents/types'
import {
  isDocumentKind,
  isManuscript,
  type LibraryItem,
  type ManuscriptOptions,
  writingOf,
} from '@/features/library/types'
import { indexItems } from '@/features/library/libraryTree'
import { defaultManuscript } from '@/features/notebooks/notebookTemplates'
import type { PaperLayer } from '@/features/notebooks/pageSettings'

interface ExportDoc {
  item: LibraryItem
  record: DocumentRecord
  /** Paper layers above a handwritten page: notebook, then document defaults. */
  layers: PaperLayer[]
  /** A handwritten note or chapter: pages, no text of its own. */
  handwritten: boolean
}

/** One item id, or several selected in the library (exported in the given order). */
export type ExportTarget = string | readonly string[]

/** The file name for an export of several items: "Chapter 1 and 2 more". */
export function selectionTitle(titles: readonly string[]): string {
  if (titles.length <= 1) return titles[0] ?? 'Untitled'
  return `${titles[0]} and ${titles.length - 1} more`
}

/**
 * The chosen items and their documents in library order. An item inside another chosen
 * item is exported once.
 */
export async function collectDocuments(target: ExportTarget): Promise<{
  /** Title and stable id of the export (the item, or the first of a selection). */
  root: { id: string; title: string }
  docs: ExportDoc[]
  /** Front matter when the whole of a manuscript notebook is exported. */
  manuscript: (ManuscriptOptions & { title: string }) | null
}> {
  const items = await db.items.toArray()
  const index = indexItems(items)
  const ids = typeof target === 'string' ? [target] : [...target]
  const picked = ids
    .map((id) => index.byId.get(id))
    .filter((item): item is LibraryItem => Boolean(item && !item.trashedAt))
  if (!picked.length) throw new Error('Item not found.')
  const pickedIds = new Set(picked.map((item) => item.id))
  const insidePicked = (item: LibraryItem) => {
    let parentId = item.parentId
    const seen = new Set<string>()
    while (parentId && !seen.has(parentId)) {
      if (pickedIds.has(parentId)) return true
      seen.add(parentId)
      parentId = index.byId.get(parentId)?.parentId ?? null
    }
    return false
  }
  const tops = picked.filter((item, i) => !insidePicked(item) && picked.indexOf(item) === i)
  const ordered: LibraryItem[] = []
  const visit = (id: string) => {
    for (const child of index.children.get(id) ?? []) {
      if (child.trashedAt) continue
      ordered.push(child)
      visit(child.id)
    }
  }
  for (const top of tops) {
    if (isDocumentKind(top.kind)) ordered.push(top)
    visit(top.id)
  }
  const notebookOf = (item: LibraryItem): LibraryItem | null => {
    let current: LibraryItem | undefined = item
    while (current) {
      if (current.kind === 'notebook') return current
      current = current.parentId ? index.byId.get(current.parentId) : undefined
    }
    return null
  }
  const docs: ExportDoc[] = []
  for (const item of ordered) {
    if (!isDocumentKind(item.kind)) continue
    const record = await db.documents.get(item.id)
    if (!record) continue
    const parent = item.parentId ? index.byId.get(item.parentId) : undefined
    const owner = parent && (parent.kind === 'note' || parent.kind === 'chapter') ? parent : null
    docs.push({
      item,
      record,
      layers: [notebookOf(item)?.pageDefaults, owner?.pageDefaults],
      handwritten:
        (item.kind === 'note' || item.kind === 'chapter') && writingOf(item) === 'handwritten',
    })
  }
  const single = tops.length === 1 ? tops[0]! : null
  const manuscript =
    single && isManuscript(single)
      ? { ...defaultManuscript, ...single.manuscript, title: single.title }
      : null
  const root = { id: tops[0]!.id, title: selectionTitle(tops.map((item) => item.title)) }
  return { root, docs, manuscript }
}

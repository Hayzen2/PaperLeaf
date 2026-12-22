import type { PageSettings } from '@/features/paper/paper'

/**
 * Notebooks and folders hold other items. Notes, chapters, sections and pages are
 * documents.
 */
export type ItemKind = 'notebook' | 'folder' | 'note' | 'page' | 'chapter' | 'section'

/**
 * `mixed` documents have typed text and full handwritten pages. On a notebook this is the
 * default for new documents.
 */
export type WritingMode = 'typed' | 'handwritten' | 'mixed'

/** How a notebook is organised. A manuscript keeps ordered chapters. */
export type NotebookStructure = 'collection' | 'manuscript'

/** Book-writing options of a manuscript notebook, used by its exports. */
export interface ManuscriptOptions {
  author?: string
  subtitle?: string
  /** Title page before the first chapter. */
  cover: boolean
  /** Contents page after the cover. */
  contents: boolean
  /** Page numbers in PDF exports. */
  pageNumbers: boolean
}

export interface LibraryItem {
  importedFrom?: { id: string; fingerprint: string }
  id: string
  kind: ItemKind
  parentId: string | null
  title: string
  /** Sort position among siblings. */
  order: number
  /**
   * Copy of `order` for visible root items. The storage layer keeps it up to date; do not
   * set it elsewhere.
   */
  rootOrder?: number
  favorite: boolean
  tags: string[]
  createdAt: number
  updatedAt: number
  lastOpenedAt: number | null
  /** Set when moved to Trash; children of a trashed item are hidden with it. */
  trashedAt: number | null
  /** Synthetic sample content shipped with the app. */
  sample?: boolean
  /** Short plain-text preview kept in sync with the document. */
  excerpt?: string
  words?: number
  /** Notebooks only. Missing means a loose collection. */
  structure?: NotebookStructure
  /** Notebooks only: manuscript export options. */
  manuscript?: ManuscriptOptions
  /** For a notebook, the default for new documents. Missing means typed. */
  writing?: WritingMode
  /** Paper for handwritten pages inside this item. Each level overrides the one above it. */
  pageDefaults?: Partial<PageSettings>
  /** Pages only: "ink" pages are full-page handwriting instead of typed text. */
  surface?: 'ink'
  /**
   * Paper settings of one handwritten page. They are stored on the item so page sizes are
   * known before the page loads.
   */
  page?: Partial<PageSettings>
  /**
   * The last operation that changed each field. Undo compares it with its own id, so it
   * notices later changes even if the value was changed back.
   */
  stamps?: Partial<Record<StampedField, string>>
}

/** `place` covers `parentId` and `order`; `trash` covers `trashedAt`. */
export type StampedField = 'favorite' | 'tags' | 'place' | 'trash'

/**
 * Removes fields that only make sense in the database that wrote them. Use it for backups
 * and copied rows.
 */
export function withoutLocalFields<T extends { stamps?: unknown; rootOrder?: unknown }>(
  row: T,
): Omit<T, 'stamps' | 'rootOrder'> {
  if (!('stamps' in row) && !('rootOrder' in row)) return row
  const copy = { ...row }
  delete copy.stamps
  delete copy.rootOrder
  return copy
}

/** Item shapes from earlier versions, read only when data is upgraded. */
export type LegacyItemKind = ItemKind | 'book'
export interface LegacyLibraryItem extends Omit<LibraryItem, 'kind'> {
  kind: LegacyItemKind
  bookMode?: WritingMode
}

export const kindLabels: Record<ItemKind, string> = {
  notebook: 'Notebook',
  folder: 'Folder',
  note: 'Note',
  page: 'Page',
  chapter: 'Chapter',
  section: 'Section',
}

/** Kinds that open in the editor. Chapters are documents that can also hold sections. */
export const documentKinds: readonly ItemKind[] = ['note', 'page', 'chapter', 'section']

export function isDocumentKind(kind: ItemKind): boolean {
  return documentKinds.includes(kind)
}

export function isManuscript(item: Pick<LibraryItem, 'kind' | 'structure'> | null | undefined) {
  return item?.kind === 'notebook' && item.structure === 'manuscript'
}

export function writingOf(item: Pick<LibraryItem, 'writing'> | null | undefined): WritingMode {
  const mode = item?.writing
  return mode === 'handwritten' || mode === 'mixed' ? mode : 'typed'
}

/** Human label for a library item, e.g. "Manuscript" or "Handwritten note". */
export function itemLabel(item: Pick<LibraryItem, 'kind' | 'structure' | 'writing' | 'surface'>) {
  if (isManuscript(item)) return 'Manuscript'
  if (item.kind === 'page' && item.surface === 'ink') return 'Handwritten page'
  if (item.kind === 'note' && item.writing === 'handwritten') return 'Handwritten note'
  if (item.kind === 'note' && item.writing === 'mixed') return 'Mixed note'
  return kindLabels[item.kind]
}

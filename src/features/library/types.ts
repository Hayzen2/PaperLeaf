import type { PageSettings } from '../paper/paper'

/**
 * Library entities. Notes are documents, notebooks are collections (loose or
 * structured as a manuscript) and folders group items. Chapters, sections and
 * pages are documents inside notebooks or notes.
 */
export type ItemKind = 'notebook' | 'folder' | 'note' | 'page' | 'chapter' | 'section'

/**
 * How a document is written. `typed`: rich text with optional handwriting
 * areas. `handwritten`: full pages of notebook paper. `mixed`: typed text plus
 * full handwritten pages. On a notebook it is the default for new documents.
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
   * Copy of `order` on root items outside the Trash, for the root index. The
   * storage layer sets and removes it on every write; nothing else should.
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
  /**
   * Notes and chapters: how this document is written. Notebooks: the default
   * for new documents. Missing means typed.
   */
  writing?: WritingMode
  /**
   * Notebooks, notes and chapters: paper that handwritten pages inside start
   * from. Each level overrides the one above it.
   */
  pageDefaults?: Partial<PageSettings>
  /** Pages only: "ink" pages are full-page handwriting instead of typed text. */
  surface?: 'ink'
  /**
   * Handwritten pages only: settings that override inherited defaults. Kept
   * on the item (not the document) so page sizes are known before any page
   * loads, which keeps the page stack free of layout shifts.
   */
  page?: Partial<PageSettings>
  /**
   * Id of the last operation that changed each stamped field. Undo compares
   * these with its own operation id, so it can tell whether anything changed
   * the field since, even when the value was later changed back. New rows
   * and rows restored from a backup carry none, so they never match an Undo.
   */
  stamps?: Partial<Record<StampedField, string>>
}

/**
 * Fields that Undo can revert: `place` covers `parentId` and `order`, and
 * `trash` covers `trashedAt`.
 */
export type StampedField = 'favorite' | 'tags' | 'place' | 'trash'

/**
 * Removes the fields that only mean something in the database that wrote
 * them: Undo stamps and the root index field. For backups and for rows that
 * are created or re-created from another row.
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

/**
 * Item shapes written by earlier versions: a separate `book` kind with a
 * `bookMode`. Only migration code reads these.
 */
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

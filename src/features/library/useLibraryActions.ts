import { toast } from 'vue-sonner'
import type { JSONContent } from '@tiptap/core'
import { useLibraryStore } from './libraryStore'
import { useWorkspaceStore } from '../workspace/workspaceStore'
import {
  isDocumentKind,
  isManuscript,
  kindLabels,
  writingOf,
  type ItemKind,
  type LibraryItem,
} from './types'
import type { ItemOptions } from './libraryRepository'
import { canContain } from './tree'
import type { Placement } from './bulk'
import { useBulkStore } from './bulkStore'
import { useNotebooks } from '../notebooks/useNotebooks'

/** One "New …" entry for a container: a kind, optionally a handwritten page. */
export interface NewEntry {
  id: string
  kind: ItemKind
  label: string
  surface?: 'ink'
}

export interface CreateOptions extends ItemOptions {
  /** `ink` creates a full handwritten page. */
  surface?: 'ink'
  title?: string
  content?: JSONContent
}

function message(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback
}

/** User-level library actions with feedback, shared by menus, palette and shortcuts. */
export function useLibraryActions() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const notebooks = useNotebooks()

  /**
   * What a "New …" menu entry does: notes and notebooks open the New Note or
   * New Notebook dialog; everything else is created straight away.
   */
  function startCreate(
    kind: ItemKind,
    contextId: string | null = null,
    options: CreateOptions = {},
  ) {
    if (kind === 'note' || kind === 'notebook') {
      workspace.createDialog = { kind, contextId }
      return Promise.resolve(null)
    }
    return createAndOpen(kind, contextId, options)
  }

  /** Opens the settings of an existing notebook (template, writing, paper, manuscript). */
  function editNotebook(id: string) {
    workspace.createDialog = { kind: 'notebook', contextId: null, editId: id }
  }

  /**
   * Creates an item and opens it when it is a document. A note or chapter
   * takes its writing mode from `options`, else from its notebook's default;
   * handwritten ones start with one blank page.
   */
  async function createAndOpen(
    kind: ItemKind,
    contextId: string | null = null,
    options: CreateOptions = {},
  ): Promise<LibraryItem | null> {
    const parentId = library.parentFor(kind, contextId)
    if (parentId === undefined) {
      toast.error(`Can't add a ${kindLabels[kind].toLowerCase()} here`, {
        description:
          kind === 'chapter'
            ? 'Chapters belong to notebooks. Select a notebook first.'
            : kind === 'section'
              ? 'Sections belong to chapters.'
              : 'Choose a different location.',
      })
      return null
    }
    try {
      const parent = library.get(parentId)
      const inkPage =
        kind === 'page' &&
        parentId !== null &&
        (options.surface === 'ink' || notebooks.isHandwrittenDocument(parent))
      if (inkPage) {
        // Insert after the page in context when there is one; inherit its paper.
        const context = library.get(contextId)
        const after =
          context?.parentId === parentId && notebooks.isInkPage(context)
            ? context.id
            : library.children(parentId).filter(notebooks.isInkPage).at(-1)?.id
        const item = await workspace.track(notebooks.createInkPage(parentId, after))
        await workspace.openDocument(item.id)
        return item
      }
      const writing =
        kind === 'note' || kind === 'chapter'
          ? (options.writing ?? notebooks.defaultWriting(parentId))
          : kind === 'notebook'
            ? options.writing
            : undefined
      const page =
        kind === 'chapter' || kind === 'section'
          ? writing === 'handwritten'
            ? undefined
            : { layout: 'paginated' as const }
          : undefined
      const item = await workspace.track(
        library.create(kind, parentId, {
          title: options.title,
          content: options.content,
          page,
          extra: {
            structure: options.structure,
            manuscript: options.manuscript,
            writing: writing && writing !== 'typed' ? writing : undefined,
            pageDefaults: options.pageDefaults,
          },
        }),
      )
      if ((kind === 'note' || kind === 'chapter') && writing === 'handwritten') {
        await notebooks.createInkPage(item.id)
      }
      if (isDocumentKind(kind)) await workspace.openDocument(item.id)
      return item
    } catch (cause) {
      toast.error('Could not create item', { description: message(cause, 'Storage error.') })
      return null
    }
  }

  /** Moves one item to the Trash through the shared checked operation, with Undo. */
  async function trash(id: string) {
    await useBulkStore().trash([id])
  }

  /**
   * Moves several items to the Trash with one confirmation, one transaction
   * and one Undo. Returns whether the operation committed.
   */
  async function trashMany(ids: readonly string[], notShown = 0): Promise<boolean> {
    const result = await useBulkStore().trash(ids, { notShown })
    return result?.status === 'done'
  }

  async function restore(id: string) {
    const item = library.get(id)
    try {
      await library.restore(id)
      toast.success(`Restored “${item?.title ?? 'item'}”`)
    } catch (cause) {
      toast.error('Could not restore', { description: message(cause, 'Storage error.') })
    }
  }

  async function duplicate(id: string) {
    try {
      const copy = await library.duplicate(id)
      if (copy) toast.success(`Created “${copy.title}”`)
    } catch (cause) {
      toast.error('Could not duplicate', { description: message(cause, 'Storage error.') })
    }
  }

  /**
   * Moves one item through the shared checked move. `placement` names the
   * drop position for drag and drop and page reordering.
   */
  async function move(id: string, parentId: string | null, placement?: Placement) {
    await useBulkStore().run({ kind: 'move', destination: parentId, placement }, [id])
  }

  async function rename(id: string, title: string, expected?: string) {
    try {
      await library.rename(id, title, expected)
    } catch (cause) {
      toast.error('Could not rename', { description: message(cause, 'Storage error.') })
    }
  }

  function childKinds(parent: LibraryItem | null): ItemKind[] {
    // Manuscripts list chapters first; everything else leads with notes.
    const order: ItemKind[] = isManuscript(parent)
      ? ['chapter', 'note', 'page', 'section', 'folder', 'notebook']
      : ['note', 'chapter', 'page', 'section', 'folder', 'notebook']
    const handwritten = notebooks.isHandwrittenDocument(parent)
    return order.filter((kind) => {
      if (!canContain(parent?.kind ?? null, kind)) return false
      if (handwritten && kind === 'section') return false
      // Loose pages in a notebook or folder are created as notes instead.
      if (kind === 'page' && (parent?.kind === 'notebook' || parent?.kind === 'folder')) {
        return false
      }
      return true
    })
  }

  /**
   * "New …" entries for a container. What a document offers depends on its
   * own writing mode: handwritten notes and chapters add handwritten pages,
   * mixed ones offer typed and handwritten pages, and any note can gain a
   * handwritten page.
   */
  function newEntries(parent: LibraryItem | null): NewEntry[] {
    const mode = writingOf(parent)
    const entries: NewEntry[] = []
    for (const kind of childKinds(parent)) {
      if (kind === 'page' && parent?.kind === 'note') {
        entries.push({ id: 'page-ink', kind, label: 'Handwritten page', surface: 'ink' })
      } else if (kind === 'page' && mode === 'handwritten') {
        entries.push({ id: 'page-ink', kind, label: 'Page', surface: 'ink' })
      } else if (kind === 'page' && mode === 'mixed') {
        entries.push({ id: 'page', kind, label: 'Typed page' })
        entries.push({ id: 'page-ink', kind, label: 'Handwritten page', surface: 'ink' })
      } else {
        entries.push({ id: kind, kind, label: kindLabels[kind] })
      }
    }
    return entries
  }

  return {
    startCreate,
    editNotebook,
    createAndOpen,
    trash,
    trashMany,
    restore,
    duplicate,
    move,
    rename,
    childKinds,
    newEntries,
  }
}

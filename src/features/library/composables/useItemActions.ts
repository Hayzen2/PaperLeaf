import type { Component } from 'vue'
import {
  Copy,
  FolderInput,
  PanelTopOpen,
  Pencil,
  Plus,
  Star,
  StarOff,
  Tags,
  Trash2,
  ExternalLink,
  Settings2,
  Download,
} from '@lucide/vue'
import { useExport } from '@/features/export/useExport'
import { useBulkStore } from '../bulk/bulkStore'
import { useLibraryActions } from './useLibraryActions'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import { isDocumentKind, isManuscript, type LibraryItem } from '../types'

export interface MenuAction {
  id: string
  label: string
  icon?: Component
  shortcut?: string
  destructive?: boolean
  separatorBefore?: boolean
  run?: () => void
  children?: MenuAction[]
}

/** Builds the action list shared by the context menu and the row "More" menu. */
export function useItemActions(handlers: { rename: (item: LibraryItem) => void }) {
  const bulk = useBulkStore()
  const workspace = useWorkspaceStore()
  const actions = useLibraryActions()
  const runExport = useExport()

  return (item: LibraryItem): MenuAction[] => {
    const list: MenuAction[] = []
    if (isDocumentKind(item.kind)) {
      list.push(
        {
          id: 'open',
          label: 'Open',
          icon: PanelTopOpen,
          run: () => void workspace.openDocument(item.id),
        },
        {
          id: 'open-bg',
          label: 'Open in background tab',
          icon: ExternalLink,
          run: () => void workspace.openDocument(item.id, { background: true }),
        },
      )
    }
    const entries = actions.newEntries(item)
    if (entries.length) {
      list.push({
        id: 'new',
        label: 'New',
        icon: Plus,
        separatorBefore: list.length > 0,
        children: entries.map((entry) => ({
          id: `new-${entry.id}`,
          label: entry.label,
          run: () => void actions.startCreate(entry.kind, item.id, { surface: entry.surface }),
        })),
      })
    }
    if (item.kind === 'notebook') {
      list.push({
        id: 'notebook-settings',
        label: isManuscript(item) ? 'Manuscript settings…' : 'Notebook settings…',
        icon: Settings2,
        run: () => actions.editNotebook(item.id),
      })
    }
    // Export what was chosen: one note or chapter, a folder or a whole notebook.
    list.push({
      id: 'export',
      label: 'Export',
      icon: Download,
      children: [
        { id: 'export-pdf', label: 'PDF…', run: () => void runExport('pdf', item.id) },
        { id: 'export-epub', label: 'EPUB', run: () => void runExport('epub', item.id) },
        { id: 'export-md', label: 'Markdown', run: () => void runExport('markdown', item.id) },
      ],
    })
    list.push(
      {
        id: 'rename',
        label: 'Rename',
        icon: Pencil,
        shortcut: 'F2',
        separatorBefore: true,
        run: () => handlers.rename(item),
      },
      {
        id: 'duplicate',
        label: 'Duplicate',
        icon: Copy,
        run: () => void actions.duplicate(item.id),
      },
      {
        id: 'move',
        label: 'Move to…',
        icon: FolderInput,
        run: () => bulk.openDialog('move', [item.id]),
      },
      {
        id: 'favorite',
        label: item.favorite ? 'Remove from favourites' : 'Add to favourites',
        icon: item.favorite ? StarOff : Star,
        // Writes the value the label names, not the negation of what this tab last saw.
        run: () => void bulk.run({ kind: 'favourite', value: !item.favorite }, [item.id]),
      },
      {
        id: 'tags',
        label: 'Edit tags…',
        icon: Tags,
        run: () => bulk.openDialog('tags', [item.id]),
      },
      {
        id: 'trash',
        label: 'Move to Trash',
        icon: Trash2,
        shortcut: 'Del',
        destructive: true,
        separatorBefore: true,
        run: () => void actions.trash(item.id),
      },
    )
    return list
  }
}

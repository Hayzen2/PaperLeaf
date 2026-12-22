import { computed } from 'vue'
import type { ExportFormat } from '@/features/export/useExport'
import type { Placement } from '../ordering/placement'
import type { TagChange } from './tagChanges'
import { useBulkStore } from './bulkStore'
import { useSelectionStore } from '../selection/selectionStore'

/**
 * Bulk operations for components. All state is in the shared store, so two toolbars cannot
 * start two operations at once.
 */
export function useBulkActions() {
  const bulk = useBulkStore()
  const selection = useSelectionStore()
  const selected = () => selection.orderedIds()

  return {
    /** A move, tag, favourite, Trash or Undo of this tab is running or waiting for confirmation. */
    running: computed(() => bulk.running !== null),
    /** The running operation has taken long enough to show progress. */
    busy: computed(() => bulk.busyVisible),
    busyLabel: computed(() => bulk.running?.label ?? ''),
    exporting: computed(() => bulk.exporting),
    blocked: computed(() => selection.blocked),
    move: (
      destination: string | null,
      ids: readonly string[] = selected(),
      placement?: Placement,
    ) => bulk.run({ kind: 'move', destination, placement }, ids),
    tags: (change: TagChange, ids: readonly string[] = selected()) =>
      bulk.run({ kind: 'tags', change }, ids),
    favourite: (value: boolean, ids: readonly string[] = selected()) =>
      bulk.run({ kind: 'favourite', value }, ids),
    trash: (ids: readonly string[] = selected(), notShown = 0) => bulk.trash(ids, { notShown }),
    exportItems: (format: ExportFormat, ids: readonly string[] = selected()) =>
      bulk.runExport(format, ids),
    undo: (opId: string) => bulk.runUndo(opId, 'all'),
  }
}

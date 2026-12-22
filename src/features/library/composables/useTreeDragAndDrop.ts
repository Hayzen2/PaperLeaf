import { ref } from 'vue'
import { canContain, type FlatRow, moveError } from '../libraryTree'
import type { Placement } from '../ordering/placement'
import { useLibraryStore } from '../state/libraryStore'
import { useLibraryActions } from './useLibraryActions'

type DropZone = 'before' | 'inside' | 'after'

/** Moves library items by dragging tree rows. */
export function useTreeDragAndDrop() {
  const library = useLibraryStore()
  const actions = useLibraryActions()
  const dragId = ref<string | null>(null)
  const drop = ref<{ id: string; zone: DropZone; valid: boolean } | null>(null)

  function onDragStart(event: DragEvent, row: FlatRow) {
    dragId.value = row.item.id
    event.dataTransfer?.setData('application/x-paperleaf-item', row.item.id)
    event.dataTransfer?.setData('text/plain', row.item.title)
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
  }

  function zoneFor(event: DragEvent, row: FlatRow): DropZone {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const y = (event.clientY - rect.top) / rect.height
    const canInside = dragId.value
      ? canContain(row.item.kind, library.get(dragId.value)!.kind)
      : false
    if (canInside && y > 0.28 && y < 0.72) return 'inside'
    return y < 0.5 ? 'before' : 'after'
  }

  function onDragOver(event: DragEvent, row: FlatRow) {
    if (!dragId.value || dragId.value === row.item.id) return
    const zone = zoneFor(event, row)
    const parent = zone === 'inside' ? row.item.id : row.item.parentId
    const valid = !moveError(library.index, dragId.value, parent)
    drop.value = { id: row.item.id, zone, valid }
    if (valid) {
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    }
  }

  async function onDrop(event: DragEvent, row: FlatRow) {
    event.preventDefault()
    const id = dragId.value
    const target = drop.value
    dragId.value = null
    drop.value = null
    if (!id || !target?.valid) return
    await actions.move(...dropPlacement(id, row, target.zone))
  }

  /**
   * Dropping before or after a row names an exact place, so an item can move to
   * the end of the folder it is already in. Dropping onto a folder only appends.
   */
  function dropPlacement(
    id: string,
    row: FlatRow,
    zone: DropZone,
  ): [string, string | null, Placement] {
    if (zone === 'inside') return [id, row.item.id, { kind: 'append' }]
    const parentId = row.item.parentId
    if (zone === 'before') return [id, parentId, { kind: 'before', id: row.item.id }]
    const siblings = library.children(parentId).filter((sibling) => sibling.id !== id)
    const next = siblings[siblings.findIndex((sibling) => sibling.id === row.item.id) + 1]
    return [id, parentId, next ? { kind: 'before', id: next.id } : { kind: 'end' }]
  }

  function onDragLeave(row: FlatRow) {
    if (drop.value?.id === row.item.id) drop.value = null
  }

  function onDragEnd() {
    dragId.value = null
    drop.value = null
  }

  return { dragId, drop, onDragStart, onDragOver, onDragLeave, onDrop, onDragEnd }
}

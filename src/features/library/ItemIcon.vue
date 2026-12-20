<script setup lang="ts">
import { computed } from 'vue'
import {
  BookMarked,
  BookOpen,
  FilePen,
  FileText,
  Files,
  Folder,
  FolderOpen,
  NotebookPen,
  NotebookText,
  ScrollText,
  StickyNote,
} from '@lucide/vue'
import type { ItemKind, LibraryItem } from './types'

/**
 * Icon for a library item. Pass `item` when it is known so manuscripts,
 * handwritten notes and handwritten pages are told apart at a glance.
 */
const props = defineProps<{
  kind: ItemKind
  open?: boolean
  item?: Pick<LibraryItem, 'structure' | 'writing' | 'surface'> | null
}>()
const variant = computed(() => {
  const item = props.item
  if (!item) return null
  if (props.kind === 'notebook' && item.structure === 'manuscript') return 'manuscript'
  if (props.kind === 'page' && item.surface === 'ink') return 'ink'
  if (item.writing === 'handwritten') return 'handwritten'
  if (item.writing === 'mixed') return 'mixed'
  return null
})
const icon = computed(() => {
  switch (props.kind) {
    case 'notebook':
      if (variant.value === 'manuscript') return props.open ? BookOpen : BookMarked
      return variant.value === 'handwritten' ? NotebookPen : NotebookText
    case 'folder':
      return props.open ? FolderOpen : Folder
    case 'chapter':
      return ScrollText
    case 'section':
      return FileText
    case 'page':
      return variant.value === 'ink' ? FilePen : StickyNote
    default:
      return variant.value === 'handwritten'
        ? FilePen
        : variant.value === 'mixed'
          ? Files
          : FileText
  }
})
</script>

<template>
  <component
    :is="icon"
    class="item-icon"
    :data-kind="kind"
    :data-variant="variant ?? undefined"
    aria-hidden="true"
  />
</template>

<style scoped>
.item-icon {
  width: 1rem;
  height: 1rem;
  flex: none;
  color: var(--sidebar-muted);
  stroke-width: 1.75;
}
.item-icon[data-kind='notebook'] {
  color: var(--primary);
}
</style>

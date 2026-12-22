<script setup lang="ts">
import { ArrowDown, ArrowUp, Copy, FilePlus2, MoreHorizontal, Trash2 } from '@lucide/vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

/** Actions for one handwritten page. The page stack moves focus after each action. */
defineProps<{
  number: number
  /** Place of the page among its siblings. */
  position: { index: number; count: number } | null | undefined
}>()
const emit = defineEmits<{ insert: []; duplicate: []; move: [direction: -1 | 1]; remove: [] }>()
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <button type="button" class="ink-page-menu" :aria-label="`Actions for page ${number}`">
        <MoreHorizontal class="size-4" aria-hidden="true" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent
      align="end"
      class="w-48"
      @close-auto-focus="(e: Event) => e.preventDefault()"
    >
      <DropdownMenuItem @select="emit('insert')">
        <FilePlus2 class="size-4" aria-hidden="true" /> Insert page after
      </DropdownMenuItem>
      <DropdownMenuItem @select="emit('duplicate')">
        <Copy class="size-4" aria-hidden="true" /> Duplicate page
      </DropdownMenuItem>
      <DropdownMenuItem :disabled="(position?.index ?? 0) <= 0" @select="emit('move', -1)">
        <ArrowUp class="size-4" aria-hidden="true" /> Move up
      </DropdownMenuItem>
      <DropdownMenuItem
        :disabled="(position?.index ?? 0) >= (position?.count ?? 1) - 1"
        @select="emit('move', 1)"
      >
        <ArrowDown class="size-4" aria-hidden="true" /> Move down
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" @select="emit('remove')">
        <Trash2 class="size-4" aria-hidden="true" /> Delete page
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>

<style scoped>
.ink-page-menu {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: calc(var(--radius) - 2px);
  color: var(--muted-foreground);
}
.ink-page-menu:hover,
.ink-page-menu:focus-visible {
  background: var(--hover);
  color: var(--foreground);
}
@media (pointer: coarse) {
  .ink-page-menu {
    width: 2.25rem;
    height: 1.625rem;
  }
}
</style>

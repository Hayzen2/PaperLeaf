<script setup lang="ts">
import { computed } from 'vue'
import { Home } from '@lucide/vue'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { useLibraryStore } from './libraryStore'
import { useLibraryActions } from './useLibraryActions'
import { ancestors, moveError } from './tree'
import type { LibraryItem } from './types'
import ItemIcon from './ItemIcon.vue'

const props = defineProps<{ item: LibraryItem | null }>()
const open = defineModel<boolean>('open', { required: true })
const library = useLibraryStore()
const actions = useLibraryActions()

/** Valid destinations for the item, with a readable path for each. */
const destinations = computed(() => {
  const item = props.item
  if (!item) return []
  return library.visibleItems
    .filter(
      (target) => target.id !== item.parentId && !moveError(library.index, item.id, target.id),
    )
    .map((target) => ({
      item: target,
      path: ancestors(library.index, target.id)
        .map((a) => a.title)
        .join(' › '),
    }))
    .sort((a, b) => (a.path + a.item.title).localeCompare(b.path + b.item.title))
})
const canRoot = computed(
  () =>
    props.item && props.item.parentId !== null && !moveError(library.index, props.item.id, null),
)

async function choose(parentId: string | null) {
  open.value = false
  if (props.item) await actions.move(props.item.id, parentId)
}
</script>

<template>
  <CommandDialog
    v-model:open="open"
    title="Move to"
    :description="`Choose where to move ${item?.title ?? 'the item'}`"
  >
    <CommandInput placeholder="Search destinations…" />
    <CommandList>
      <CommandEmpty>No valid destination.</CommandEmpty>
      <CommandGroup :heading="`Move “${item?.title ?? ''}” to`">
        <CommandItem v-if="canRoot" value="library root" @select="choose(null)">
          <Home class="size-4" aria-hidden="true" /> Library
        </CommandItem>
        <CommandItem
          v-for="dest in destinations"
          :key="dest.item.id"
          :value="`${dest.path} ${dest.item.title} ${dest.item.id}`"
          @select="choose(dest.item.id)"
        >
          <ItemIcon :kind="dest.item.kind" :item="dest.item" />
          <span class="truncate">{{ dest.item.title }}</span>
          <span v-if="dest.path" class="ml-auto truncate text-2xs text-muted-foreground">{{
            dest.path
          }}</span>
        </CommandItem>
      </CommandGroup>
    </CommandList>
  </CommandDialog>
</template>

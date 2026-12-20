<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { X } from '@lucide/vue'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useLibraryStore } from './libraryStore'
import { normalizeTag } from './tree'
import type { LibraryItem } from './types'

const props = defineProps<{ item: LibraryItem | null }>()
const open = defineModel<boolean>('open', { required: true })
const library = useLibraryStore()
const tags = ref<string[]>([])
const draft = ref('')

watch(
  () => [open.value, props.item] as const,
  ([isOpen, item]) => {
    if (isOpen && item) tags.value = [...item.tags]
    draft.value = ''
  },
)

const suggestions = computed(() =>
  library.tags
    .map((t) => t.tag)
    .filter(
      (tag) =>
        !tags.value.includes(tag) && (!draft.value || tag.includes(normalizeTag(draft.value))),
    )
    .slice(0, 8),
)

function add(value = draft.value) {
  const tag = normalizeTag(value)
  if (tag && !tags.value.includes(tag)) tags.value = [...tags.value, tag]
  draft.value = ''
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Enter' || event.key === ',') {
    event.preventDefault()
    add()
  } else if (event.key === 'Backspace' && !draft.value) {
    tags.value = tags.value.slice(0, -1)
  }
}

async function save() {
  if (draft.value) add()
  if (props.item) await library.setTags(props.item.id, tags.value)
  open.value = false
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Tags</DialogTitle>
        <DialogDescription>Tags for “{{ item?.title }}”. Search with #tag.</DialogDescription>
      </DialogHeader>
      <div class="tag-box" @click="($refs.input as HTMLInputElement)?.focus()">
        <span v-for="tag in tags" :key="tag" class="tag-chip">
          #{{ tag }}
          <button
            type="button"
            :aria-label="`Remove tag ${tag}`"
            @click.stop="tags = tags.filter((t) => t !== tag)"
          >
            <X class="size-3" aria-hidden="true" />
          </button>
        </span>
        <input
          ref="input"
          v-model="draft"
          class="min-w-24 flex-1 bg-transparent text-sm outline-none"
          placeholder="Add a tag"
          aria-label="Add a tag"
          @keydown="onKey"
        />
      </div>
      <div v-if="suggestions.length" class="flex flex-wrap gap-1">
        <button
          v-for="tag in suggestions"
          :key="tag"
          type="button"
          class="tag-suggestion"
          @click="add(tag)"
        >
          #{{ tag }}
        </button>
      </div>
      <DialogFooter>
        <button type="button" class="btn-quiet h-8 px-3" @click="open = false">Cancel</button>
        <button type="button" class="btn-primary h-8 px-3" @click="save">Save tags</button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.tag-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem;
  min-height: 2.5rem;
  padding: 0.3rem 0.4rem;
  border: 1px solid var(--input);
  border-radius: var(--radius);
  background: var(--paper);
  cursor: text;
}
.tag-box:focus-within {
  outline: 2px solid var(--ring);
  outline-offset: -1px;
}
.tag-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  height: 1.5rem;
  padding: 0 0.25rem 0 0.45rem;
  border-radius: 3px;
  background: var(--selected);
  color: var(--primary);
  font-size: 0.75rem;
  font-weight: 500;
}
.tag-chip button {
  display: inline-flex;
  border-radius: 2px;
  padding: 2px;
}
.tag-chip button:hover {
  background: color-mix(in srgb, var(--primary) 15%, transparent);
}
.tag-suggestion {
  height: 1.5rem;
  padding: 0 0.45rem;
  border: 1px solid var(--border);
  border-radius: 3px;
  font-size: 0.75rem;
  color: var(--muted-foreground);
}
.tag-suggestion:hover {
  background: var(--hover);
  color: var(--foreground);
}
</style>

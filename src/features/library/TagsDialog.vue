<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { Check, Minus, X } from '@lucide/vue'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { pluralize } from '@/lib/format'
import { useLibraryStore } from './libraryStore'
import { useSelectionStore } from './selectionStore'
import { useBulkStore } from './bulkStore'
import { tagChangeFrom, tagRows, tagSummary, type TagChoice, type TagRow } from './bulk'
import { normalizeTag } from './tree'
import type { LibraryItem } from './types'

const library = useLibraryStore()
const selection = useSelectionStore()
const bulk = useBulkStore()

const open = computed(() => bulk.dialog?.kind === 'tags')
// Follows the selection while open; the change is applied to the items that
// are selected when the user saves, read again inside the transaction.
// Null while closed.
const liveItems = computed(() => {
  const request = bulk.dialog
  if (request?.kind !== 'tags') return null
  const wanted = request.ids ?? selection.orderedIds()
  return wanted.map((id) => library.get(id)).filter((item): item is LibraryItem => !!item)
})
// Keeps the last items while the dialog animates closed, so its content does not change.
const items = shallowRef<LibraryItem[]>([])
watch(liveItems, (live) => live && (items.value = live), { immediate: true })
/**
 * The user's choice per normalized tag. It is kept apart from the counts so
 * that a reload caused by another tab updates the counts without losing what
 * the user chose.
 */
const choices = shallowRef(new Map<string, TagChoice>())
const draft = ref('')
const inputEl = ref<HTMLInputElement>()

const rows = computed(() => tagRows(tagSummary(items.value), choices.value, items.value.length))
const single = computed(() => (items.value.length === 1 ? items.value[0] : undefined))
const changed = computed(() => [...choices.value.values()].some((choice) => choice !== 'leave'))

const suggestions = computed(() => {
  const listed = new Set(rows.value.filter((row) => row.choice !== 'remove').map((r) => r.tag))
  const typed = normalizeTag(draft.value)
  return library.tags
    .map((entry) => entry.tag)
    .filter((tag) => !listed.has(tag) && (!typed || tag.includes(typed)))
    .slice(0, 8)
})

// Starts fresh on open; nothing is reset on close, so the content stays still while it animates out.
watch(open, (isOpen) => {
  if (!isOpen) return
  choices.value = new Map()
  draft.value = ''
})
// Close when nothing is left to tag, for example when another tab trashed it.
watch(
  () => liveItems.value?.length === 0,
  (empty) => empty && bulk.closeDialog(),
)

function choose(tag: string, choice: TagChoice) {
  const next = new Map(choices.value)
  next.set(tag, choice)
  choices.value = next
}

/** The next state of a row. A change that would do nothing is skipped. */
function nextChoice(row: TagRow): TagChoice {
  const order: TagChoice[] = ['leave', 'add', 'remove']
  for (let step = 1; step <= 3; step++) {
    const choice = order[(order.indexOf(row.choice) + step) % 3]!
    if (choice === 'add' && row.on === row.of) continue
    if (choice === 'remove' && row.on === 0) continue
    return choice
  }
  return row.choice
}

const choiceLabel: Record<TagChoice, string> = {
  leave: 'leave as is',
  add: 'add to all',
  remove: 'remove from all',
}

function rowLabel(row: TagRow) {
  const count = single.value ? (row.on ? 'on this item' : 'new') : `on ${row.on} of ${row.of}`
  return `${row.tag}, ${count}, ${choiceLabel[row.choice]}`
}

function add(value = draft.value) {
  const tag = normalizeTag(value)
  draft.value = ''
  if (tag) choose(tag, 'add')
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Enter' || event.key === ',') {
    event.preventDefault()
    add()
  }
}

function onOpen(value: boolean) {
  if (!value) bulk.closeDialog()
}

async function save() {
  if (draft.value.trim()) add()
  const ids = items.value.map((item) => item.id)
  const change = tagChangeFrom(choices.value)
  bulk.closeDialog()
  if (!change.add.size && !change.remove.size) return
  await bulk.run({ kind: 'tags', change }, ids)
}
</script>

<template>
  <Dialog :open="open" @update:open="onOpen">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Tags</DialogTitle>
        <DialogDescription>
          <template v-if="single">Tags for “{{ single.title }}”. Search with #tag.</template>
          <template v-else>
            Tags for {{ pluralize(items.length, 'item') }}. Tags you leave as is stay unchanged on
            each item.
          </template>
        </DialogDescription>
      </DialogHeader>
      <ul v-if="rows.length" class="tag-rows scroll-stable" role="list" aria-label="Tags">
        <li v-for="row in rows" :key="row.tag">
          <button
            type="button"
            class="tag-row"
            :data-choice="row.choice"
            :aria-label="rowLabel(row)"
            @click="choose(row.tag, nextChoice(row))"
          >
            <span class="tag-state" aria-hidden="true">
              <Check v-if="row.choice === 'add'" class="size-3.5" />
              <X v-else-if="row.choice === 'remove'" class="size-3.5" />
              <Minus v-else-if="row.on && row.on < row.of" class="size-3.5" />
              <Check v-else class="size-3.5 opacity-60" />
            </span>
            <span class="tag-name">#{{ row.tag }}</span>
            <span class="ml-auto shrink-0 text-2xs text-muted-foreground" aria-hidden="true">
              <template v-if="row.choice !== 'leave'">{{ choiceLabel[row.choice] }}</template>
              <template v-else-if="!single">{{ row.on }} of {{ row.of }}</template>
            </span>
          </button>
        </li>
      </ul>
      <p v-else class="text-sm text-muted-foreground">No tags yet.</p>
      <div class="tag-box" @click="inputEl?.focus()">
        <input
          ref="inputEl"
          v-model="draft"
          class="min-w-24 flex-1 bg-transparent text-sm outline-none"
          :placeholder="single ? 'Add a tag' : 'Add a tag to all'"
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
          :aria-label="`Add tag ${tag}`"
          @click="add(tag)"
        >
          #{{ tag }}
        </button>
      </div>
      <DialogFooter>
        <button type="button" class="btn-quiet h-8 px-3" @click="bulk.closeDialog()">Cancel</button>
        <button
          type="button"
          class="btn-primary h-8 px-3"
          :disabled="!changed && !draft.trim()"
          @click="save"
        >
          Save tags
        </button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.tag-rows {
  display: flex;
  flex-direction: column;
  gap: 1px;
  max-height: min(16rem, 45vh);
  overflow-y: auto;
  margin: 0 -0.25rem;
}
.tag-row {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.5rem;
  min-height: 2rem;
  padding: 0 0.5rem;
  border-radius: calc(var(--radius) - 2px);
  font-size: 0.8125rem;
  text-align: left;
}
.tag-row:hover {
  background: var(--hover);
}
.tag-row:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: -2px;
}
.tag-state {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 1.25rem;
  height: 1.25rem;
  border: 1px solid var(--border-strong);
  border-radius: 3px;
  color: var(--muted-foreground);
}
.tag-row[data-choice='add'] .tag-state {
  border-color: var(--primary);
  background: var(--primary);
  color: var(--primary-foreground);
}
.tag-row[data-choice='remove'] .tag-state {
  border-color: var(--destructive);
  color: var(--destructive);
}
.tag-row[data-choice='remove'] .tag-name {
  text-decoration: line-through;
  color: var(--muted-foreground);
}
.tag-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tag-box {
  display: flex;
  align-items: center;
  min-height: 2.25rem;
  padding: 0.3rem 0.5rem;
  border: 1px solid var(--input);
  border-radius: var(--radius);
  background: var(--paper);
  cursor: text;
}
.tag-box:focus-within {
  outline: 2px solid var(--ring);
  outline-offset: -1px;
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
@media (pointer: coarse) {
  .tag-row {
    min-height: 2.5rem;
  }
}
</style>

<script setup lang="ts">
import { LifeBuoy } from '@lucide/vue'
import { formatRelative } from '@/lib/format'
import { useDocumentStore } from '@/features/documents/documentStore'

const documents = useDocumentStore()
async function copy(title: string) {
  await navigator.clipboard.writeText(title)
}
</script>

<template>
  <div
    v-if="documents.recoverable.length"
    class="recovery no-print"
    role="region"
    aria-label="Unsaved work"
  >
    <LifeBuoy class="size-4 shrink-0 text-primary" aria-hidden="true" />
    <div class="max-h-44 overflow-auto">
      <div
        v-for="offer in documents.recoverable"
        :key="offer.id"
        class="flex flex-wrap items-center gap-2"
      >
        <span>{{ offer.title }} · {{ formatRelative(offer.updatedAt) }}</span>
        <span v-if="offer.entry.tabId === 'legacy'">From an earlier version of Paperleaf</span>
        <span v-else-if="!offer.closed">These changes may belong to another open tab.</span>
        <fieldset
          :disabled="documents.resolving.has(offer.entry.documentId)"
          class="flex flex-wrap items-center gap-2"
        >
          <template v-if="offer.state.body">
            <span v-if="offer.state.body === 'conflict'">Conflicting edits</span>
            <span v-if="offer.state.body === 'replaced'">From before the library was replaced</span>
            <span v-if="offer.state.body === 'deleted'">Deleted since</span>
            <button class="btn-primary h-7 px-2" @click="documents.recover(offer.id)">
              {{
                ['deleted', 'replaced'].includes(offer.state.body)
                  ? 'Save as a new note'
                  : offer.state.body === 'conflict'
                    ? 'Review conflict'
                    : 'Recover'
              }}
            </button>
            <button class="btn-quiet" @click="documents.discardRecovery(offer.id)">Discard</button>
          </template>
          <template v-if="offer.state.title">
            <span>Unsaved title “{{ offer.entry.title?.draft }}”</span>
            <template v-if="offer.state.title === 'conflict'">
              <button class="btn-quiet" @click="documents.recover(offer.id, 'title', 'keep-mine')">
                Keep mine
              </button>
              <button class="btn-quiet" @click="documents.recover(offer.id, 'title', 'use-theirs')">
                Use ‘{{ offer.title }}’
              </button>
            </template>
            <button
              v-else-if="offer.state.title === 'clean'"
              class="btn-quiet"
              @click="documents.recover(offer.id, 'title')"
            >
              Recover title
            </button>
            <button v-else class="btn-quiet" @click="copy(offer.entry.title!.draft)">
              Copy title
            </button>
            <button class="btn-quiet" @click="documents.discardRecovery(offer.id, 'title')">
              Discard title
            </button>
          </template>
        </fieldset>
      </div>
    </div>
  </div>
</template>

<style scoped>
.recovery {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  min-height: 2.5rem;
  padding: 0.375rem 0.75rem;
  border-bottom: 1px solid var(--border);
  background: var(--selected);
  font-size: 0.8125rem;
}
@media (max-width: 480px) {
  .recovery {
    flex-wrap: wrap;
  }
}
</style>

<script setup lang="ts">
import { LifeBuoy } from '@lucide/vue'
import { formatRelative } from '@/lib/format'
import { useDocumentStore } from '../documents/documentStore'

const documents = useDocumentStore()
</script>

<template>
  <div
    v-if="documents.recoverable.length"
    class="recovery no-print"
    role="region"
    aria-label="Unsaved work"
  >
    <LifeBuoy class="size-4 shrink-0 text-primary" aria-hidden="true" />
    <p class="min-w-0 flex-1 truncate">
      <template v-if="documents.recoverable.length === 1">
        Unsaved changes to “{{ documents.recoverable[0]!.title || 'Untitled' }}” from
        {{ formatRelative(documents.recoverable[0]!.updatedAt) }} were found.
      </template>
      <template v-else
        >Unsaved changes to {{ documents.recoverable.length }} documents were found.</template
      >
    </p>
    <button
      type="button"
      class="btn-primary h-7 px-2.5"
      @click="[...documents.recoverable].forEach((entry) => documents.recover(entry.id))"
    >
      Recover
    </button>
    <button
      type="button"
      class="btn-quiet h-7 px-2.5"
      @click="[...documents.recoverable].forEach((entry) => documents.discardRecovery(entry.id))"
    >
      Discard
    </button>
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

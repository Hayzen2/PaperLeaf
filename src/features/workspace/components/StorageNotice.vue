<script setup lang="ts">
import { computed, watch } from 'vue'
import { DatabaseZap } from '@lucide/vue'
import { storageNotice } from '@/storage/storageStatus'
import { useDocumentStore } from '@/features/documents/documentStore'

const documents = useDocumentStore()

const messages = {
  'reload-needed':
    'This library was replaced or updated in another tab. Reload before saving again.',
  'older-build-write':
    'An older version of Paperleaf changed this document. Close older tabs to avoid losing changes.',
  'changed-elsewhere':
    'Paperleaf was updated in another tab. Reload this tab to keep working; edits that are not saved yet are kept for recovery.',
  'upgrade-blocked':
    'Your library is being updated. Close or reload other Paperleaf tabs to finish.',
  'newer-version':
    'This library was last opened by a newer version of Paperleaf. Reload to get it; until then, newer settings may not show here.',
} as const

const message = computed(() => (storageNotice.value ? messages[storageNotice.value] : ''))

// The connection is already closed: keep unsaved edits where reload can recover them.
watch(storageNotice, (notice) => {
  if (notice === 'changed-elsewhere' || notice === 'reload-needed') documents.reloadNeeded()
})

function reload() {
  documents.journalPending()
  window.location.reload()
}
</script>

<template>
  <div v-if="storageNotice" class="notice no-print" role="alert">
    <DatabaseZap class="size-4 shrink-0 text-primary" aria-hidden="true" />
    <p class="min-w-0 flex-1">{{ message }}</p>
    <button
      v-if="storageNotice !== 'upgrade-blocked'"
      type="button"
      class="btn-primary h-7 px-2.5"
      @click="reload"
    >
      Reload
    </button>
  </div>
</template>

<style scoped>
.notice {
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
  .notice {
    flex-wrap: wrap;
  }
}
</style>

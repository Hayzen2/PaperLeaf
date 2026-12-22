<script setup lang="ts">
import { ref } from 'vue'
import { useLibraryStore } from '@/features/library/state/libraryStore'

const library = useLibraryStore()
const retrying = ref(false)

function reloadPage() {
  window.location.reload()
}

async function retry() {
  retrying.value = true
  try {
    await library.reload()
  } finally {
    retrying.value = false
  }
}
</script>

<template>
  <section class="storage-error" aria-labelledby="storage-error-title">
    <h1 id="storage-error-title" class="text-base font-semibold">
      Your library could not be opened
    </h1>
    <p class="mt-2 max-w-md text-sm text-muted-foreground">
      Paperleaf keeps your documents in this browser's storage, and the browser refused to open it.
      Nothing has been deleted.
    </p>
    <p v-if="library.error" class="mt-3 max-w-md text-xs text-destructive">
      {{ library.error }}
    </p>
    <ul class="mt-3 max-w-md list-disc pl-5 text-left text-sm text-muted-foreground">
      <li>Private or guest windows may block storage; open Paperleaf in a normal window.</li>
      <li>If the disk is full, free some space, then try again.</li>
      <li>Another Paperleaf tab may be updating the library; close it, then reload.</li>
    </ul>
    <div class="mt-4 flex flex-wrap justify-center gap-2">
      <button type="button" class="btn-primary h-9 px-3" @click="reloadPage">
        Reload Paperleaf
      </button>
      <button type="button" class="btn-quiet h-9 px-3" :disabled="retrying" @click="retry">
        {{ retrying ? 'Trying…' : 'Try again' }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.storage-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  padding: 2rem 1rem;
  text-align: center;
  background: var(--desk);
}
</style>

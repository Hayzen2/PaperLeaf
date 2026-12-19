<script setup lang="ts">
import { defineAsyncComponent, onMounted } from 'vue'
import { useDocumentStore } from '../features/documents/documentStore'

const NoteEditor = defineAsyncComponent(() => import('../features/editor/NoteEditor.vue'))
const store = useDocumentStore()
onMounted(() => store.load())
</script>

<template>
  <header class="app-header">
    <span class="brand">Paperleaf</span>
    <span class="save-status" role="status">{{
      store.status === 'saved'
        ? 'Saved on this device'
        : store.status === 'saving'
          ? 'Saving…'
          : store.status === 'error'
            ? 'Storage error — your changes may be unsaved'
            : 'Loading…'
    }}</span>
  </header>
  <main class="workspace">
    <aside class="sidebar">
      <h2>Notebook</h2>
      <p v-if="store.document" class="current-note">
        {{ store.document.title || 'Untitled note' }}
      </p>
    </aside>
    <section v-if="store.document" class="paper" aria-label="Note editor">
      <input
        class="note-title"
        aria-label="Note title"
        :value="store.document.title"
        @input="store.update({ title: ($event.target as HTMLInputElement).value })"
      />
      <NoteEditor :content="store.document.content" @change="store.update({ content: $event })" />
    </section>
    <section v-else-if="store.status === 'error'" class="paper">
      <p>Local storage could not be opened.</p>
      <button type="button" @click="store.load()">Retry</button>
    </section>
  </main>
</template>

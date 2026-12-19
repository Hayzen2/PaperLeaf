import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import type { JSONContent } from '@tiptap/core'
import type { DocumentRecord } from './types'
import { loadStarterDocument, saveDocument } from './documentRepository'

export const useDocumentStore = defineStore('document', () => {
  const document = shallowRef<DocumentRecord>()
  const status = ref<'loading' | 'saved' | 'saving' | 'error'>('loading')
  let queue = Promise.resolve()
  let revision = 0

  async function load() {
    status.value = 'loading'
    try {
      document.value = await loadStarterDocument()
      status.value = 'saved'
    } catch {
      status.value = 'error'
    }
  }

  function update(patch: { content?: JSONContent; title?: string }) {
    if (!document.value) return
    const snapshot = { ...document.value, ...patch, updatedAt: Date.now() }
    document.value = snapshot
    status.value = 'saving'
    const current = ++revision
    // Serialize writes, allowing updates to continue after a failed write.
    queue = queue
      .catch(() => undefined)
      .then(() => saveDocument(snapshot))
      .then(
        () => {
          if (current === revision) status.value = 'saved'
        },
        () => {
          if (current === revision) status.value = 'error'
        },
      )
  }

  return { document, status, load, update }
})

import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import type { Editor } from '@tiptap/core'
import type { OutlineEntry } from '@/features/documents/documentText'

/** Undo and redo for handwritten pages, which have no text editor. */
export interface HistoryTarget {
  readonly canUndo: boolean
  readonly canRedo: boolean
  undo(): void
  redo(): void
}

/**
 * Lets the status bar, outline and command palette follow the active editor without
 * deep-watching the document.
 */
export const useEditorBridge = defineStore('editorBridge', () => {
  const editor = shallowRef<Editor | null>(null)
  const history = shallowRef<HistoryTarget | null>(null)
  const documentId = ref<string | null>(null)
  const words = ref(0)
  const characters = ref(0)
  const selectionWords = ref(0)
  const pages = ref(1)
  const currentPage = ref(1)
  /** The handwritten page in view in a page stack (for version history). */
  const inkPageId = ref<string | null>(null)
  const outline = shallowRef<OutlineEntry[]>([])
  const activeHeading = ref(-1)

  function attach(id: string, instance: Editor) {
    documentId.value = id
    editor.value = instance
    history.value = null
  }

  /** Attaches a view that has its own undo stack instead of an editor. */
  function attachHistory(id: string, target: HistoryTarget) {
    documentId.value = id
    editor.value = null
    history.value = target
  }

  function detach(id: string) {
    if (documentId.value !== id) return
    editor.value = null
    history.value = null
    documentId.value = null
    inkPageId.value = null
  }

  return {
    editor,
    history,
    documentId,
    words,
    characters,
    selectionWords,
    pages,
    currentPage,
    inkPageId,
    outline,
    activeHeading,
    attach,
    attachHistory,
    detach,
  }
})

/** Lets the status bar and the page panel scroll the active document. */
export const pageNavigator: { scrollToPage: ((page: number) => void) | null } = {
  scrollToPage: null,
}

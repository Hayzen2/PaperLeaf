import type { Editor } from '@tiptap/vue-3'
import type { Ref, ShallowRef } from 'vue'
import { outlineOf } from '@/features/documents/documentText'
import { useEditorBridge } from './editorBridgeStore'

/** Publishes the word count, outline and current heading of the active editor. */
export function useEditorStats({
  editor: editorRef,
  desk,
  pages,
  isActive,
}: {
  editor: ShallowRef<Editor | undefined>
  desk: Ref<HTMLElement | undefined>
  pages: Ref<number>
  isActive: Ref<boolean>
}) {
  const bridge = useEditorBridge()
  let statsTimer: ReturnType<typeof setTimeout> | null = null

  function scheduleStats() {
    if (statsTimer) clearTimeout(statsTimer)
    statsTimer = setTimeout(publishStats, 250)
  }

  function publishStats() {
    const editor = editorRef.value
    if (!editor || editor.isDestroyed || !isActive.value) return
    const storage = editor.storage.characterCount as {
      words: () => number
      characters: () => number
    }
    bridge.words = storage.words()
    bridge.characters = storage.characters()
    const { from, to, empty } = editor.state.selection
    bridge.selectionWords = empty
      ? 0
      : (editor.state.doc.textBetween(from, to, ' ').match(/\S+/g)?.length ?? 0)
    bridge.outline = outlineOf(editor.getJSON())
    bridge.pages = pages.value
    updateActiveHeading()
  }

  function updateActiveHeading() {
    const editor = editorRef.value
    if (!editor || !desk.value) return
    const headings = [...editor.view.dom.querySelectorAll('h1, h2, h3, h4')]
    const top = desk.value.getBoundingClientRect().top + 80
    let active = -1
    headings.forEach((el, i) => {
      if (el.getBoundingClientRect().top <= top) active = i
    })
    bridge.activeHeading = active
  }

  function stopStats() {
    if (statsTimer) clearTimeout(statsTimer)
  }

  return { scheduleStats, updateActiveHeading, stopStats }
}

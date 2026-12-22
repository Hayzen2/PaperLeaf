import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'

export type AssistMode = 'none' | 'spell' | 'complete'

export interface AssistAnchor {
  left: number
  top: number
  bottom: number
}

/** State of the suggestion list, shared by the editor and the popover that shows it. */
export const useAssistStore = defineStore('assist', () => {
  const mode = ref<AssistMode>('none')
  const items = shallowRef<string[]>([])
  const index = ref(0)
  const word = ref('')
  const range = shallowRef<{ from: number; to: number } | null>(null)
  const anchor = shallowRef<AssistAnchor | null>(null)
  const loading = ref(false)
  /** Words ignored for this session ("Ignore all"). */
  const ignored = ref(new Set<string>())
  /** Single occurrences ignored, keyed by "word@position". */
  const ignoredOnce = ref(new Set<string>())
  const status = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const statusMessage = ref<string | null>(null)

  function open(next: {
    mode: AssistMode
    items: string[]
    word: string
    range: { from: number; to: number }
    anchor: AssistAnchor
  }) {
    mode.value = next.mode
    items.value = next.items
    word.value = next.word
    range.value = next.range
    anchor.value = next.anchor
    index.value = 0
  }

  function close() {
    mode.value = 'none'
    items.value = []
    range.value = null
    anchor.value = null
    loading.value = false
  }

  function move(delta: number) {
    const count = items.value.length
    if (!count) return
    index.value = (index.value + delta + count) % count
  }

  function ignoreAll(value: string) {
    ignored.value = new Set(ignored.value).add(value.toLowerCase())
  }

  function ignoreOnce(value: string, from: number) {
    ignoredOnce.value = new Set(ignoredOnce.value).add(`${value}@${from}`)
  }

  return {
    mode,
    items,
    index,
    word,
    range,
    anchor,
    loading,
    ignored,
    ignoredOnce,
    status,
    statusMessage,
    open,
    close,
    move,
    ignoreAll,
    ignoreOnce,
  }
})

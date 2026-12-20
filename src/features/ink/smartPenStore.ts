import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import type { InkStroke } from './types'
import type { RecognitionResult } from '../recognition/types'
import { recognitionService, type EngineChoice } from '../recognition/recognitionService'
import { useModelStore } from '../recognition/modelStore'
import { useSettingsStore } from '../settings/settingsStore'

export type SmartPenStatus = 'idle' | 'recognizing' | 'result' | 'error' | 'unavailable'

/**
 * Smart Pen session: collects strokes written in Smart Pen mode, recognises
 * them off the UI thread and holds the candidate text until the writer
 * confirms. Strokes stay in the document until conversion is confirmed.
 */
export const useSmartPenStore = defineStore('smartPen', () => {
  const status = ref<SmartPenStatus>('idle')
  const blockId = ref<string | null>(null)
  const strokeIds = ref<string[]>([])
  const strokes = shallowRef<InkStroke[]>([])
  const result = shallowRef<RecognitionResult | null>(null)
  const text = ref('')
  const error = ref<string | null>(null)
  let requestSeq = 0

  function resolveEngine(): EngineChoice | null {
    const models = useModelStore()
    if (models.activeId && models.activeId !== 'native') return { modelId: models.activeId }
    if (models.nativeAvailable && models.nativeEnabled) return 'native'
    if (useSettingsStore().settings.allowSimulation) return 'preview'
    return null
  }

  function add(block: string, stroke: InkStroke) {
    if (blockId.value !== block) reset()
    blockId.value = block
    strokeIds.value = [...strokeIds.value, stroke.id]
    strokes.value = [...strokes.value, stroke]
    if (status.value === 'result' || status.value === 'error') status.value = 'idle'
  }

  async function recognize() {
    if (!strokes.value.length) return
    await useModelStore().init()
    const engine = resolveEngine()
    if (!engine) {
      status.value = 'unavailable'
      error.value = null
      return
    }
    const seq = ++requestSeq
    status.value = 'recognizing'
    error.value = null
    try {
      const output = await recognitionService.recognize(engine, strokes.value)
      if (seq !== requestSeq) return
      if (!output.text) {
        status.value = 'error'
        error.value = 'No text was recognised. Try writing larger or more slowly.'
        return
      }
      result.value = output
      text.value = output.text
      status.value = 'result'
    } catch (cause) {
      if (seq !== requestSeq) return
      if (cause instanceof DOMException && cause.name === 'AbortError') return
      status.value = 'error'
      error.value = cause instanceof Error ? cause.message : 'Recognition failed.'
    }
  }

  function cancel() {
    requestSeq++
    recognitionService.cancel()
    if (status.value === 'recognizing') status.value = 'idle'
  }

  function reset() {
    requestSeq++
    status.value = 'idle'
    blockId.value = null
    strokeIds.value = []
    strokes.value = []
    result.value = null
    text.value = ''
    error.value = null
  }

  /** Forgets strokes that were erased or undone. */
  function retain(existing: ReadonlySet<string>) {
    const kept = strokes.value.filter((stroke) => existing.has(stroke.id))
    if (kept.length === strokes.value.length) return
    strokes.value = kept
    strokeIds.value = kept.map((stroke) => stroke.id)
    if (!kept.length) reset()
  }

  return {
    status,
    blockId,
    strokeIds,
    strokes,
    result,
    text,
    error,
    add,
    recognize,
    cancel,
    reset,
    retain,
    resolveEngine,
  }
})

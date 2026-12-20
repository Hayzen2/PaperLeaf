import { encodeStroke } from '../../ink/geometry'
import type { InkStroke } from '../../ink/types'
import type { RecognitionRequest, RecognitionResponse } from '../../../workers/recognitionProtocol'
import type { RecognitionEngine, RecognitionResult } from '../types'

/**
 * Runs recognition in a dedicated worker so pen rendering never waits on it.
 * `kind: 'preview'` is the labelled interface-preview engine; `kind: 'model'`
 * is reserved for an approved, installed model.
 */
export function createWorkerEngine(kind: 'preview' | 'model', modelId?: string): RecognitionEngine {
  const worker = new Worker(new URL('../../../workers/recognition.worker.ts', import.meta.url), {
    type: 'module',
    name: 'paperleaf-recognition',
  })
  let nextId = 1
  const waiting = new Map<number, (response: RecognitionResponse) => void>()
  worker.onmessage = (event: MessageEvent<RecognitionResponse>) => {
    const resolve = waiting.get(event.data.requestId)
    waiting.delete(event.data.requestId)
    resolve?.(event.data)
  }

  return {
    id: kind === 'preview' ? 'preview' : `model:${modelId}`,
    label: kind === 'preview' ? 'Interface preview (simulated)' : (modelId ?? 'Model'),
    simulated: kind === 'preview',
    recognize(strokes: readonly InkStroke[], signal?: AbortSignal): Promise<RecognitionResult> {
      const requestId = nextId++
      const request: RecognitionRequest = {
        type: 'recognize',
        requestId,
        strokes: strokes.map(encodeStroke),
        engine: kind,
        modelId,
      }
      return new Promise((resolve, reject) => {
        const onAbort = () => {
          worker.postMessage({ type: 'cancel', requestId } satisfies RecognitionRequest)
          waiting.delete(requestId)
          reject(new DOMException('Recognition cancelled', 'AbortError'))
        }
        signal?.addEventListener('abort', onAbort, { once: true })
        waiting.set(requestId, (response) => {
          signal?.removeEventListener('abort', onAbort)
          if (response.type === 'result') {
            resolve({
              text: response.text,
              alternatives: response.alternatives,
              engineId: kind,
              simulated: response.simulated,
            })
          } else {
            reject(Object.assign(new Error(response.message), { code: response.code }))
          }
        })
        worker.postMessage(request)
      })
    },
    async dispose() {
      worker.postMessage({ type: 'dispose' } satisfies RecognitionRequest)
      worker.terminate()
      waiting.clear()
    },
  }
}

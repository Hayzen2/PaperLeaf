import type { InkStroke } from '../../ink/types'
import type { RecognitionEngine, RecognitionResult } from '../types'

/**
 * Adapter for the browser Handwriting Recognition API, which recognises on the
 * device where the platform provides it (currently limited to some Chromium
 * platforms). Nothing is sent over the network by this adapter.
 */

interface HwPoint {
  x: number
  y: number
  t: number
}
interface HwStroke {
  addPoint(point: HwPoint): void
}
interface HwDrawing {
  addStroke(stroke: HwStroke): void
  getPrediction(): Promise<{ text: string }[]>
  clear(): void
}
interface HwRecognizer {
  startDrawing(hints: Record<string, unknown>): HwDrawing
  finish(): void
}
interface HandwritingNavigator {
  queryHandwritingRecognizer?: (constraint: { languages: string[] }) => Promise<unknown>
  createHandwritingRecognizer?: (constraint: { languages: string[] }) => Promise<HwRecognizer>
}

declare const HandwritingStroke: { new (): HwStroke } | undefined

export async function isNativeRecognitionAvailable(): Promise<boolean> {
  const nav = navigator as Navigator & HandwritingNavigator
  if (!nav.createHandwritingRecognizer || !nav.queryHandwritingRecognizer) return false
  if (typeof HandwritingStroke === 'undefined') return false
  try {
    return Boolean(await nav.queryHandwritingRecognizer({ languages: ['en'] }))
  } catch {
    return false
  }
}

export async function createNativeEngine(): Promise<RecognitionEngine> {
  const nav = navigator as Navigator & HandwritingNavigator
  if (!nav.createHandwritingRecognizer || typeof HandwritingStroke === 'undefined') {
    throw new Error('Native handwriting recognition is not available in this browser.')
  }
  const recognizer = await nav.createHandwritingRecognizer({ languages: ['en'] })
  return {
    id: 'native',
    label: 'Native recognition',
    async recognize(
      strokes: readonly InkStroke[],
      signal?: AbortSignal,
    ): Promise<RecognitionResult> {
      const drawing = recognizer.startDrawing({
        recognitionType: 'text',
        inputType: 'stylus',
        textContext: '',
        alternatives: 4,
      })
      for (const stroke of strokes) {
        const native = new HandwritingStroke!()
        const t0 = stroke.points[0]?.timestamp ?? 0
        for (const point of stroke.points)
          native.addPoint({ x: point.x, y: point.y, t: point.timestamp - t0 })
        drawing.addStroke(native)
      }
      if (signal?.aborted) throw new DOMException('Recognition cancelled', 'AbortError')
      const predictions = await drawing.getPrediction()
      drawing.clear()
      if (signal?.aborted) throw new DOMException('Recognition cancelled', 'AbortError')
      const texts = predictions.map((p) => p.text.trim()).filter(Boolean)
      return { text: texts[0] ?? '', alternatives: texts.slice(1, 5), engineId: 'native' }
    },
    async dispose() {
      recognizer.finish()
    },
  }
}

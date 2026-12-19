import type { InkStroke } from '../ink/types'

export interface RecognitionResult {
  text: string
  alternatives: string[]
}

export interface RecognitionEngine {
  readonly id: string
  recognize(strokes: readonly InkStroke[], signal?: AbortSignal): Promise<RecognitionResult>
  dispose(): Promise<void>
}

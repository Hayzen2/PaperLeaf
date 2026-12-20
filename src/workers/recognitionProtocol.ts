import type { EncodedStroke } from '../features/ink/types'

/** Messages between the UI thread and the recognition worker. */
export type RecognitionRequest =
  | {
      type: 'recognize'
      requestId: number
      strokes: EncodedStroke[]
      engine: 'preview' | 'model'
      modelId?: string
    }
  | { type: 'cancel'; requestId: number }
  | { type: 'dispose' }

export type RecognitionResponse =
  | {
      type: 'result'
      requestId: number
      text: string
      alternatives: string[]
      simulated: boolean
      /** Size of the normalised line image prepared for a model. */
      prepared: { width: number; height: number }
    }
  | {
      type: 'error'
      requestId: number
      code: 'no-model' | 'empty' | 'cancelled' | 'failed'
      message: string
    }

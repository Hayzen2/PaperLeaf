import type { InkStroke } from '../ink/types'

export interface RecognitionCandidate {
  text: string
  /** Engine-reported confidence 0..1, when the engine provides one. */
  confidence?: number
}

export interface RecognitionResult {
  text: string
  alternatives: string[]
  /** Identifies the engine that produced the result (shown to the user). */
  engineId?: string
  /** True only for the labelled interface-preview engine, never for real recognition. */
  simulated?: boolean
}

export interface RecognitionEngine {
  readonly id: string
  readonly label: string
  /** The interface-preview engine sets this so results are never mistaken for recognition. */
  readonly simulated?: boolean
  recognize(strokes: readonly InkStroke[], signal?: AbortSignal): Promise<RecognitionResult>
  dispose(): Promise<void>
}

export type ModelState =
  | 'unavailable'
  | 'license-restricted'
  | 'not-installed'
  | 'downloading'
  | 'installed'
  | 'loading'
  | 'active'
  | 'failed'

export interface InstalledModelRecord {
  id: string
  version: string
  sha256: string
  bytes: number
  installedAt: number
  /** True when the record was created by the labelled simulation mode. */
  simulated: boolean
}

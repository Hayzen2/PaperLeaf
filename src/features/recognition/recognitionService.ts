import type { InkStroke } from '../ink/types'
import type { RecognitionEngine, RecognitionResult } from './types'
import { createNativeEngine, isNativeRecognitionAvailable } from './engines/nativeEngine'
import { createWorkerEngine } from './engines/workerEngine'

export type EngineChoice = 'native' | 'preview' | { modelId: string }

const IDLE_RELEASE_MS = 60_000

/**
 * Owns the single recognition session. Switching engines disposes the
 * previous one first, so two models are never resident at the same time.
 */
class RecognitionService {
  private engine: RecognitionEngine | null = null
  private engineKey: string | null = null
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private current: AbortController | null = null
  private nativeAvailable: Promise<boolean> | null = null

  checkNative(): Promise<boolean> {
    this.nativeAvailable ??= isNativeRecognitionAvailable()
    return this.nativeAvailable
  }

  get activeKey(): string | null {
    return this.engineKey
  }

  private keyOf(choice: EngineChoice): string {
    return typeof choice === 'string' ? choice : `model:${choice.modelId}`
  }

  private async acquire(choice: EngineChoice): Promise<RecognitionEngine> {
    const key = this.keyOf(choice)
    if (this.engine && this.engineKey === key) return this.engine
    await this.release()
    const engine =
      choice === 'native'
        ? await createNativeEngine()
        : choice === 'preview'
          ? createWorkerEngine('preview')
          : createWorkerEngine('model', choice.modelId)
    this.engine = engine
    this.engineKey = key
    return engine
  }

  /** Recognises strokes, cancelling any older request still in flight. */
  async recognize(choice: EngineChoice, strokes: readonly InkStroke[]): Promise<RecognitionResult> {
    this.current?.abort()
    const controller = new AbortController()
    this.current = controller
    if (this.idleTimer) clearTimeout(this.idleTimer)
    try {
      const engine = await this.acquire(choice)
      const result = await engine.recognize(strokes, controller.signal)
      return { ...result, simulated: result.simulated ?? engine.simulated ?? false }
    } finally {
      if (this.current === controller) this.current = null
      this.idleTimer = setTimeout(() => void this.release(), IDLE_RELEASE_MS)
    }
  }

  cancel() {
    this.current?.abort()
    this.current = null
  }

  async release() {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = null
    const engine = this.engine
    this.engine = null
    this.engineKey = null
    await engine?.dispose().catch(() => undefined)
  }
}

export const recognitionService = new RecognitionService()

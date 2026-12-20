import type { SpellRequest, SpellResponse } from '../../workers/spellProtocol'

type Pending = (response: SpellResponse) => void
type WithoutId<T> = T extends unknown ? Omit<T, 'requestId'> : never

/**
 * Promise wrapper around the spelling worker. The worker (and its dictionary)
 * is created only when a writing-assistance feature is first used.
 */
class SpellClient {
  private worker: Worker | null = null
  private nextId = 1
  private pending = new Map<number, Pending>()
  private ready: Promise<void> | null = null
  failed: string | null = null

  private ensure(customWords: string[]): Promise<void> {
    if (this.ready) return this.ready
    this.worker = new Worker(new URL('../../workers/spell.worker.ts', import.meta.url), {
      type: 'module',
      name: 'paperleaf-spelling',
    })
    this.worker.onmessage = (event: MessageEvent<SpellResponse>) => {
      const resolve = this.pending.get(event.data.requestId)
      this.pending.delete(event.data.requestId)
      resolve?.(event.data)
    }
    // Settings arrays are reactive proxies, which postMessage cannot clone.
    this.ready = this.send({ type: 'init', customWords: [...customWords] }).then((response) => {
      if (response.type === 'error') {
        this.failed = response.message
        throw new Error(response.message)
      }
      this.failed = null
    })
    this.ready.catch(() => {
      this.ready = null
      this.worker?.terminate()
      this.worker = null
    })
    return this.ready
  }

  private send(request: WithoutId<SpellRequest>): Promise<SpellResponse> {
    const requestId = this.nextId++
    return new Promise((resolve) => {
      this.pending.set(requestId, resolve)
      this.worker!.postMessage({ ...request, requestId } as SpellRequest)
    })
  }

  async check(words: string[], customWords: string[]): Promise<string[]> {
    await this.ensure(customWords)
    const response = await this.send({ type: 'check', words })
    return response.type === 'checked' ? response.misspelled : []
  }

  async suggest(word: string, customWords: string[]): Promise<string[]> {
    await this.ensure(customWords)
    const response = await this.send({ type: 'suggest', word })
    return response.type === 'suggestions' ? response.suggestions : []
  }

  async complete(
    prefix: string,
    vocabulary: [string, number][],
    customWords: string[],
  ): Promise<string[]> {
    await this.ensure(customWords)
    const response = await this.send({
      type: 'complete',
      prefix,
      vocabulary: vocabulary.map(([word, count]) => [word, count] as [string, number]),
    })
    return response.type === 'completions' ? response.completions : []
  }

  async add(words: string[]) {
    if (!this.ready) return
    await this.send({ type: 'add', words: [...words] })
  }

  async remove(words: string[]) {
    if (!this.ready) return
    await this.send({ type: 'remove', words: [...words] })
  }

  dispose() {
    this.worker?.terminate()
    this.worker = null
    this.ready = null
    this.pending.clear()
  }
}

export const spellClient = new SpellClient()

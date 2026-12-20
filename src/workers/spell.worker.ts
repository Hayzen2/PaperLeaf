/// <reference lib="webworker" />
import nspell from 'nspell'
import { normalizeApostrophe, rankCompletions, shouldCheck } from '../features/writing/wordRules'
import type { SpellRequest, SpellResponse } from './spellProtocol'

/**
 * Spelling and autocomplete off the UI thread. The Hunspell dictionary
 * (SCOWL-derived, MIT/BSD) is a local static asset fetched from this origin
 * on first use; document text never leaves the device.
 */

type Spell = ReturnType<typeof nspell>
let spell: Spell | null = null
let loading: Promise<Spell> | null = null
let stems: string[] = []
const suggestionCache = new Map<string, string[]>()

function post(message: SpellResponse) {
  ;(self as unknown as DedicatedWorkerGlobalScope).postMessage(message)
}

function load(): Promise<Spell> {
  loading ??= (async () => {
    const base = new URL(`${import.meta.env.BASE_URL}dictionaries/en/`, self.location.origin)
    const [aff, dic] = await Promise.all([
      fetch(new URL('en.aff', base)).then((r) => {
        if (!r.ok) throw new Error('Dictionary could not be loaded.')
        return r.text()
      }),
      fetch(new URL('en.dic', base)).then((r) => {
        if (!r.ok) throw new Error('Dictionary could not be loaded.')
        return r.text()
      }),
    ])
    const instance = nspell(aff, dic)
    // Lower-case alphabetic stems for prefix completion, sorted once.
    const set = new Set<string>()
    for (const line of dic.split('\n').slice(1)) {
      const word = line.split('/')[0]!.trim()
      if (word.length >= 4 && /^[a-z]+$/.test(word)) set.add(word)
    }
    stems = [...set].sort()
    spell = instance
    return instance
  })()
  return loading
}

function isCorrect(instance: Spell, word: string): boolean {
  const normal = normalizeApostrophe(word)
  return instance.correct(normal) || instance.correct(normal.toLowerCase())
}

self.onmessage = async (event: MessageEvent<SpellRequest>) => {
  const message = event.data
  try {
    const instance = spell ?? (await load())
    switch (message.type) {
      case 'init':
        for (const word of message.customWords) instance.add(word)
        post({ type: 'ready', requestId: message.requestId })
        break
      case 'check':
        post({
          type: 'checked',
          requestId: message.requestId,
          misspelled: message.words.filter(
            (word) => shouldCheck(word) && !isCorrect(instance, word),
          ),
        })
        break
      case 'suggest': {
        const key = normalizeApostrophe(message.word)
        let suggestions = suggestionCache.get(key)
        if (!suggestions) {
          suggestions = instance.suggest(key).slice(0, 6)
          suggestionCache.set(key, suggestions)
          if (suggestionCache.size > 500) suggestionCache.clear()
        }
        post({ type: 'suggestions', requestId: message.requestId, word: message.word, suggestions })
        break
      }
      case 'complete':
        post({
          type: 'completions',
          requestId: message.requestId,
          prefix: message.prefix,
          completions: rankCompletions(message.prefix, stems, message.vocabulary),
        })
        break
      case 'add':
        for (const word of message.words) instance.add(word)
        suggestionCache.clear()
        post({ type: 'ok', requestId: message.requestId })
        break
      case 'remove':
        for (const word of message.words) instance.remove(word)
        suggestionCache.clear()
        post({ type: 'ok', requestId: message.requestId })
        break
    }
  } catch (cause) {
    post({
      type: 'error',
      requestId: message.requestId,
      message: cause instanceof Error ? cause.message : 'Spelling service failed.',
    })
  }
}

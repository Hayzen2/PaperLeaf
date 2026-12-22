import type { Editor } from '@tiptap/core'
import { useSettingsStore } from '@/features/settings/settingsStore'
import { useAssistStore } from './assistStore'
import { spellClient } from './spellClient'
import { editDistance, matchCase } from './wordRules'
import { forEachWord, type WritingAssistOptions } from './writingAssist'

const vocabularyCache = new WeakMap<object, [string, number][]>()

function vocabularyOf(editor: Editor): [string, number][] {
  const doc = editor.state.doc
  const cached = vocabularyCache.get(doc)
  if (cached) return cached
  const counts = new Map<string, number>()
  forEachWord(doc, (word) => {
    if (word.length >= 4) counts.set(word, (counts.get(word) ?? 0) + 1)
  })
  const list = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2000)
  vocabularyCache.set(doc, list)
  return list
}

function anchorFor(editor: Editor, pos: number) {
  const coords = editor.view.coordsAtPos(pos)
  return { left: coords.left, top: coords.top, bottom: coords.bottom }
}

export function acceptSuggestion(editor: Editor, value?: string) {
  const assist = useAssistStore()
  const range = assist.range
  const choice = value ?? assist.items[assist.index]
  if (!range || !choice) {
    assist.close()
    return
  }
  const replacement = assist.mode === 'spell' ? matchCase(assist.word, choice) : choice
  editor.chain().focus().insertContentAt(range, replacement).run()
  assist.close()
}

/** Wires the writing-assistance extension to settings, the worker and the popover. */
export function createAssistOptions(): WritingAssistOptions {
  const settings = useSettingsStore()
  const assist = useAssistStore()
  const custom = () => settings.settings.customWords

  return {
    isEnabled: () => ({
      spelling: settings.settings.spelling,
      autocomplete: settings.settings.autocomplete,
      autocorrect: settings.settings.autocorrect,
    }),
    async check(words) {
      assist.status = assist.status === 'ready' ? 'ready' : 'loading'
      try {
        const result = await spellClient.check(words, custom())
        assist.status = 'ready'
        assist.statusMessage = null
        return result
      } catch (cause) {
        assist.status = 'error'
        assist.statusMessage = cause instanceof Error ? cause.message : 'Spelling is unavailable.'
        return []
      }
    },
    isIgnored: (word, from) =>
      assist.ignored.has(word.toLowerCase()) ||
      assist.ignoredOnce.has(`${word}@${from}`) ||
      custom().includes(word),
    async onSpellTarget(editor, target) {
      assist.open({
        mode: 'spell',
        items: [],
        word: target.word,
        range: { from: target.from, to: target.to },
        anchor: anchorFor(editor, target.from),
      })
      assist.loading = true
      const suggestions = await spellClient.suggest(target.word, custom()).catch(() => [])
      if (assist.mode !== 'spell' || assist.word !== target.word) return
      assist.items = suggestions
      assist.loading = false
    },
    async onCompletionRequest(editor, target) {
      if (!target) {
        if (assist.mode === 'complete') assist.close()
        return
      }
      const completions = await spellClient
        .complete(target.prefix, vocabularyOf(editor), custom())
        .catch(() => [])
      // The user may have typed or moved meanwhile, so this answer no longer fits.
      const { from } = editor.state.selection
      if (from !== target.to || assist.mode === 'spell') return
      if (!completions.length) {
        if (assist.mode === 'complete') assist.close()
        return
      }
      assist.open({
        mode: 'complete',
        items: completions.map((word) => matchCase(target.prefix, word)),
        word: target.prefix,
        range: { from: target.from, to: target.to },
        anchor: anchorFor(editor, target.from),
      })
    },
    onKey(editor, key) {
      if (assist.mode === 'none') return false
      if (key === 'Escape') {
        assist.close()
        return true
      }
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        if (!assist.items.length) return false
        assist.move(key === 'ArrowDown' ? 1 : -1)
        return true
      }
      if (!assist.items.length) {
        assist.close()
        return false
      }
      acceptSuggestion(editor)
      return true
    },
    async onAutocorrect(editor, word, from, to) {
      const [misspelled] = await spellClient.check([word], custom()).catch(() => [])
      if (!misspelled) return
      const [best] = await spellClient.suggest(word, custom()).catch(() => [])
      if (!best || editDistance(word.toLowerCase(), best.toLowerCase(), 1) > 1) return
      // Only replace if the word is still exactly where it was.
      if (editor.state.doc.textBetween(from, to) !== word) return
      editor.chain().insertContentAt({ from, to }, matchCase(word, best)).run()
    },
  }
}

import { Extension, type Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { commonTypos, matchCase, shouldCheck } from './wordRules'

export interface WritingAssistOptions {
  isEnabled: () => { spelling: boolean; autocomplete: boolean; autocorrect: boolean }
  check: (words: string[]) => Promise<string[]>
  isIgnored: (word: string, from: number) => boolean
  onSpellTarget: (editor: Editor, target: { word: string; from: number; to: number }) => void
  onCompletionRequest: (
    editor: Editor,
    target: { prefix: string; from: number; to: number } | null,
  ) => void
  /** Returns true when the suggestion list used the key. */
  onKey: (editor: Editor, key: 'ArrowUp' | 'ArrowDown' | 'Tab' | 'Enter' | 'Escape') => boolean
  onAutocorrect: (editor: Editor, word: string, from: number, to: number) => void
}

interface AssistState {
  misspelled: Set<string>
  decorations: DecorationSet
}

export const assistKey = new PluginKey<AssistState>('paperleaf-assist')

const WORD = /[A-Za-z][A-Za-z'’]*[A-Za-z]|[A-Za-z]/g

/** Visits checkable words, skipping code blocks, inline code and links. */
export function forEachWord(doc: PmNode, visit: (word: string, from: number, to: number) => void) {
  doc.descendants((node, pos) => {
    if (node.type.name === 'codeBlock' || node.type.name === 'inkBlock') return false
    if (!node.isText) return true
    if (node.marks.some((mark) => mark.type.name === 'code' || mark.type.name === 'link'))
      return false
    const text = node.text ?? ''
    WORD.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = WORD.exec(text)))
      visit(match[0], pos + match.index, pos + match.index + match[0].length)
    return false
  })
}

function buildDecorations(
  doc: PmNode,
  misspelled: Set<string>,
  isIgnored: (word: string, from: number) => boolean,
  skip: number | null,
): DecorationSet {
  if (!misspelled.size) return DecorationSet.empty
  const decorations: Decoration[] = []
  forEachWord(doc, (word, from, to) => {
    if (!misspelled.has(word) || isIgnored(word, from)) return
    if (skip !== null && skip >= from && skip <= to) return
    decorations.push(
      Decoration.inline(from, to, { class: 'pl-misspelled', 'data-misspelled': word }),
    )
  })
  return DecorationSet.create(doc, decorations)
}

/** Word immediately before the cursor, if the cursor sits at the end of a word. */
function wordBeforeCursor(view: EditorView): { prefix: string; from: number; to: number } | null {
  const { selection } = view.state
  if (!selection.empty) return null
  const $pos = selection.$from
  if ($pos.parent.type.name === 'codeBlock') return null
  if ($pos.marks().some((mark) => mark.type.name === 'code')) return null
  const textBefore = $pos.parent.textBetween(
    Math.max(0, $pos.parentOffset - 40),
    $pos.parentOffset,
    undefined,
    '\uFFFC',
  )
  const match = /[A-Za-z][A-Za-z'’]*$/.exec(textBefore)
  const after = $pos.parent.textBetween(
    $pos.parentOffset,
    Math.min($pos.parent.content.size, $pos.parentOffset + 1),
    undefined,
    '\uFFFC',
  )
  if (!match || /[A-Za-z]/.test(after)) return null
  return { prefix: match[0], from: selection.from - match[0].length, to: selection.from }
}

export const WritingAssist = Extension.create<WritingAssistOptions>({
  name: 'writingAssist',

  addOptions() {
    return {
      isEnabled: () => ({ spelling: false, autocomplete: false, autocorrect: false }),
      check: async () => [],
      isIgnored: () => false,
      onSpellTarget: () => undefined,
      onCompletionRequest: () => undefined,
      onKey: () => false,
      onAutocorrect: () => undefined,
    }
  },

  addKeyboardShortcuts() {
    const keys = ['ArrowUp', 'ArrowDown', 'Tab', 'Enter', 'Escape'] as const
    const map: Record<string, () => boolean> = {}
    for (const key of keys) map[key] = () => this.options.onKey(this.editor, key)
    map['Mod-.'] = () => {
      const { from } = this.editor.state.selection
      let target: { word: string; from: number; to: number } | null = null
      const state = assistKey.getState(this.editor.state)
      forEachWord(this.editor.state.doc, (word, start, end) => {
        if (!target && from >= start && from <= end && state?.misspelled.has(word)) {
          target = { word, from: start, to: end }
        }
      })
      if (!target) return false
      this.options.onSpellTarget(this.editor, target)
      return true
    }
    return map
  },

  addProseMirrorPlugins() {
    const options = this.options
    const editor = this.editor
    let timer: ReturnType<typeof setTimeout> | null = null
    let completionTimer: ReturnType<typeof setTimeout> | null = null
    let generation = 0

    const runCheck = (view: EditorView) => {
      if (!options.isEnabled().spelling) {
        if (assistKey.getState(view.state)?.misspelled.size) {
          view.dispatch(view.state.tr.setMeta(assistKey, { misspelled: new Set<string>() }))
        }
        return
      }
      const words = new Set<string>()
      forEachWord(view.state.doc, (word) => {
        if (shouldCheck(word)) words.add(word)
      })
      const current = ++generation
      void options
        .check([...words])
        .then((misspelled) => {
          if (current !== generation || view.isDestroyed) return
          view.dispatch(view.state.tr.setMeta(assistKey, { misspelled: new Set(misspelled) }))
        })
        .catch(() => undefined)
    }

    return [
      new Plugin<AssistState>({
        key: assistKey,
        state: {
          init: () => ({ misspelled: new Set(), decorations: DecorationSet.empty }),
          apply(tr, value, _old, newState) {
            const meta = tr.getMeta(assistKey) as
              { misspelled?: Set<string>; refresh?: boolean } | undefined
            if (meta) {
              const misspelled = meta.misspelled ?? value.misspelled
              const head = newState.selection.empty ? newState.selection.from : null
              return {
                misspelled,
                decorations: buildDecorations(newState.doc, misspelled, options.isIgnored, head),
              }
            }
            if (tr.docChanged) {
              return { ...value, decorations: value.decorations.map(tr.mapping, tr.doc) }
            }
            return value
          },
        },
        props: {
          decorations: (state) => assistKey.getState(state)?.decorations,
          handleClick(view, pos, event) {
            const target = (event.target as HTMLElement | null)?.closest<HTMLElement>(
              '[data-misspelled]',
            )
            if (!target) return false
            const word = target.dataset.misspelled!
            let found: { word: string; from: number; to: number } | null = null
            forEachWord(view.state.doc, (w, from, to) => {
              if (!found && w === word && pos >= from && pos <= to) found = { word: w, from, to }
            })
            if (found) options.onSpellTarget(editor, found)
            return false
          },
          handleTextInput(view, from, to, text) {
            // Autocorrect when a word is completed with a space or punctuation.
            if (!options.isEnabled().autocorrect || !/^[\s.,;:!?)]$/.test(text)) return false
            const before = wordBeforeCursor(view)
            if (!before || before.to !== from || from !== to) return false
            const fix = commonTypos[before.prefix.toLowerCase()]
            if (fix) {
              const replacement = before.prefix === 'i' ? 'I' : matchCase(before.prefix, fix)
              const tr = view.state.tr.insertText(replacement + text, before.from, to)
              view.dispatch(tr)
              return true
            }
            options.onAutocorrect(editor, before.prefix, before.from, before.to)
            return false
          },
        },
        view(view) {
          timer = setTimeout(() => runCheck(view), 300)
          return {
            update(updatedView, previous) {
              if (!updatedView.state.doc.eq(previous.doc)) {
                if (timer) clearTimeout(timer)
                timer = setTimeout(() => runCheck(updatedView), 450)
                if (options.isEnabled().autocomplete) {
                  if (completionTimer) clearTimeout(completionTimer)
                  completionTimer = setTimeout(() => {
                    if (updatedView.isDestroyed) return
                    const target = wordBeforeCursor(updatedView)
                    options.onCompletionRequest(
                      editor,
                      target && target.prefix.length >= 3 ? target : null,
                    )
                  }, 120)
                }
              } else if (!updatedView.state.selection.eq(previous.selection)) {
                options.onCompletionRequest(editor, null)
              }
            },
            destroy() {
              if (timer) clearTimeout(timer)
              if (completionTimer) clearTimeout(completionTimer)
            },
          }
        },
      }),
    ]
  },
})

/** Forces a spelling recheck, e.g. after the custom dictionary changes. */
export function refreshSpelling(editor: Editor, misspelled?: Set<string>) {
  const state = assistKey.getState(editor.state)
  editor.view.dispatch(
    editor.state.tr.setMeta(assistKey, {
      misspelled: misspelled ?? state?.misspelled ?? new Set(),
    }),
  )
}

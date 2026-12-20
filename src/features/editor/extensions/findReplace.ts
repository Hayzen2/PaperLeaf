import { Extension } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export interface FindOptions {
  caseSensitive: boolean
  wholeWord: boolean
  regex: boolean
}

export interface FindRange {
  from: number
  to: number
}

interface FindState {
  query: string
  options: FindOptions
  matches: FindRange[]
  current: number
  error: string | null
  decorations: DecorationSet
}

export const findKey = new PluginKey<FindState>('paperleaf-find')

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Builds the search expression; returns an error message for invalid regular expressions. */
export function buildPattern(query: string, options: FindOptions): RegExp | string | null {
  if (!query) return null
  try {
    let source = options.regex ? query : escapeRegExp(query)
    if (options.wholeWord) source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`
    const pattern = new RegExp(source, `gu${options.caseSensitive ? '' : 'i'}`)
    if (pattern.test('')) return 'This pattern matches empty text.'
    pattern.lastIndex = 0
    return pattern
  } catch {
    return 'Invalid regular expression.'
  }
}

/** Finds matches within each text block of a document. Pure; unit tested. */
export function findMatches(
  doc: PmNode,
  query: string,
  options: FindOptions,
): FindRange[] | string {
  const pattern = buildPattern(query, options)
  if (pattern === null) return []
  if (typeof pattern === 'string') return pattern
  const out: FindRange[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    // Map flat block text back to document positions, skipping non-text leaves.
    let text = ''
    const offsets: number[] = []
    node.forEach((child, offset) => {
      if (child.isText) {
        for (let i = 0; i < child.text!.length; i++) offsets.push(pos + 1 + offset + i)
        text += child.text
      } else {
        offsets.push(-1)
        text += '\uFFFC'
      }
    })
    pattern.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = pattern.exec(text)) && out.length < 5000) {
      if (!match[0].length) {
        pattern.lastIndex++
        continue
      }
      const start = offsets[match.index]
      const end = offsets[match.index + match[0].length - 1]
      if (start !== undefined && end !== undefined && start >= 0 && end >= 0) {
        out.push({ from: start, to: end + 1 })
      }
    }
    return false
  })
  return out
}

function decorate(doc: PmNode, matches: FindRange[], current: number): DecorationSet {
  if (!matches.length) return DecorationSet.empty
  return DecorationSet.create(
    doc,
    matches.map((range, i) =>
      Decoration.inline(range.from, range.to, {
        class: i === current ? 'pl-find-match pl-find-current' : 'pl-find-match',
      }),
    ),
  )
}

function compute(doc: PmNode, query: string, options: FindOptions, current: number): FindState {
  const result = findMatches(doc, query, options)
  const matches = typeof result === 'string' ? [] : result
  const index = matches.length ? Math.min(Math.max(current, 0), matches.length - 1) : -1
  return {
    query,
    options,
    matches,
    current: index,
    error: typeof result === 'string' ? result : null,
    decorations: decorate(doc, matches, index),
  }
}

const defaultOptions: FindOptions = { caseSensitive: false, wholeWord: false, regex: false }

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    findReplace: {
      setFindQuery: (query: string, options?: Partial<FindOptions>) => ReturnType
      findNext: () => ReturnType
      findPrevious: () => ReturnType
      replaceCurrent: (replacement: string) => ReturnType
      replaceAll: (replacement: string) => ReturnType
      clearFind: () => ReturnType
    }
  }
}

function moveTo(state: EditorState, tr: Transaction, findState: FindState, index: number) {
  const range = findState.matches[index]
  if (!range) return tr
  tr.setMeta(findKey, { current: index })
  tr.setSelection(TextSelection.create(state.doc, range.from, range.to))
  tr.scrollIntoView()
  return tr
}

export const FindReplace = Extension.create({
  name: 'findReplace',

  addCommands() {
    return {
      setFindQuery:
        (query, options) =>
        ({ tr, dispatch, state }) => {
          const previous = findKey.getState(state)
          const merged = { ...(previous?.options ?? defaultOptions), ...options }
          if (dispatch) {
            // Start from the match at or after the cursor.
            const next = compute(state.doc, query, merged, 0)
            const head = state.selection.from
            const first = next.matches.findIndex((range) => range.from >= head)
            tr.setMeta(findKey, { query, options: merged, current: first < 0 ? 0 : first })
            dispatch(tr)
          }
          return true
        },
      findNext:
        () =>
        ({ state, tr, dispatch }) => {
          const current = findKey.getState(state)
          if (!current?.matches.length) return false
          if (dispatch)
            dispatch(moveTo(state, tr, current, (current.current + 1) % current.matches.length))
          return true
        },
      findPrevious:
        () =>
        ({ state, tr, dispatch }) => {
          const current = findKey.getState(state)
          if (!current?.matches.length) return false
          const index = (current.current - 1 + current.matches.length) % current.matches.length
          if (dispatch) dispatch(moveTo(state, tr, current, index))
          return true
        },
      replaceCurrent:
        (replacement) =>
        ({ state, tr, dispatch }) => {
          const current = findKey.getState(state)
          const range = current?.matches[current.current]
          if (!current || !range) return false
          if (dispatch) {
            tr.insertText(replacement, range.from, range.to)
            tr.setMeta(findKey, { current: current.current })
            dispatch(tr)
          }
          return true
        },
      replaceAll:
        (replacement) =>
        ({ state, tr, dispatch }) => {
          const current = findKey.getState(state)
          if (!current?.matches.length) return false
          if (dispatch) {
            // Replace from the end so earlier positions stay valid.
            for (const range of [...current.matches].reverse()) {
              tr.insertText(replacement, range.from, range.to)
            }
            dispatch(tr)
          }
          return true
        },
      clearFind:
        () =>
        ({ tr, dispatch }) => {
          if (dispatch) dispatch(tr.setMeta(findKey, { query: '' }))
          return true
        },
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findKey,
        state: {
          init: () => ({
            query: '',
            options: defaultOptions,
            matches: [],
            current: -1,
            error: null,
            decorations: DecorationSet.empty,
          }),
          apply(tr, value, _old, newState) {
            const meta = tr.getMeta(findKey) as
              { query?: string; options?: FindOptions; current?: number } | undefined
            if (meta) {
              return compute(
                newState.doc,
                meta.query ?? value.query,
                meta.options ?? value.options,
                meta.current ?? value.current,
              )
            }
            if (tr.docChanged && value.query) {
              return compute(newState.doc, value.query, value.options, value.current)
            }
            return value
          },
        },
        props: {
          decorations: (state) => findKey.getState(state)?.decorations,
        },
      }),
    ]
  },
})

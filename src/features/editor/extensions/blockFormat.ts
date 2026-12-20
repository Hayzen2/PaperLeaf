import { Extension } from '@tiptap/core'

const MAX_INDENT = 6

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    blockFormat: {
      indent: () => ReturnType
      outdent: () => ReturnType
      setBlockLineHeight: (value: number | null) => ReturnType
    }
  }
}

/**
 * Paragraph-level indentation and line spacing, plus the attribute that marks
 * text produced by a Smart Pen conversion (so it can be undone later).
 */
export const BlockFormat = Extension.create({
  name: 'blockFormat',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          indent: {
            default: 0,
            parseHTML: (el) => Number(el.getAttribute('data-indent')) || 0,
            renderHTML: (attrs) =>
              attrs.indent
                ? { 'data-indent': attrs.indent, style: `margin-left: ${attrs.indent * 2}em` }
                : {},
          },
          lineHeight: {
            default: null,
            parseHTML: (el) => el.style.lineHeight || null,
            renderHTML: (attrs) =>
              attrs.lineHeight ? { style: `line-height: ${attrs.lineHeight}` } : {},
          },
        },
      },
      {
        types: ['paragraph'],
        attributes: {
          conversionId: {
            default: null,
            parseHTML: (el) => el.getAttribute('data-conversion-id'),
            renderHTML: (attrs) =>
              attrs.conversionId ? { 'data-conversion-id': attrs.conversionId } : {},
          },
        },
      },
    ]
  },

  addCommands() {
    const change =
      (delta: number) =>
      () =>
      ({ tr, state, dispatch }: import('@tiptap/core').CommandProps) => {
        // Lists use sink/lift instead of indentation.
        if (state.selection.$from.node(-1)?.type.name.match(/listItem|taskItem/)) return false
        let changed = false
        state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
          if (node.type.name !== 'paragraph' && node.type.name !== 'heading') return true
          const current = Number(node.attrs.indent) || 0
          const next = Math.min(MAX_INDENT, Math.max(0, current + delta))
          if (next !== current) {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: next })
            changed = true
          }
          return false
        })
        if (changed && dispatch) dispatch(tr)
        return changed
      }
    return {
      indent: change(1),
      outdent: change(-1),
      setBlockLineHeight:
        (value) =>
        ({ tr, state, dispatch }) => {
          state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
            if (node.type.name !== 'paragraph' && node.type.name !== 'heading') return true
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, lineHeight: value })
            return false
          })
          if (dispatch) dispatch(tr)
          return true
        },
    }
  },

  addKeyboardShortcuts() {
    return {
      'Mod-]': () => this.editor.commands.indent(),
      'Mod-[': () => this.editor.commands.outdent(),
    }
  },
})

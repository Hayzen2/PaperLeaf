import { Node, mergeAttributes } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import InkBlockView from '../../ink/InkBlockView.vue'

/**
 * Handwriting area inside a document. Strokes are stored as compact editable
 * vectors in node attributes, so typed text, code, images and ink coexist and
 * undo/redo covers ink through the editor history.
 */
export const InkBlock = Node.create({
  name: 'inkBlock',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      id: { default: null },
      height: { default: 360 },
      strokes: { default: [] },
      conversions: { default: [] },
      /**
       * Notebook paper (template, spacing, line style, margin rule). Null on
       * areas saved before paper existed, which keep their blank look.
       */
      paper: { default: null, rendered: false },
    }
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="ink-block"]',
        getAttrs: (el) => {
          try {
            return {
              id: el.getAttribute('data-id'),
              height: Number(el.getAttribute('data-height')) || 360,
              strokes: JSON.parse(el.getAttribute('data-strokes') || '[]'),
              paper: JSON.parse(el.getAttribute('data-paper') || 'null'),
            }
          } catch {
            return { strokes: [] }
          }
        },
      },
    ]
  },

  renderHTML({ HTMLAttributes, node }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'ink-block',
        'data-id': node.attrs.id,
        'data-height': node.attrs.height,
        ...(node.attrs.paper ? { 'data-paper': JSON.stringify(node.attrs.paper) } : {}),
      }),
    ]
  },

  addNodeView() {
    return VueNodeViewRenderer(InkBlockView)
  },
})

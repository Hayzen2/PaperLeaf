import { Node, mergeAttributes } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import InkBlockView from '@/features/ink/components/InkBlockView.vue'

/**
 * Handwriting area inside a document. Strokes are stored in the node, so the editor's undo
 * and redo cover them.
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
      /** Areas from an older app version have no paper and stay blank. */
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

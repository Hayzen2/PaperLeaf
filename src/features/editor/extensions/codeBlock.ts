import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import CodeBlockView from '../components/CodeBlockView.vue'
import { lowlight } from '../languages'

export interface CodeBlockDefaults {
  lineNumbers: boolean
  wrap: boolean
}

/**
 * Code block with lazy syntax highlighting, line numbers, wrapping and
 * collapse. Spellcheck and autocorrect are disabled inside code.
 */
export function createCodeBlock(defaults: CodeBlockDefaults) {
  return CodeBlockLowlight.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        lineNumbers: {
          default: defaults.lineNumbers,
          parseHTML: (el) => el.getAttribute('data-line-numbers') !== 'false',
          renderHTML: (attrs) => ({ 'data-line-numbers': String(attrs.lineNumbers) }),
        },
        wrap: {
          default: defaults.wrap,
          parseHTML: (el) => el.getAttribute('data-wrap') === 'true',
          renderHTML: (attrs) => ({ 'data-wrap': String(attrs.wrap) }),
        },
        collapsed: {
          default: false,
          rendered: false,
        },
      }
    },
    addNodeView() {
      return VueNodeViewRenderer(CodeBlockView)
    },
  }).configure({
    lowlight,
    defaultLanguage: 'plaintext',
    enableTabIndentation: true,
    tabSize: 2,
    HTMLAttributes: { spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off' },
  })
}

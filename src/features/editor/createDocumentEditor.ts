import type { JSONContent } from '@tiptap/core'
import { Editor } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import { TextStyle, Color, FontFamily, FontSize } from '@tiptap/extension-text-style'
import TextAlign from '@tiptap/extension-text-align'
import Highlight from '@tiptap/extension-highlight'
import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { CharacterCount, Placeholder } from '@tiptap/extensions'
import { useSettingsStore } from '@/features/settings/settingsStore'
import { createAssistOptions } from '@/features/writing/assistOptions'
import { WritingAssist } from '@/features/writing/writingAssist'
import { BlockFormat } from './extensions/blockFormat'
import { createCodeBlock } from './extensions/codeBlock'
import { FindReplace } from './extensions/findReplace'
import { InkBlock } from './extensions/inkBlock'
import { ensureFont } from './fonts'
import { ensureLanguage, languagesIn } from './languages'

/** Creates the text editor with everything a document may contain. */
export async function createDocumentEditor(
  content: JSONContent,
  on: { edited: () => void; selectionChanged: () => void },
) {
  const settings = useSettingsStore()
  // Highlighting for the languages in this document must be ready before the first paint.
  await Promise.all(languagesIn(content).map((lang) => ensureLanguage(lang)))
  void ensureFont(settings.settings.defaultFont)
  return new Editor({
    content,
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
        undoRedo: { depth: 300 },
      }),
      TextStyle,
      Color,
      FontFamily,
      FontSize,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Highlight,
      Image.configure({ allowBase64: true }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: true } }),
      CharacterCount,
      Placeholder.configure({
        placeholder: ({ node }) => (node.type.name === 'heading' ? 'Heading' : 'Start writing…'),
        showOnlyCurrent: true,
      }),
      createCodeBlock({
        lineNumbers: settings.settings.codeLineNumbers,
        wrap: settings.settings.codeWrap,
      }),
      FindReplace,
      BlockFormat,
      InkBlock,
      WritingAssist.configure(createAssistOptions()),
    ],
    editorProps: {
      attributes: {
        'aria-label': 'Document content',
        role: 'textbox',
        'aria-multiline': 'true',
        // The app checks spelling itself; the browser's check would underline words twice.
        spellcheck: 'false',
        lang: 'en',
        class: 'tiptap',
      },
    },
    onUpdate: ({ transaction }) => {
      // Plugins may change the document after a selection change, for example by adding a
      // last paragraph. That is not an edit by the user.
      if (transaction.docChanged) on.edited()
    },
    onSelectionUpdate: on.selectionChanged,
  })
}

<script setup lang="ts">
import { EditorContent, useEditor } from '@tiptap/vue-3'
import type { JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { createLowlight } from 'lowlight'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import java from 'highlight.js/lib/languages/java'
import python from 'highlight.js/lib/languages/python'
import css from 'highlight.js/lib/languages/css'
import json from 'highlight.js/lib/languages/json'

const props = defineProps<{ content: JSONContent }>()
const emit = defineEmits<{ change: [content: JSONContent] }>()
const lowlight = createLowlight({ javascript, typescript, java, python, css, json })

const editor = useEditor({
  content: props.content,
  extensions: [
    StarterKit.configure({ codeBlock: false }),
    CodeBlockLowlight.configure({
      lowlight,
      defaultLanguage: 'javascript',
      HTMLAttributes: { spellcheck: 'false' },
    }),
  ],
  editorProps: {
    attributes: {
      'aria-label': 'Note content',
      role: 'textbox',
      'aria-multiline': 'true',
      spellcheck: 'true',
      lang: 'en',
    },
  },
  onUpdate: ({ editor }) => emit('change', editor.getJSON()),
})
</script>

<template>
  <div v-if="editor">
    <div class="toolbar" role="group" aria-label="Text formatting">
      <button
        type="button"
        :aria-pressed="editor.isActive('bold')"
        @click="editor.chain().focus().toggleBold().run()"
      >
        Bold
      </button>
      <button
        type="button"
        :aria-pressed="editor.isActive('italic')"
        @click="editor.chain().focus().toggleItalic().run()"
      >
        Italic
      </button>
      <button
        type="button"
        :aria-pressed="editor.isActive('heading', { level: 2 })"
        @click="editor.chain().focus().toggleHeading({ level: 2 }).run()"
      >
        Heading
      </button>
      <button
        type="button"
        :aria-pressed="editor.isActive('bulletList')"
        @click="editor.chain().focus().toggleBulletList().run()"
      >
        List
      </button>
      <button
        type="button"
        :aria-pressed="editor.isActive('codeBlock')"
        @click="editor.chain().focus().toggleCodeBlock().run()"
      >
        Code block
      </button>
    </div>
    <EditorContent :editor="editor" />
  </div>
</template>

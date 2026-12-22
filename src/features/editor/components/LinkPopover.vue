<script setup lang="ts">
import type { Editor } from '@tiptap/core'
import { Link2 } from '@lucide/vue'
import { computed, ref } from 'vue'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

/** Adds, changes or removes the link at the cursor. */
const props = defineProps<{ editor: Editor }>()
const e = computed(() => props.editor)

const linkOpen = ref(false)
const linkUrl = ref('')
function openLink() {
  linkUrl.value = (e.value.getAttributes('link').href as string | undefined) ?? ''
}
function applyLink() {
  const url = linkUrl.value.trim()
  linkOpen.value = false
  if (!url) {
    e.value.chain().focus().extendMarkRange('link').unsetLink().run()
    return
  }
  const href = /^(https?:|mailto:|#|\/)/i.test(url) ? url : `https://${url}`
  if (e.value.state.selection.empty && !e.value.isActive('link')) {
    e.value
      .chain()
      .focus()
      .insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href } }] })
      .run()
  } else {
    e.value.chain().focus().extendMarkRange('link').setLink({ href }).run()
  }
}
</script>

<template>
  <Popover v-model:open="linkOpen" @update:open="$event && openLink()">
    <PopoverTrigger as-child>
      <button
        type="button"
        class="toolbar-icon"
        aria-label="Link"
        :aria-pressed="e.isActive('link')"
      >
        <Link2 class="size-4" aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverContent class="w-72 p-2" align="start">
      <form class="flex gap-1.5" @submit.prevent="applyLink">
        <label class="sr-only" for="link-url">Link address</label>
        <input
          id="link-url"
          v-model="linkUrl"
          class="field h-8 flex-1"
          placeholder="https://example.com"
          autocomplete="off"
          spellcheck="false"
        />
        <button type="submit" class="btn-primary h-8 px-2.5">
          {{ linkUrl ? 'Apply' : 'Remove' }}
        </button>
      </form>
      <p class="mt-1.5 text-2xs text-muted-foreground">
        Links are stored with the document; nothing is fetched.
      </p>
    </PopoverContent>
  </Popover>
</template>

<style scoped src="./toolbarControls.css"></style>

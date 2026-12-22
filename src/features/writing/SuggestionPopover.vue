<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { BookPlus, EyeOff, Loader2 } from '@lucide/vue'
import type { Editor } from '@tiptap/core'
import { pluralize } from '@/lib/format'
import { useSettingsStore } from '@/features/settings/settingsStore'
import { useAssistStore } from './assistStore'
import { acceptSuggestion } from './assistOptions'
import { spellClient } from './spellClient'
import { refreshSpelling } from './writingAssist'

const props = defineProps<{ editor: Editor }>()
const assist = useAssistStore()
const settings = useSettingsStore()

const style = computed(() => {
  const anchor = assist.anchor
  if (!anchor) return {}
  const width = 240
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8))
  const below = anchor.bottom + 6
  const openUp = below + 220 > window.innerHeight
  return openUp
    ? { left: `${left}px`, bottom: `${window.innerHeight - anchor.top + 6}px` }
    : { left: `${left}px`, top: `${below}px` }
})

function ignoreOnce() {
  if (assist.range) assist.ignoreOnce(assist.word, assist.range.from)
  assist.close()
  refreshSpelling(props.editor)
}
function ignoreAll() {
  assist.ignoreAll(assist.word)
  assist.close()
  refreshSpelling(props.editor)
}
async function addToDictionary() {
  const word = assist.word
  settings.addCustomWord(word)
  assist.close()
  await spellClient.add([word]).catch(() => undefined)
  refreshSpelling(props.editor)
}

let scrollFrame = 0
/** Keeps the popover attached to its word while the page scrolls. */
function onScroll() {
  if (assist.mode === 'none' || scrollFrame) return
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0
    const range = assist.range
    if (assist.mode === 'none' || !range || props.editor.isDestroyed) return
    try {
      const coords = props.editor.view.coordsAtPos(range.from)
      const outside = coords.bottom < 0 || coords.top > window.innerHeight
      if (outside) assist.close()
      else assist.anchor = { left: coords.left, top: coords.top, bottom: coords.bottom }
    } catch {
      assist.close()
    }
  })
}
onMounted(() => window.addEventListener('scroll', onScroll, true))
onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll, true)
  cancelAnimationFrame(scrollFrame)
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="assist.mode !== 'none' && assist.anchor"
      class="assist-popover"
      :style="style"
      @mousedown.prevent
    >
      <p v-if="assist.mode === 'spell'" class="assist-head">
        <span class="font-medium">{{ assist.word }}</span>
        <span class="text-muted-foreground">· not in dictionary</span>
      </p>
      <div v-if="assist.loading" class="assist-empty">
        <Loader2 class="size-3.5 animate-spin" aria-hidden="true" /> Finding suggestions…
      </div>
      <div v-else-if="!assist.items.length && assist.mode === 'spell'" class="assist-empty">
        No suggestions
      </div>
      <div
        v-if="assist.items.length"
        role="listbox"
        :aria-label="
          assist.mode === 'spell' ? `Spelling suggestions for ${assist.word}` : 'Word suggestions'
        "
      >
        <div
          v-for="(item, i) in assist.items"
          :key="item"
          role="option"
          class="assist-item"
          :aria-selected="i === assist.index"
          @click="acceptSuggestion(editor, item)"
          @mouseenter="assist.index = i"
        >
          <span>{{ item }}</span>
          <kbd v-if="i === assist.index" class="assist-kbd" aria-hidden="true">Tab</kbd>
        </div>
      </div>
      <div v-if="assist.mode === 'spell'" class="assist-actions">
        <button type="button" tabindex="-1" @click="ignoreOnce">
          <EyeOff class="size-3.5" aria-hidden="true" /> Ignore
        </button>
        <button type="button" tabindex="-1" @click="ignoreAll">Ignore all</button>
        <button type="button" tabindex="-1" @click="addToDictionary">
          <BookPlus class="size-3.5" aria-hidden="true" /> Add to dictionary
        </button>
      </div>
      <p class="sr-only" aria-live="polite">
        {{
          assist.items.length
            ? `${pluralize(assist.items.length, 'suggestion')}. ${assist.items[assist.index]} selected. Press Tab or Enter to accept, Escape to dismiss.`
            : ''
        }}
      </p>
    </div>
  </Teleport>
</template>

<style scoped>
.assist-popover {
  position: fixed;
  z-index: 70;
  width: 15rem;
  padding: 0.25rem;
  background: var(--popover);
  color: var(--popover-foreground);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  box-shadow: 0 8px 20px -10px rgb(33 30 33 / 0.35);
  font: 400 0.8125rem/1.3 var(--font-ui);
  animation: assist-in var(--dur-fast) var(--ease-out);
}
@keyframes assist-in {
  from {
    opacity: 0;
    transform: translateY(-2px);
  }
}
.assist-head {
  margin: 0;
  padding: 0.35rem 0.5rem 0.4rem;
  border-bottom: 1px solid var(--border);
  margin-bottom: 0.25rem;
}
.assist-item {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  height: 1.875rem;
  padding: 0 0.5rem;
  border-radius: calc(var(--radius) - 2px);
  text-align: left;
  cursor: pointer;
}
.assist-item[aria-selected='true'] {
  background: var(--selected);
}
.assist-kbd {
  font: 500 0.625rem var(--font-ui);
  color: var(--muted-foreground);
  border: 1px solid var(--border);
  border-radius: 3px;
  padding: 0 4px;
}
.assist-empty {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.4rem 0.5rem;
  color: var(--muted-foreground);
}
.assist-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  border-top: 1px solid var(--border);
  margin-top: 0.25rem;
  padding-top: 0.25rem;
}
.assist-actions button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 1.75rem;
  padding: 0 0.45rem;
  border-radius: calc(var(--radius) - 2px);
  font-size: 0.75rem;
  color: var(--muted-foreground);
}
.assist-actions button:hover {
  background: var(--hover);
  color: var(--foreground);
}
</style>

<script setup lang="ts">
import type { Editor } from '@tiptap/core'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { ArrowDown, ArrowUp, CaseSensitive, Regex, Replace, WholeWord, X } from '@lucide/vue'
import ToolButton from '@/components/app/ToolButton.vue'
import { findKey } from '../extensions/findReplace'

const props = defineProps<{ editor: Editor }>()
const emit = defineEmits<{ close: [] }>()

const query = ref('')
const replacement = ref('')
const showReplace = ref(false)
const caseSensitive = ref(false)
const wholeWord = ref(false)
const regex = ref(false)
const input = ref<HTMLInputElement>()

const state = computed(() => findKey.getState(props.editor.state))
const count = computed(() => state.value?.matches.length ?? 0)
const current = computed(() => (count.value ? (state.value?.current ?? 0) + 1 : 0))
const error = computed(() => state.value?.error ?? null)

function update() {
  props.editor.commands.setFindQuery(query.value, {
    caseSensitive: caseSensitive.value,
    wholeWord: wholeWord.value,
    regex: regex.value,
  })
}

watch([query, caseSensitive, wholeWord, regex], update)

onMounted(async () => {
  const { from, to } = props.editor.state.selection
  const selected = props.editor.state.doc.textBetween(from, to, ' ')
  if (selected && selected.length < 120 && !selected.includes('\n')) query.value = selected
  await nextTick()
  input.value?.focus()
  input.value?.select()
})

function next(backwards = false) {
  if (backwards) props.editor.commands.findPrevious()
  else props.editor.commands.findNext()
}

function close() {
  props.editor.commands.clearFind()
  emit('close')
  props.editor.commands.focus()
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    event.preventDefault()
    next(event.shiftKey)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    close()
  }
}
</script>

<template>
  <div class="find-bar" role="search" aria-label="Find and replace" @keydown="onKey">
    <div class="find-row">
      <ToolButton
        :label="showReplace ? 'Hide replace' : 'Show replace'"
        size="sm"
        :pressed="showReplace"
        @click="showReplace = !showReplace"
      >
        <Replace aria-hidden="true" />
      </ToolButton>
      <div class="find-input-wrap">
        <label for="find-query" class="sr-only">Find</label>
        <input
          id="find-query"
          ref="input"
          v-model="query"
          class="field h-7 pr-16"
          placeholder="Find in document"
          autocomplete="off"
          spellcheck="false"
          :aria-invalid="Boolean(error)"
          aria-describedby="find-count"
        />
        <span id="find-count" class="find-count" aria-live="polite">
          <template v-if="error">{{ error }}</template>
          <template v-else-if="query">{{ current }} of {{ count }}</template>
        </span>
      </div>
      <ToolButton
        label="Match case"
        size="sm"
        :pressed="caseSensitive"
        @click="caseSensitive = !caseSensitive"
      >
        <CaseSensitive aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Whole word" size="sm" :pressed="wholeWord" @click="wholeWord = !wholeWord">
        <WholeWord aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Regular expression" size="sm" :pressed="regex" @click="regex = !regex">
        <Regex aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label="Previous match"
        shortcut="Shift+Enter"
        size="sm"
        :disabled="!count"
        @click="next(true)"
      >
        <ArrowUp aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Next match" shortcut="Enter" size="sm" :disabled="!count" @click="next()">
        <ArrowDown aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Close find" shortcut="Escape" size="sm" @click="close">
        <X aria-hidden="true" />
      </ToolButton>
    </div>
    <div v-if="showReplace" class="find-row pl-8">
      <label for="find-replace" class="sr-only">Replace with</label>
      <input
        id="find-replace"
        v-model="replacement"
        class="field h-7 flex-1"
        placeholder="Replace with"
        autocomplete="off"
        spellcheck="false"
      />
      <button
        type="button"
        class="btn-quiet h-7 px-2"
        :disabled="!count"
        @click="editor.commands.replaceCurrent(replacement)"
      >
        Replace
      </button>
      <button
        type="button"
        class="btn-quiet h-7 px-2"
        :disabled="!count"
        @click="editor.commands.replaceAll(replacement)"
      >
        Replace all
      </button>
    </div>
  </div>
</template>

<style scoped>
.find-bar {
  position: absolute;
  top: 0.5rem;
  right: 1rem;
  z-index: 5;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  width: min(30rem, calc(100% - 1rem));
  padding: 0.3rem;
  background: var(--popover);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  box-shadow: 0 8px 22px -12px rgb(33 30 33 / 0.35);
  animation: find-in var(--dur) var(--ease-out);
}
@keyframes find-in {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
}
.find-row {
  display: flex;
  align-items: center;
  gap: 2px;
}
.find-input-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
  margin: 0 2px;
}
.find-count {
  position: absolute;
  right: 0.5rem;
  top: 50%;
  transform: translateY(-50%);
  font-size: 0.6875rem;
  color: var(--muted-foreground);
  pointer-events: none;
  white-space: nowrap;
}
@media (max-width: 480px) {
  .find-bar {
    right: 0.5rem;
  }
}
</style>

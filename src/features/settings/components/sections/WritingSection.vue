<script setup lang="ts">
import { computed } from 'vue'
import { X } from '@lucide/vue'
import { Switch } from '@/components/ui/switch'
import { spellClient } from '@/features/writing/spellClient'
import { useSettingsStore } from '../../settingsStore'
import SettingRow from '../SettingRow.vue'

/** Kept by the dialog, so a half-typed word survives switching sections. */
const newWord = defineModel<string>('draftWord', { required: true })

const store = useSettingsStore()
const s = computed(() => store.settings)

function addWord() {
  const word = newWord.value.trim()
  if (!word || /\s/.test(word)) return
  store.addCustomWord(word)
  void spellClient.add([word])
  newWord.value = ''
}

function removeWord(word: string) {
  store.removeCustomWord(word)
  void spellClient.remove([word])
}
</script>

<template>
  <p class="mb-2 text-xs text-muted-foreground">
    Uses a local English dictionary in a background worker. No text is sent anywhere and no language
    model is involved.
  </p>
  <SettingRow label="Spelling" description="Underline words that are not in the dictionary.">
    <Switch v-model="store.settings.spelling" aria-label="Spelling" />
  </SettingRow>
  <SettingRow
    label="Word completion"
    description="Suggest words as you type. Accept with Tab or Enter, dismiss with Escape."
  >
    <Switch v-model="store.settings.autocomplete" aria-label="Word completion" />
  </SettingRow>
  <SettingRow
    label="Autocorrect"
    description="Fix common slips like “teh” and clear one-letter typos when you finish a word. Undo with Ctrl+Z."
  >
    <Switch v-model="store.settings.autocorrect" aria-label="Autocorrect" />
  </SettingRow>
  <SettingRow
    label="Custom dictionary"
    :description="`${s.customWords.length} ${s.customWords.length === 1 ? 'word' : 'words'}`"
    stacked
  >
    <form class="flex gap-1.5" @submit.prevent="addWord">
      <label for="custom-word" class="sr-only">Add word</label>
      <input
        id="custom-word"
        v-model="newWord"
        class="field h-8 flex-1"
        placeholder="Add a word"
        autocomplete="off"
        spellcheck="false"
      />
      <button type="submit" class="btn-quiet h-8 px-3" :disabled="!newWord.trim()">Add</button>
    </form>
    <ul v-if="s.customWords.length" class="mt-2 flex flex-wrap gap-1" role="list">
      <li v-for="word in s.customWords" :key="word" class="word-chip">
        {{ word }}
        <button type="button" :aria-label="`Remove ${word}`" @click="removeWord(word)">
          <X class="size-3" aria-hidden="true" />
        </button>
      </li>
    </ul>
  </SettingRow>
</template>

<style scoped>
.word-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  height: 1.5rem;
  padding: 0 0.25rem 0 0.5rem;
  border: 1px solid var(--border);
  border-radius: 3px;
  font-size: 0.75rem;
}
.word-chip button {
  display: inline-flex;
  padding: 2px;
  border-radius: 2px;
}
.word-chip button:hover {
  background: var(--hover);
}
</style>

import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { readJson, writeJson } from '../../lib/persist'
import { defaultSettings, normalizeSettings, SETTINGS_KEY, type AppSettings } from './settings'

export const useSettingsStore = defineStore('settings', () => {
  // Read synchronously so the first render matches what index.html applied.
  const settings = ref<AppSettings>(normalizeSettings(readJson(SETTINGS_KEY, defaultSettings)))
  const persistFailed = ref(false)

  watch(
    settings,
    (value) => {
      persistFailed.value = !writeJson(SETTINGS_KEY, value)
    },
    { deep: true },
  )

  function set<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
    settings.value[key] = value
  }

  function addCustomWord(word: string) {
    const clean = word.trim()
    if (!clean || settings.value.customWords.includes(clean)) return
    settings.value.customWords = [...settings.value.customWords, clean].sort((a, b) =>
      a.localeCompare(b, 'en'),
    )
  }

  function removeCustomWord(word: string) {
    settings.value.customWords = settings.value.customWords.filter((w) => w !== word)
  }

  function reset() {
    settings.value = normalizeSettings({})
  }

  return { settings, persistFailed, set, addCustomWord, removeCustomWord, reset }
})

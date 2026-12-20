import { usePreferredDark } from '@vueuse/core'
import { computed, ref, watchEffect } from 'vue'
import { useSettingsStore } from './settingsStore'

/** Shared dark-mode flag for canvas renderers that cannot read CSS variables cheaply. */
export const isDarkMode = ref(
  typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
)

/** Applies theme, motion, scale and accessibility preferences to the document root. */
export function useAppearance() {
  const store = useSettingsStore()
  const prefersDark = usePreferredDark()
  const isDark = computed(
    () =>
      store.settings.theme === 'dark' || (store.settings.theme === 'system' && prefersDark.value),
  )
  watchEffect(() => {
    const root = document.documentElement
    isDarkMode.value = isDark.value
    root.classList.toggle('dark', isDark.value)
    root.style.backgroundColor = isDark.value ? '#211e21' : '#f6f1ef'
    root.style.fontSize = store.settings.uiScale === 100 ? '' : `${store.settings.uiScale}%`
    if (store.settings.reduceMotion) root.dataset.motion = 'reduce'
    else delete root.dataset.motion
    root.dataset.focus = store.settings.strongFocus ? 'strong' : 'default'
    root.dataset.targets = store.settings.largeTargets ? 'large' : 'default'
    root.dataset.links = store.settings.underlineLinks ? 'underline' : 'plain'
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      meta.content = isDark.value ? '#211e21' : '#f6f1ef'
    }
  })
  return { isDark }
}

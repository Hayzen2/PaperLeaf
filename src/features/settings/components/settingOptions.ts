import { ensureFont, type FontId } from '@/features/editor/fonts'
import type { ThemePreference } from '../settings'
import { useSettingsStore } from '../settingsStore'

/** Choices that more than one settings section offers. */
export const themeOptions: { id: ThemePreference; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'Match system' },
]

export const interfaceSizeOptions = ([90, 100, 110, 125] as const).map((size) => ({
  id: size,
  label: `${size}%`,
}))

export function setDefaultFont(id: FontId) {
  useSettingsStore().settings.defaultFont = id
  void ensureFont(id)
}

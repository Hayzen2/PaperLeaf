import { defaultPageSettings, normalizePageSettings, type PageSettings } from '../paper/paper'
import type { FontId } from '../editor/fonts'

export type ThemePreference = 'light' | 'dark' | 'system'
export type ToolbarDock = 'top' | 'bottom' | 'left' | 'right'

export interface AppSettings {
  // General
  theme: ThemePreference
  restoreSession: boolean
  confirmTrash: boolean
  // Appearance & accessibility
  uiScale: 90 | 100 | 110 | 125
  reduceMotion: boolean
  strongFocus: boolean
  underlineLinks: boolean
  largeTargets: boolean
  // Editor
  defaultFont: FontId
  defaultFontSize: number
  defaultLineHeight: number
  codeLineNumbers: boolean
  codeWrap: boolean
  autosaveDelayMs: number
  versionIntervalMinutes: number
  // Paper
  defaultPage: PageSettings
  // Handwriting
  penPressure: boolean
  stylusOnly: boolean
  inkToolbarDock: ToolbarDock
  smartPenFont: FontId
  smartPenPauseMs: number
  // Export
  exportGuidelines: boolean
  // Recognition
  allowSimulation: boolean
  // Writing assistance
  spelling: boolean
  autocomplete: boolean
  autocorrect: boolean
  customWords: string[]
}

export const SETTINGS_KEY = 'paperleaf.settings'

export const defaultSettings: AppSettings = {
  theme: 'system',
  restoreSession: true,
  confirmTrash: false,
  uiScale: 100,
  reduceMotion: false,
  strongFocus: false,
  underlineLinks: true,
  largeTargets: false,
  defaultFont: 'literata',
  defaultFontSize: 17,
  defaultLineHeight: 1.7,
  codeLineNumbers: true,
  codeWrap: false,
  autosaveDelayMs: 600,
  versionIntervalMinutes: 10,
  defaultPage: defaultPageSettings,
  penPressure: true,
  stylusOnly: false,
  inkToolbarDock: 'top',
  smartPenFont: 'literata',
  smartPenPauseMs: 1200,
  exportGuidelines: true,
  allowSimulation: false,
  spelling: true,
  autocomplete: true,
  autocorrect: false,
  customWords: [],
}

export function normalizeSettings(raw: Partial<AppSettings>): AppSettings {
  return {
    ...defaultSettings,
    ...raw,
    defaultPage: normalizePageSettings(raw.defaultPage),
    customWords: Array.isArray(raw.customWords)
      ? raw.customWords.filter((w) => typeof w === 'string')
      : [],
  }
}

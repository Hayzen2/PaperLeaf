<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  Accessibility,
  ArrowLeftRight,
  BookA,
  FileType,
  HardDrive,
  Keyboard,
  Palette,
  PenLine,
  ScrollText,
  Settings2,
  Sparkles,
  SpellCheck,
  Type,
  X,
} from '@lucide/vue'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { Slider } from '@/components/ui/slider'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { shortcutLabel } from '@/lib/platform'
import { useWorkspaceStore, type SettingsSection } from '../workspace/workspaceStore'
import { useSettingsStore } from './settingsStore'
import {
  fontOptions,
  fontSizes,
  lineHeights,
  ensureFont,
  fontById,
  type FontId,
} from '../editor/fonts'
import { spellClient } from '../writing/spellClient'
import { shortcutGroups } from '../workspace/shortcuts'
import type { ThemePreference, ToolbarDock } from './settings'
import SettingRow from './SettingRow.vue'
import PageSetup from '../paper/PageSetup.vue'
import ModelManager from '../recognition/ModelManager.vue'
import StorageSection from './sections/StorageSection.vue'
import ImportExportSection from './sections/ImportExportSection.vue'

const workspace = useWorkspaceStore()
const store = useSettingsStore()
const s = computed(() => store.settings)

const sections: { id: SettingsSection; label: string; icon: unknown }[] = [
  { id: 'general', label: 'General', icon: Settings2 },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'editor', label: 'Editor', icon: Type },
  { id: 'fonts', label: 'Fonts and typography', icon: BookA },
  { id: 'paper', label: 'Paper and pages', icon: ScrollText },
  { id: 'handwriting', label: 'Handwriting', icon: PenLine },
  { id: 'recognition', label: 'Recognition models', icon: Sparkles },
  { id: 'writing', label: 'Writing assistance', icon: SpellCheck },
  { id: 'shortcuts', label: 'Keyboard shortcuts', icon: Keyboard },
  { id: 'storage', label: 'Storage and backup', icon: HardDrive },
  { id: 'import-export', label: 'Import and export', icon: ArrowLeftRight },
  { id: 'accessibility', label: 'Accessibility', icon: Accessibility },
]
const current = computed(() =>
  sections.find((section) => section.id === workspace.settingsSection)!,
)
const newWord = ref('')
const body = ref<HTMLElement>()

watch(
  () => workspace.settingsSection,
  () => body.value?.scrollTo({ top: 0 }),
)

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

function setFont(id: FontId) {
  store.settings.defaultFont = id
  void ensureFont(id)
}

const themes: { id: ThemePreference; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'Match system' },
]
const docks: { id: ToolbarDock; label: string }[] = [
  { id: 'top', label: 'Top' },
  { id: 'bottom', label: 'Bottom' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
]
</script>

<template>
  <Dialog v-model:open="workspace.settingsOpen">
    <DialogContent class="settings-dialog" :show-close-button="false">
      <nav class="settings-nav" aria-label="Settings sections">
        <DialogTitle class="px-2 pb-2 pt-1 text-sm font-semibold">Settings</DialogTitle>
        <DialogDescription class="sr-only"
          >Paperleaf preferences. All settings are stored on this device.</DialogDescription
        >
        <ul role="list" class="settings-nav-list no-scrollbar">
          <li v-for="section in sections" :key="section.id">
            <button
              type="button"
              class="settings-nav-item"
              :aria-current="workspace.settingsSection === section.id ? 'page' : undefined"
              @click="workspace.settingsSection = section.id"
            >
              <component :is="section.icon" class="size-4 shrink-0" aria-hidden="true" />
              <span class="truncate">{{ section.label }}</span>
            </button>
          </li>
        </ul>
      </nav>

      <section class="settings-main" :aria-label="current.label">
        <header class="settings-head">
          <h2 class="text-base font-semibold">{{ current.label }}</h2>
          <button
            type="button"
            class="settings-close"
            aria-label="Close settings"
            @click="workspace.settingsOpen = false"
          >
            <X class="size-4" aria-hidden="true" />
          </button>
        </header>
        <div ref="body" class="settings-body scroll-stable">
          <!-- General -->
          <template v-if="current.id === 'general'">
            <SettingRow label="Theme" description="Light, dark, or follow the operating system.">
              <Select
                :model-value="s.theme"
                @update:model-value="store.settings.theme = $event as ThemePreference"
              >
                <SelectTrigger size="sm" class="h-8 w-40" aria-label="Theme"
                  ><SelectValue
                /></SelectTrigger>
                <SelectContent>
                  <SelectItem v-for="theme in themes" :key="theme.id" :value="theme.id">{{
                    theme.label
                  }}</SelectItem>
                </SelectContent>
              </Select>
            </SettingRow>
            <SettingRow
              label="Reopen documents"
              description="Restore your open tabs when Paperleaf starts."
            >
              <Switch v-model="store.settings.restoreSession" aria-label="Reopen documents" />
            </SettingRow>
            <SettingRow
              label="Confirm before moving to Trash"
              description="Items in Trash can always be restored."
            >
              <Switch
                v-model="store.settings.confirmTrash"
                aria-label="Confirm before moving to Trash"
              />
            </SettingRow>
            <SettingRow
              label="Version snapshots"
              :description="`Save a version every ${s.versionIntervalMinutes} minutes while writing.`"
              stacked
            >
              <Slider
                :model-value="[s.versionIntervalMinutes]"
                :min="2"
                :max="60"
                :step="1"
                aria-label="Minutes between versions"
                @update:model-value="(v) => v && (store.settings.versionIntervalMinutes = v[0]!)"
              />
            </SettingRow>
            <SettingRow label="Reset all settings" description="Documents are not affected.">
              <button type="button" class="btn-quiet h-8 px-3" @click="store.reset()">Reset</button>
            </SettingRow>
          </template>

          <!-- Appearance -->
          <template v-else-if="current.id === 'appearance'">
            <SettingRow label="Theme">
              <div class="segmented" role="radiogroup" aria-label="Theme">
                <button
                  v-for="theme in themes"
                  :key="theme.id"
                  type="button"
                  role="radio"
                  :aria-checked="s.theme === theme.id"
                  @click="store.settings.theme = theme.id"
                >
                  {{ theme.label }}
                </button>
              </div>
            </SettingRow>
            <SettingRow
              label="Interface size"
              description="Scales the interface text and controls."
            >
              <div class="segmented" role="radiogroup" aria-label="Interface size">
                <button
                  v-for="size in [90, 100, 110, 125] as const"
                  :key="size"
                  type="button"
                  role="radio"
                  :aria-checked="s.uiScale === size"
                  @click="store.settings.uiScale = size"
                >
                  {{ size }}%
                </button>
              </div>
            </SettingRow>
            <SettingRow
              label="Reduce motion"
              description="Turns off transitions. Your system preference is always respected."
            >
              <Switch v-model="store.settings.reduceMotion" aria-label="Reduce motion" />
            </SettingRow>
          </template>

          <!-- Editor -->
          <template v-else-if="current.id === 'editor'">
            <SettingRow
              label="Autosave delay"
              :description="`Changes are saved ${s.autosaveDelayMs} ms after you stop typing.`"
              stacked
            >
              <Slider
                :model-value="[s.autosaveDelayMs]"
                :min="200"
                :max="3000"
                :step="100"
                aria-label="Autosave delay"
                @update:model-value="(v) => v && (store.settings.autosaveDelayMs = v[0]!)"
              />
            </SettingRow>
            <SettingRow label="Code line numbers" description="Default for new code blocks.">
              <Switch v-model="store.settings.codeLineNumbers" aria-label="Code line numbers" />
            </SettingRow>
            <SettingRow
              label="Wrap long code lines"
              description="Default for new code blocks. Line numbers hide while wrapping."
            >
              <Switch v-model="store.settings.codeWrap" aria-label="Wrap long code lines" />
            </SettingRow>
            <SettingRow
              label="Spelling in code"
              description="Spelling, autocomplete and autocorrect are always off inside code blocks and inline code."
            >
              <span class="text-xs text-muted-foreground">Always off</span>
            </SettingRow>
          </template>

          <!-- Fonts -->
          <template v-else-if="current.id === 'fonts'">
            <SettingRow
              label="Document font"
              description="Bundled fonts load only when used; nothing is fetched from the internet."
            >
              <Select :model-value="s.defaultFont" @update:model-value="setFont($event as FontId)">
                <SelectTrigger size="sm" class="h-8 w-48" aria-label="Document font"
                  ><SelectValue
                /></SelectTrigger>
                <SelectContent>
                  <SelectItem v-for="font in fontOptions" :key="font.id" :value="font.id">
                    <span :style="{ fontFamily: font.stack }">{{ font.label }}</span>
                  </SelectItem>
                </SelectContent>
              </Select>
            </SettingRow>
            <SettingRow label="Text size">
              <Select
                :model-value="String(s.defaultFontSize)"
                @update:model-value="store.settings.defaultFontSize = Number($event)"
              >
                <SelectTrigger size="sm" class="h-8 w-28" aria-label="Text size"
                  ><SelectValue
                /></SelectTrigger>
                <SelectContent>
                  <SelectItem
                    v-for="size in fontSizes.filter((n) => n >= 13 && n <= 24)"
                    :key="size"
                    :value="String(size)"
                    >{{ size }} px</SelectItem
                  >
                </SelectContent>
              </Select>
            </SettingRow>
            <SettingRow label="Line spacing">
              <div class="segmented" role="radiogroup" aria-label="Line spacing">
                <button
                  v-for="lh in lineHeights"
                  :key="lh"
                  type="button"
                  role="radio"
                  :aria-checked="s.defaultLineHeight === lh"
                  @click="store.settings.defaultLineHeight = lh"
                >
                  {{ lh }}
                </button>
              </div>
            </SettingRow>
            <div
              class="type-preview"
              :style="{
                fontFamily: fontById(s.defaultFont).stack,
                fontSize: `${s.defaultFontSize}px`,
                lineHeight: s.defaultLineHeight,
              }"
            >
              <p class="mb-1 font-semibold" style="font-size: 1.3em">
                The reading room at low tide
              </p>
              <p>
                The archive opened at six, when the tide was furthest out and the reading room
                smelled of wet stone.
              </p>
            </div>
          </template>

          <!-- Paper -->
          <template v-else-if="current.id === 'paper'">
            <p class="mb-3 text-xs text-muted-foreground">
              Defaults for documents without their own page setup. Change a single document from its
              Properties panel.
            </p>
            <div class="max-w-sm">
              <PageSetup v-model="store.settings.defaultPage" id-prefix="default-page" />
            </div>
          </template>

          <!-- Handwriting -->
          <template v-else-if="current.id === 'handwriting'">
            <SettingRow
              label="Pressure sensitivity"
              description="Stroke width follows pen pressure on supported pens and tablets, including Wacom devices."
            >
              <Switch v-model="store.settings.penPressure" aria-label="Pressure sensitivity" />
            </SettingRow>
            <SettingRow
              label="Stylus only"
              description="Fingers scroll and pinch instead of drawing, which prevents marks from a resting palm."
            >
              <Switch v-model="store.settings.stylusOnly" aria-label="Stylus only" />
            </SettingRow>
            <SettingRow label="Toolbar position">
              <div class="segmented" role="radiogroup" aria-label="Toolbar position">
                <button
                  v-for="dock in docks"
                  :key="dock.id"
                  type="button"
                  role="radio"
                  :aria-checked="s.inkToolbarDock === dock.id"
                  @click="store.settings.inkToolbarDock = dock.id"
                >
                  {{ dock.label }}
                </button>
              </div>
            </SettingRow>
            <SettingRow label="Smart Pen output font">
              <Select
                :model-value="s.smartPenFont"
                @update:model-value="store.settings.smartPenFont = $event as FontId"
              >
                <SelectTrigger size="sm" class="h-8 w-48" aria-label="Smart Pen output font"
                  ><SelectValue
                /></SelectTrigger>
                <SelectContent>
                  <SelectItem v-for="font in fontOptions" :key="font.id" :value="font.id">{{
                    font.label
                  }}</SelectItem>
                </SelectContent>
              </Select>
            </SettingRow>
            <SettingRow
              label="Recognition pause"
              :description="`Smart Pen recognises after ${(s.smartPenPauseMs / 1000).toFixed(1)} s without new strokes.`"
              stacked
            >
              <Slider
                :model-value="[s.smartPenPauseMs]"
                :min="500"
                :max="4000"
                :step="100"
                aria-label="Recognition pause"
                @update:model-value="(v) => v && (store.settings.smartPenPauseMs = v[0]!)"
              />
            </SettingRow>
          </template>

          <ModelManager v-else-if="current.id === 'recognition'" />

          <!-- Writing assistance -->
          <template v-else-if="current.id === 'writing'">
            <p class="mb-2 text-xs text-muted-foreground">
              Uses a local English dictionary in a background worker. No text is sent anywhere and
              no language model is involved.
            </p>
            <SettingRow
              label="Spelling"
              description="Underline words that are not in the dictionary."
            >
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
                <button type="submit" class="btn-quiet h-8 px-3" :disabled="!newWord.trim()">
                  Add
                </button>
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

          <!-- Shortcuts -->
          <template v-else-if="current.id === 'shortcuts'">
            <section v-for="group in shortcutGroups" :key="group.title" class="mb-5">
              <h3 class="mb-1.5 text-xs font-semibold text-muted-foreground">{{ group.title }}</h3>
              <table class="shortcut-table">
                <tbody>
                  <tr v-for="item in group.items" :key="item.label">
                    <td>{{ item.label }}</td>
                    <td class="text-right">
                      <kbd v-for="(key, i) in item.keys" :key="i" class="kbd ml-1">{{
                        shortcutLabel(key)
                      }}</kbd>
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>
          </template>

          <StorageSection v-else-if="current.id === 'storage'" />
          <ImportExportSection v-else-if="current.id === 'import-export'" />

          <!-- Accessibility -->
          <template v-else-if="current.id === 'accessibility'">
            <SettingRow label="Reduce motion"
              ><Switch v-model="store.settings.reduceMotion" aria-label="Reduce motion"
            /></SettingRow>
            <SettingRow
              label="Stronger focus indicator"
              description="Thicker outline around the focused control."
            >
              <Switch v-model="store.settings.strongFocus" aria-label="Stronger focus indicator" />
            </SettingRow>
            <SettingRow
              label="Underline links"
              description="Shows links in documents with an underline, not colour alone."
            >
              <Switch v-model="store.settings.underlineLinks" aria-label="Underline links" />
            </SettingRow>
            <SettingRow
              label="Larger touch targets"
              description="Increases toolbar buttons to at least 40 px."
            >
              <Switch v-model="store.settings.largeTargets" aria-label="Larger touch targets" />
            </SettingRow>
            <SettingRow label="Interface size">
              <div class="segmented" role="radiogroup" aria-label="Interface size">
                <button
                  v-for="size in [90, 100, 110, 125] as const"
                  :key="size"
                  type="button"
                  role="radio"
                  :aria-checked="s.uiScale === size"
                  @click="store.settings.uiScale = size"
                >
                  {{ size }}%
                </button>
              </div>
            </SettingRow>
            <SettingRow
              label="Legible document font"
              description="Atkinson Hyperlegible was designed for readers with low vision."
            >
              <button
                type="button"
                class="btn-quiet h-8 px-3"
                :aria-pressed="s.defaultFont === 'atkinson'"
                @click="setFont(s.defaultFont === 'atkinson' ? 'literata' : 'atkinson')"
              >
                <FileType class="size-3.5" aria-hidden="true" />
                {{ s.defaultFont === 'atkinson' ? 'Using Atkinson' : 'Use Atkinson' }}
              </button>
            </SettingRow>
          </template>
        </div>
        <p v-if="store.persistFailed" class="settings-warning" role="alert">
          Settings could not be saved in this browser (storage is blocked). They apply until you
          close the page.
        </p>
      </section>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.settings-nav {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 0.75rem 0.5rem;
  background: var(--sidebar);
  border-right: 1px solid var(--sidebar-border);
}
.settings-nav-list {
  overflow-y: auto;
}
.settings-nav-item {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.5rem;
  height: 2rem;
  padding: 0 0.5rem;
  border-radius: var(--radius);
  font-size: 0.8125rem;
  text-align: left;
  color: var(--sidebar-foreground);
}
.settings-nav-item:hover {
  background: color-mix(in srgb, var(--sidebar-accent) 55%, transparent);
}
.settings-nav-item[aria-current='page'] {
  background: var(--sidebar-accent);
  color: var(--sidebar-primary);
  font-weight: 500;
}
.settings-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.settings-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 3rem;
  padding: 0 0.75rem 0 1.5rem;
  border-bottom: 1px solid var(--border);
  flex: none;
}
.settings-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  border-radius: var(--radius);
}
.settings-close:hover {
  background: var(--hover);
}
.settings-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0.5rem 1.5rem 1.5rem;
}
.settings-warning {
  padding: 0.5rem 1.5rem;
  border-top: 1px solid var(--border);
  font-size: 0.75rem;
  color: var(--destructive);
}
.segmented {
  display: inline-flex;
  padding: 2px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
.segmented button {
  height: 1.75rem;
  padding: 0 0.65rem;
  border-radius: calc(var(--radius) - 2px);
  font-size: 0.75rem;
  color: var(--muted-foreground);
}
.segmented button[aria-checked='true'] {
  background: var(--selected);
  color: var(--primary);
  font-weight: 500;
}
.type-preview {
  margin-top: 0.75rem;
  padding: 1rem 1.25rem;
  border: 1px solid var(--border);
  border-radius: 2px;
  background: var(--paper);
}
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
.shortcut-table {
  width: 100%;
  font-size: 0.8125rem;
  border-collapse: collapse;
}
.shortcut-table td {
  padding: 0.375rem 0;
  border-bottom: 1px solid var(--border);
}
@media (max-width: 720px) {
  .settings-nav {
    padding: 0.5rem 0.5rem 0;
    border-right: 0;
    border-bottom: 1px solid var(--sidebar-border);
  }
  .settings-nav-list {
    display: flex;
    gap: 0.25rem;
    overflow-x: auto;
    padding-bottom: 0.5rem;
  }
  .settings-nav-item {
    width: auto;
    white-space: nowrap;
  }
  .settings-body {
    padding: 0.5rem 1rem 1.5rem;
  }
}
</style>

<style>
/* Unscoped: the dialog content is teleported to <body>, outside this scope. */
.settings-dialog > * {
  min-width: 0;
}
.settings-dialog {
  display: grid;
  grid-template-columns: 14rem minmax(0, 1fr);
  gap: 0;
  width: min(60rem, calc(100vw - 2rem));
  max-width: none;
  height: min(42rem, calc(100dvh - 2rem));
  padding: 0;
  overflow: hidden;
}
@media (max-width: 720px) {
  .settings-dialog {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    width: 100vw;
    height: 100dvh;
    border-radius: 0;
  }
}
</style>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  Accessibility,
  ArrowLeftRight,
  BookA,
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
import { useWorkspaceStore, type SettingsSection } from '@/features/workspace/workspaceStore'
import { useSettingsStore } from '../settingsStore'
import ModelManager from '@/features/recognition/models/ModelManager.vue'
import AccessibilitySection from './sections/AccessibilitySection.vue'
import AppearanceSection from './sections/AppearanceSection.vue'
import EditorSection from './sections/EditorSection.vue'
import FontsSection from './sections/FontsSection.vue'
import GeneralSection from './sections/GeneralSection.vue'
import HandwritingSection from './sections/HandwritingSection.vue'
import ImportExportSection from './sections/ImportExportSection.vue'
import PaperSection from './sections/PaperSection.vue'
import ShortcutsSection from './sections/ShortcutsSection.vue'
import StorageSection from './sections/StorageSection.vue'
import WritingSection from './sections/WritingSection.vue'

const workspace = useWorkspaceStore()
const store = useSettingsStore()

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
const draftWord = ref('')
const body = ref<HTMLElement>()

watch(
  () => workspace.settingsSection,
  () => body.value?.scrollTo({ top: 0 }),
)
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
          <GeneralSection v-if="current.id === 'general'" />

          <AppearanceSection v-else-if="current.id === 'appearance'" />

          <EditorSection v-else-if="current.id === 'editor'" />

          <FontsSection v-else-if="current.id === 'fonts'" />

          <PaperSection v-else-if="current.id === 'paper'" />

          <HandwritingSection v-else-if="current.id === 'handwriting'" />

          <ModelManager v-else-if="current.id === 'recognition'" />

          <WritingSection v-else-if="current.id === 'writing'" v-model:draft-word="draftWord" />

          <ShortcutsSection v-else-if="current.id === 'shortcuts'" />

          <StorageSection v-else-if="current.id === 'storage'" />
          <ImportExportSection v-else-if="current.id === 'import-export'" />

          <AccessibilitySection v-else-if="current.id === 'accessibility'" />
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
/* The dialog renders outside this component, so scoped styles would not reach it. */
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

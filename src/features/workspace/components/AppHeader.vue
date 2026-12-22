<script setup lang="ts">
import { computed } from 'vue'
import {
  Expand,
  Focus,
  Moon,
  MoreVertical,
  PanelLeft,
  PanelRight,
  PenLine,
  Search,
  Settings,
  Shrink,
  Sun,
  Type,
  Monitor,
  ChevronRight,
} from '@lucide/vue'
import ToolButton from '@/components/app/ToolButton.vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useSidebar } from '@/components/ui/sidebar'
import { shortcutLabel } from '@/lib/platform'
import { useWorkspaceStore, type EditMode } from '../workspaceStore'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import { useSettingsStore } from '@/features/settings/settingsStore'
import type { ThemePreference } from '@/features/settings/settings'
import { useNotebooks } from '@/features/notebooks/useNotebooks'

const emit = defineEmits<{ toggleFullscreen: [] }>()
const workspace = useWorkspaceStore()
const notebooks = useNotebooks()
/** Handwritten pages have no text mode. */
const inkOnly = computed(() => notebooks.isInkView(workspace.activeId))
const library = useLibraryStore()
const settings = useSettingsStore()
const sidebar = useSidebar()

const crumbs = computed(() => {
  const item = workspace.activeItem
  if (!item) return []
  return library.path(item.id).map((a) => a.title)
})

function toggleLibrary() {
  if (sidebar.isMobile.value) sidebar.setOpenMobile(!sidebar.openMobile.value)
  else workspace.toggleLibrary()
}

function setMode(mode: EditMode) {
  workspace.mode = mode
}

const themeIcon = computed(() =>
  settings.settings.theme === 'dark' ? Moon : settings.settings.theme === 'light' ? Sun : Monitor,
)
</script>

<template>
  <header class="app-header pt-safe px-safe no-print">
    <div class="flex min-w-0 items-center gap-1">
      <ToolButton
        :label="
          sidebar.isMobile.value
            ? 'Open library'
            : workspace.layout.libraryOpen
              ? 'Hide library'
              : 'Show library'
        "
        shortcut="Mod+\"
        :pressed="sidebar.isMobile.value ? null : workspace.layout.libraryOpen"
        @click="toggleLibrary"
      >
        <PanelLeft aria-hidden="true" />
      </ToolButton>
      <span class="wordmark" aria-label="Paperleaf">Paperleaf</span>
      <nav v-if="crumbs.length" aria-label="Document location" class="crumbs max-lg:hidden!">
        <template v-for="(crumb, i) in crumbs" :key="i">
          <ChevronRight class="size-3 shrink-0 opacity-60" aria-hidden="true" />
          <span class="truncate">{{ crumb }}</span>
        </template>
      </nav>
    </div>

    <button
      type="button"
      class="command-trigger"
      aria-label="Search and commands"
      @click="workspace.commandOpen = true"
    >
      <Search class="size-3.5 shrink-0" aria-hidden="true" />
      <span class="truncate max-sm:hidden">Search documents and commands</span>
      <span class="sm:hidden" aria-hidden="true">Search</span>
      <kbd class="kbd ml-auto max-md:hidden">{{ shortcutLabel('Mod+K') }}</kbd>
    </button>

    <div class="flex items-center justify-end gap-1">
      <div class="mode-switch" role="radiogroup" aria-label="Editing mode">
        <button
          type="button"
          role="radio"
          :aria-checked="workspace.mode === 'write'"
          :disabled="!workspace.activeId || inkOnly"
          :title="inkOnly ? 'Handwritten pages are written by hand' : undefined"
          @click="setMode('write')"
        >
          <Type class="size-3.5" aria-hidden="true" />
          <span class="max-lg:sr-only">Write</span>
        </button>
        <button
          type="button"
          role="radio"
          :aria-checked="workspace.mode === 'handwriting'"
          :disabled="!workspace.activeId"
          @click="setMode('handwriting')"
        >
          <PenLine class="size-3.5" aria-hidden="true" />
          <span class="max-lg:sr-only">Handwriting</span>
        </button>
      </div>

      <div class="flex items-center max-md:hidden">
        <ToolButton
          label="Distraction-free mode"
          shortcut="Mod+Shift+F"
          :pressed="workspace.zen"
          @click="workspace.zen = !workspace.zen"
        >
          <Focus aria-hidden="true" />
        </ToolButton>
        <ToolButton
          :label="workspace.fullscreen ? 'Exit full screen' : 'Full screen'"
          shortcut="F11"
          @click="emit('toggleFullscreen')"
        >
          <Shrink v-if="workspace.fullscreen" aria-hidden="true" />
          <Expand v-else aria-hidden="true" />
        </ToolButton>
        <ToolButton
          label="Outline and properties"
          shortcut="Mod+Alt+O"
          :pressed="workspace.layout.outlineOpen"
          @click="workspace.toggleOutline()"
        >
          <PanelRight aria-hidden="true" />
        </ToolButton>
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <button type="button" class="header-icon" aria-label="Theme">
              <component :is="themeIcon" class="size-4" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-36">
            <DropdownMenuRadioGroup
              :model-value="settings.settings.theme"
              @update:model-value="settings.settings.theme = $event as ThemePreference"
            >
              <DropdownMenuRadioItem value="light"
                ><Sun class="size-4" /> Light</DropdownMenuRadioItem
              >
              <DropdownMenuRadioItem value="dark"
                ><Moon class="size-4" /> Dark</DropdownMenuRadioItem
              >
              <DropdownMenuRadioItem value="system"
                ><Monitor class="size-4" /> System</DropdownMenuRadioItem
              >
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <ToolButton label="Settings" shortcut="Mod+," @click="workspace.openSettings()">
          <Settings aria-hidden="true" />
        </ToolButton>
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <button type="button" class="header-icon md:hidden!" aria-label="More">
            <MoreVertical class="size-4" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-56">
          <DropdownMenuItem
            :disabled="!workspace.activeId"
            @select="workspace.mobilePanelOpen = true"
          >
            <PanelRight class="size-4" /> Outline and properties
          </DropdownMenuItem>
          <DropdownMenuItem @select="workspace.zen = !workspace.zen">
            <Focus class="size-4" />
            {{ workspace.zen ? 'Leave distraction-free' : 'Distraction-free mode' }}
          </DropdownMenuItem>
          <DropdownMenuItem @select="emit('toggleFullscreen')">
            <Expand class="size-4" />
            {{ workspace.fullscreen ? 'Exit full screen' : 'Full screen' }}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel class="text-2xs text-muted-foreground">Theme</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            :model-value="settings.settings.theme"
            @update:model-value="settings.settings.theme = $event as ThemePreference"
          >
            <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem @select="workspace.openSettings()">
            <Settings class="size-4" /> Settings
            <DropdownMenuShortcut>{{ shortcutLabel('Mod+,') }}</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  </header>
</template>

<style scoped>
.app-header {
  display: grid;
  grid-template-columns: minmax(max-content, 1fr) minmax(7rem, 26rem) minmax(max-content, 1fr);
  align-items: center;
  gap: 0.75rem;
  height: calc(var(--header-h) + env(safe-area-inset-top));
  padding-left: max(0.375rem, env(safe-area-inset-left));
  padding-right: max(0.5rem, env(safe-area-inset-right));
  background: var(--background);
  border-bottom: 1px solid var(--border);
  flex: none;
}
.wordmark {
  margin: 0 0.5rem 0 0.25rem;
  font: 600 1rem/1 var(--font-page);
  letter-spacing: -0.01em;
  color: var(--foreground);
  white-space: nowrap;
}
.crumbs {
  display: flex;
  min-width: 0;
  max-width: min(18rem, 20vw);
  align-items: center;
  gap: 0.25rem;
  font-size: 0.75rem;
  color: var(--muted-foreground);
}
.command-trigger {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  height: 1.875rem;
  padding: 0 0.375rem 0 0.625rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--paper);
  font-size: 0.8125rem;
  color: var(--muted-foreground);
  transition: border-color var(--dur-fast) var(--ease-out);
}
.command-trigger:hover {
  border-color: var(--border-strong);
}
.mode-switch {
  display: inline-flex;
  padding: 2px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--paper);
}
.mode-switch button {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  height: 1.625rem;
  padding: 0 0.55rem;
  border-radius: calc(var(--radius) - 2px);
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--muted-foreground);
  transition:
    background-color var(--dur-fast) var(--ease-out),
    color var(--dur-fast) var(--ease-out);
}
.mode-switch button[aria-checked='true'] {
  background: var(--selected);
  color: var(--primary);
}
.mode-switch button:disabled {
  opacity: 0.5;
}
.header-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  border-radius: calc(var(--radius) - 1px);
}
.header-icon:hover {
  background: var(--hover);
}
@media (max-width: 767px) {
  .app-header {
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: 0.375rem;
  }
  .wordmark {
    display: none;
  }
}
@media (max-width: 380px) {
  .command-trigger {
    width: 2.25rem;
    justify-self: end;
    justify-content: center;
    padding: 0;
  }
}
@media (pointer: coarse) {
  .header-icon {
    width: 2.75rem;
    height: 2.75rem;
  }
  .mode-switch button {
    height: 2.25rem;
  }
}
</style>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  BookMarked,
  Download,
  FileText,
  FilePen,
  Focus,
  HardDrive,
  Keyboard,
  Moon,
  NotebookText,
  PanelLeft,
  PanelRight,
  PenLine,
  Search,
  Settings,
  Sparkles,
  Sun,
  Type,
  Folder,
} from '@lucide/vue'
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command'
import { shortcutLabel } from '@/lib/platform'
import { formatRelative } from '@/lib/format'
import { useWorkspaceStore } from '../workspaceStore'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import { useLibraryActions } from '@/features/library/composables/useLibraryActions'
import { useSettingsStore } from '@/features/settings/settingsStore'
import { ancestors, matchesQuery, normalizeQuery } from '@/features/library/libraryTree'
import { isDocumentKind } from '@/features/library/types'
import ItemIcon from '@/features/library/components/ItemIcon.vue'

const emit = defineEmits<{
  toggleFullscreen: []
  exportDoc: [format: 'markdown' | 'pdf' | 'epub']
}>()
const workspace = useWorkspaceStore()
const library = useLibraryStore()
const actions = useLibraryActions()
const settings = useSettingsStore()
const query = ref('')

watch(
  () => workspace.commandOpen,
  (open) => {
    if (open) query.value = ''
  },
)

const results = computed(() => {
  const terms = normalizeQuery(query.value)
  const pool = terms.length
    ? library.visibleItems.filter((item) => matchesQuery(item, terms))
    : library.recent
  return pool.slice(0, 30).map((item) => ({
    item,
    path: ancestors(library.index, item.id)
      .map((a) => a.title)
      .join(' › '),
  }))
})

function run(action: () => unknown) {
  workspace.commandOpen = false
  void action()
}

function openItem(id: string) {
  const item = library.get(id)
  if (!item) return
  if (isDocumentKind(item.kind)) void workspace.openDocument(id)
  else {
    library.section = 'library'
    library.reveal(id)
    library.setExpanded(id, true)
  }
}

interface CommandEntry {
  id: string
  label: string
  icon: unknown
  shortcut?: string
  run: () => unknown
  needsDoc?: boolean
}

const commands = computed<CommandEntry[]>(() => [
  {
    id: 'new-note',
    label: 'New note…',
    icon: FileText,
    run: () => actions.startCreate('note', workspace.activeId),
  },
  {
    id: 'new-typed-note',
    label: 'New typed note',
    icon: FileText,
    shortcut: 'Mod+Alt+N',
    run: () => actions.createAndOpen('note', workspace.activeId, { writing: 'typed' }),
  },
  {
    id: 'new-handwritten-note',
    label: 'New handwritten note',
    icon: FilePen,
    run: () => actions.createAndOpen('note', workspace.activeId, { writing: 'handwritten' }),
  },
  {
    id: 'new-notebook',
    label: 'New notebook…',
    icon: NotebookText,
    run: () => actions.startCreate('notebook'),
  },
  {
    id: 'new-manuscript',
    label: 'New manuscript…',
    icon: BookMarked,
    run: () =>
      (workspace.createDialog = { kind: 'notebook', contextId: null, template: 'manuscript' }),
  },
  {
    id: 'new-folder',
    label: 'New folder',
    icon: Folder,
    run: () => actions.startCreate('folder', workspace.activeId),
  },
  {
    id: 'find',
    label: 'Find and replace in document',
    icon: Search,
    shortcut: 'Mod+F',
    needsDoc: true,
    run: () => (workspace.findOpen = true),
  },
  {
    id: 'mode',
    label: workspace.mode === 'write' ? 'Switch to handwriting' : 'Switch to typing',
    icon: workspace.mode === 'write' ? PenLine : Type,
    shortcut: 'Mod+Alt+H',
    needsDoc: true,
    run: () => (workspace.mode = workspace.mode === 'write' ? 'handwriting' : 'write'),
  },
  {
    id: 'library',
    label: 'Toggle library',
    icon: PanelLeft,
    shortcut: 'Mod+\\',
    run: () => workspace.toggleLibrary(),
  },
  {
    id: 'outline',
    label: 'Toggle outline and properties',
    icon: PanelRight,
    shortcut: 'Mod+Alt+O',
    run: () => workspace.toggleOutline(),
  },
  {
    id: 'zen',
    label: workspace.zen ? 'Leave distraction-free mode' : 'Distraction-free mode',
    icon: Focus,
    shortcut: 'Mod+Shift+F',
    run: () => (workspace.zen = !workspace.zen),
  },
  {
    id: 'fullscreen',
    label: 'Toggle full screen',
    icon: Focus,
    shortcut: 'F11',
    run: () => emit('toggleFullscreen'),
  },
  {
    id: 'theme',
    label: settings.settings.theme === 'dark' ? 'Use light theme' : 'Use dark theme',
    icon: settings.settings.theme === 'dark' ? Sun : Moon,
    run: () => (settings.settings.theme = settings.settings.theme === 'dark' ? 'light' : 'dark'),
  },
  {
    id: 'export-md',
    label: 'Export document as Markdown',
    icon: Download,
    needsDoc: true,
    run: () => emit('exportDoc', 'markdown'),
  },
  {
    id: 'export-pdf',
    label: 'Export document as PDF (print)',
    icon: Download,
    needsDoc: true,
    run: () => emit('exportDoc', 'pdf'),
  },
  {
    id: 'export-epub',
    label: 'Export as EPUB',
    icon: Download,
    needsDoc: true,
    run: () => emit('exportDoc', 'epub'),
  },
  {
    id: 'backup',
    label: 'Back up library…',
    icon: HardDrive,
    run: () => workspace.openSettings('storage'),
  },
  {
    id: 'models',
    label: 'Recognition models…',
    icon: Sparkles,
    run: () => workspace.openSettings('recognition'),
  },
  {
    id: 'shortcuts',
    label: 'Keyboard shortcuts',
    icon: Keyboard,
    shortcut: 'Mod+/',
    run: () => workspace.openSettings('shortcuts'),
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: Settings,
    shortcut: 'Mod+,',
    run: () => workspace.openSettings(),
  },
])

const visibleCommands = computed(() =>
  commands.value.filter((c) => !c.needsDoc || workspace.activeId),
)
</script>

<template>
  <CommandDialog
    v-model:open="workspace.commandOpen"
    title="Search and commands"
    description="Find documents or run a command"
  >
    <CommandInput v-model="query" placeholder="Search documents, #tags or commands…" />
    <CommandList class="max-h-[min(26rem,60vh)]">
      <CommandEmpty>No documents or commands match.</CommandEmpty>
      <CommandGroup :heading="query ? 'Documents' : 'Recent'">
        <CommandItem
          v-for="{ item, path } in results"
          :key="item.id"
          :value="`doc ${item.title} ${item.tags.join(' ')} ${item.excerpt ?? ''} ${item.id}`"
          @select="run(() => openItem(item.id))"
        >
          <ItemIcon :kind="item.kind" :item="item" />
          <span class="min-w-0 flex-1">
            <span class="block truncate">{{ item.title }}</span>
            <span
              v-if="path || item.lastOpenedAt"
              class="block truncate text-2xs text-muted-foreground"
            >
              {{ path }}<template v-if="path && item.lastOpenedAt"> · </template>
              <template v-if="item.lastOpenedAt">{{ formatRelative(item.lastOpenedAt) }}</template>
            </span>
          </span>
        </CommandItem>
      </CommandGroup>
      <CommandSeparator />
      <CommandGroup heading="Commands">
        <CommandItem
          v-for="command in visibleCommands"
          :key="command.id"
          :value="`cmd ${command.label}`"
          @select="run(command.run)"
        >
          <component :is="command.icon" class="size-4" aria-hidden="true" />
          {{ command.label }}
          <CommandShortcut v-if="command.shortcut">{{
            shortcutLabel(command.shortcut)
          }}</CommandShortcut>
        </CommandItem>
      </CommandGroup>
    </CommandList>
  </CommandDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { FilePlus2, NotebookText, ZoomIn, ZoomOut } from '@lucide/vue'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import ToolButton from '@/components/app/ToolButton.vue'
import { useLibraryStore } from '../library/libraryStore'
import { kindLabels, type LibraryItem } from '../library/types'
import { paperTemplates, type PageSettings } from '../paper/paper'
import { useSettingsStore } from '../settings/settingsStore'
import { hasOverrides, resolvePageSettings, type PaperLayer } from './notebooks'
import PaperControls from './PaperControls.vue'

/**
 * Page setup, add page and zoom for a stack of handwritten pages. Paper
 * inherits app defaults → notebook → note or chapter → page; each scope edits
 * one level and can be reset so it inherits again.
 */
const props = defineProps<{
  page: LibraryItem | null
  /** The note or chapter the pages belong to, if any. */
  document: LibraryItem | null
  notebook: LibraryItem | null
  pageIndex: number
  pageTotal: number
  zoom: number
  side: 'top' | 'bottom' | 'left' | 'right'
  vertical: boolean
  /** Pages in the stack that carry their own overrides. */
  overriddenCount: number
}>()
const emit = defineEmits<{ addPage: []; zoom: [direction: -1 | 0 | 1] }>()

type Scope = 'page' | 'document' | 'notebook'
const library = useLibraryStore()
const settings = useSettingsStore()
const scope = ref<Scope>('page')

const scopes = computed(() => {
  const list: { id: Scope; label: string }[] = [{ id: 'page', label: 'This page' }]
  if (props.document) {
    list.push({ id: 'document', label: `This ${kindLabels[props.document.kind].toLowerCase()}` })
  }
  if (props.notebook) list.push({ id: 'notebook', label: 'Notebook' })
  return list
})
watch(scopes, (list) => {
  if (!list.some((entry) => entry.id === scope.value)) scope.value = 'page'
})

/** The item whose settings the current scope edits. */
const target = computed(() =>
  scope.value === 'notebook'
    ? props.notebook
    : scope.value === 'document'
      ? props.document
      : props.page,
)
const layers = computed<PaperLayer[]>(() => {
  const all: PaperLayer[] = [props.notebook?.pageDefaults]
  if (scope.value !== 'notebook') all.push(props.document?.pageDefaults)
  if (scope.value === 'page') all.push(props.page?.page)
  return all
})
const shown = computed<PageSettings>(() =>
  resolvePageSettings(settings.settings.defaultPage, layers.value),
)
const templateLabel = computed(() => {
  const current = resolvePageSettings(settings.settings.defaultPage, [
    props.notebook?.pageDefaults,
    props.document?.pageDefaults,
    props.page?.page,
  ])
  return paperTemplates.find((t) => t.id === current.template)?.label ?? 'Paper'
})
const ownSettings = computed(() => {
  const item = target.value
  if (!item) return false
  const values = scope.value === 'page' ? item.page : item.pageDefaults
  return Boolean(values && Object.keys(values).length)
})
const parentLabel = computed(() =>
  scope.value === 'page' && props.document
    ? kindLabels[props.document.kind].toLowerCase()
    : scope.value !== 'notebook' && props.notebook
      ? 'notebook'
      : 'app',
)

async function patch(changes: Partial<PageSettings>) {
  const item = target.value
  if (!item) return
  try {
    if (scope.value === 'page') {
      await library.configure(item.id, { page: { ...item.page, ...changes } })
    } else {
      await library.configure(item.id, { pageDefaults: { ...item.pageDefaults, ...changes } })
    }
  } catch (cause) {
    toast.error('Could not save page settings', {
      description: cause instanceof Error ? cause.message : 'Storage error.',
    })
  }
}

/** Clears this level so it inherits from the level above again. */
async function reset() {
  const item = target.value
  if (!item) return
  try {
    if (scope.value === 'page') await library.configure(item.id, { page: undefined })
    else await library.configure(item.id, { pageDefaults: undefined })
  } catch (cause) {
    toast.error('Could not reset page settings', {
      description: cause instanceof Error ? cause.message : 'Storage error.',
    })
  }
}
</script>

<template>
  <Popover>
    <PopoverTrigger as-child>
      <button
        type="button"
        class="pt-chip"
        aria-label="Page settings"
        :title="`Paper: ${templateLabel}`"
        :disabled="!page"
      >
        <NotebookText class="size-4" aria-hidden="true" />
        <span class="text-xs font-medium max-xl:hidden" :class="{ hidden: vertical }">{{
          templateLabel
        }}</span>
      </button>
    </PopoverTrigger>
    <PopoverContent class="w-72 p-3" :side="side">
      <div
        v-if="scopes.length > 1"
        class="pt-segmented mb-3"
        role="radiogroup"
        aria-label="Apply settings to"
      >
        <button
          v-for="entry in scopes"
          :key="entry.id"
          type="button"
          role="radio"
          :aria-checked="scope === entry.id"
          @click="scope = entry.id"
        >
          {{ entry.label }}
        </button>
      </div>
      <PaperControls
        :model-value="shown"
        :id-prefix="`page-tools-${scope}`"
        show-margins
        @patch="patch"
      />
      <p class="pt-note">
        <template v-if="scope === 'page'">
          <template v-if="hasOverrides(page)">This page has its own settings.</template>
          <template v-else>This page uses the {{ parentLabel }} settings.</template>
        </template>
        <template v-else>
          New pages start from these settings.
          <template v-if="overriddenCount">
            {{ overriddenCount }} {{ overriddenCount === 1 ? 'page keeps' : 'pages keep' }} its own.
          </template>
        </template>
        <button v-if="ownSettings" type="button" class="pt-link" @click="reset">
          Use {{ parentLabel }} settings
        </button>
      </p>
    </PopoverContent>
  </Popover>

  <ToolButton label="Zoom out" :side="side" @click="emit('zoom', -1)">
    <ZoomOut aria-hidden="true" />
  </ToolButton>
  <button
    type="button"
    class="pt-chip w-12 justify-center text-2xs tabular-nums"
    :class="{ hidden: vertical }"
    aria-label="Reset zoom"
    @click="emit('zoom', 0)"
  >
    {{ Math.round(zoom * 100) }}%
  </button>
  <ToolButton label="Zoom in" :side="side" @click="emit('zoom', 1)">
    <ZoomIn aria-hidden="true" />
  </ToolButton>

  <ToolButton label="Add page" :side="side" @click="emit('addPage')">
    <FilePlus2 aria-hidden="true" />
    <span v-if="!vertical" class="text-xs font-medium max-lg:hidden">Add page</span>
  </ToolButton>
  <span
    v-if="!vertical && pageTotal"
    class="shrink-0 whitespace-nowrap px-1.5 text-2xs tabular-nums text-muted-foreground max-sm:hidden"
    aria-live="polite"
  >
    Page {{ pageIndex + 1 }} of {{ pageTotal }}
  </span>
</template>

<style scoped>
.pt-chip {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 0.25rem;
  min-width: 2rem;
  height: 2rem;
  padding: 0 0.35rem;
  border-radius: calc(var(--radius) - 1px);
}
.pt-chip:hover:not(:disabled) {
  background: var(--hover);
}
.pt-chip:disabled {
  opacity: 0.4;
}
.pt-segmented {
  display: flex;
  height: 2rem;
  padding: 2px;
  border: 1px solid var(--input);
  border-radius: var(--radius);
}
.pt-segmented button {
  flex: 1;
  border-radius: calc(var(--radius) - 2px);
  font: 500 0.75rem var(--font-ui);
}
.pt-segmented button[aria-checked='true'] {
  background: var(--selected);
  color: var(--primary);
}
.pt-note {
  margin-top: 0.75rem;
  font: 400 0.6875rem/1.4 var(--font-ui);
  color: var(--muted-foreground);
}
.pt-link {
  color: var(--primary);
  text-decoration: underline;
  text-underline-offset: 2px;
}
@media (pointer: coarse) {
  .pt-chip {
    min-width: 2.75rem;
    height: 2.75rem;
  }
}
</style>

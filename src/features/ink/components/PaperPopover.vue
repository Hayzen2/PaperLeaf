<script setup lang="ts">
import type { Editor } from '@tiptap/core'
import { computed } from 'vue'
import { NotebookText } from '@lucide/vue'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { paperTemplates, type PaperTemplate } from '@/features/paper/paper'
import {
  OPACITY_RANGE,
  SPACING_RANGE,
  THICKNESS_RANGE,
  effectiveSpacing,
  guideColors,
  paperLineColors,
  type InkPaper,
} from '@/features/paper/guidelines'
import { isDarkMode } from '@/features/settings/theme'
import { inkPaperOf, setInkPaper } from '../inkCommands'
import { useInkStore } from '../inkStore'

/** Paper template and guideline style for the active handwriting area. */
const props = defineProps<{
  editor: Editor
  side: 'top' | 'bottom' | 'left' | 'right'
  compact: boolean
}>()
const ink = useInkStore()

/** The active area, or the first one when none has been used yet. */
const targetId = computed<string | null>(() => {
  // Reading the state keeps this in step with undo, redo and other edits.
  const doc = props.editor.state.doc
  let first: string | null = null
  let activeFound = false
  doc.descendants((node) => {
    if (node.type.name !== 'inkBlock') return true
    first ??= node.attrs.id as string
    if (node.attrs.id === ink.activeBlockId) activeFound = true
    return false
  })
  return activeFound ? ink.activeBlockId : first
})
const paper = computed<InkPaper | null>(() => {
  void props.editor.state
  return inkPaperOf(props.editor, targetId.value)
})
const label = computed(
  () => paperTemplates.find((t) => t.id === paper.value?.template)?.label ?? 'Paper',
)

function patch(value: Partial<InkPaper>) {
  const id = targetId.value
  if (!id) return
  ink.activeBlockId = id
  setInkPaper(props.editor, id, value)
}

function pickTemplate(template: PaperTemplate) {
  // Narrow, ruled and wide differ only in line spacing, so a new template resets it.
  patch({ template, spacing: null })
}

function swatchColor(value: string | null): string {
  return guideColors(
    { template: 'ruled', spacing: null, thickness: 1, color: value, opacity: 1, margin: false },
    isDarkMode.value,
  ).line
}
</script>

<template>
  <Popover>
    <PopoverTrigger as-child>
      <button
        type="button"
        class="ink-chip"
        aria-label="Paper and guidelines"
        :title="paper ? `Paper: ${label}` : 'Select a handwriting area to change its paper'"
        :disabled="!paper"
      >
        <NotebookText class="size-4" aria-hidden="true" />
        <span class="text-xs font-medium max-xl:hidden" :class="{ hidden: compact }">{{
          label
        }}</span>
      </button>
    </PopoverTrigger>
    <PopoverContent v-if="paper" class="w-64 p-3" :side="side">
      <p class="mb-2 text-2xs font-medium text-muted-foreground">Paper</p>
      <div class="paper-grid" role="radiogroup" aria-label="Paper template">
        <button
          v-for="template in paperTemplates"
          :key="template.id"
          type="button"
          role="radio"
          class="paper-option"
          :aria-checked="paper.template === template.id"
          :title="template.description"
          @click="pickTemplate(template.id)"
        >
          <span class="paper-swatch" :data-template="template.id" aria-hidden="true" />
          <span>{{ template.label }}</span>
        </button>
      </div>

      <div class="mt-3 flex items-center justify-between">
        <p class="text-2xs font-medium text-muted-foreground">Line spacing</p>
        <span class="text-2xs tabular-nums">{{ effectiveSpacing(paper).toFixed(0) }} px</span>
      </div>
      <Slider
        class="mt-2"
        :model-value="[effectiveSpacing(paper)]"
        :min="SPACING_RANGE[0]"
        :max="SPACING_RANGE[1]"
        :step="1"
        aria-label="Line spacing"
        :disabled="paper.template === 'blank'"
        @update:model-value="(v) => v && patch({ spacing: v[0]! })"
      />

      <div class="mt-3 flex items-center justify-between">
        <p class="text-2xs font-medium text-muted-foreground">
          {{ paper.template === 'dotted' ? 'Dot size' : 'Line thickness' }}
        </p>
        <span class="text-2xs tabular-nums">{{ paper.thickness.toFixed(1) }} px</span>
      </div>
      <Slider
        class="mt-2"
        :model-value="[paper.thickness]"
        :min="THICKNESS_RANGE[0]"
        :max="THICKNESS_RANGE[1]"
        :step="0.1"
        aria-label="Line thickness"
        @update:model-value="(v) => v && patch({ thickness: v[0]! })"
      />

      <div class="mt-3 flex items-center justify-between">
        <p class="text-2xs font-medium text-muted-foreground">Opacity</p>
        <span class="text-2xs tabular-nums">{{ Math.round(paper.opacity * 100) }}%</span>
      </div>
      <Slider
        class="mt-2"
        :model-value="[paper.opacity]"
        :min="OPACITY_RANGE[0]"
        :max="OPACITY_RANGE[1]"
        :step="0.05"
        aria-label="Line opacity"
        @update:model-value="(v) => v && patch({ opacity: v[0]! })"
      />

      <p class="mt-3 mb-2 text-2xs font-medium text-muted-foreground">Line colour</p>
      <div class="flex items-center gap-1.5" role="radiogroup" aria-label="Line colour">
        <button
          v-for="swatch in paperLineColors"
          :key="swatch.id"
          type="button"
          role="radio"
          class="ink-swatch"
          :aria-checked="paper.color === swatch.value"
          :aria-label="swatch.label"
          :title="swatch.label"
          :style="{ background: swatchColor(swatch.value) }"
          @click="patch({ color: swatch.value })"
        />
        <input
          type="color"
          class="ml-auto h-6 w-10 cursor-pointer rounded border border-input bg-transparent"
          :value="paper.color ?? swatchColor(null)"
          aria-label="Custom line colour"
          @change="patch({ color: ($event.target as HTMLInputElement).value })"
        />
      </div>

      <label class="mt-3 flex items-center justify-between text-xs">
        <span>Margin line</span>
        <Switch
          :model-value="paper.margin"
          aria-label="Margin line"
          @update:model-value="(v) => patch({ margin: Boolean(v) })"
        />
      </label>
      <p class="mt-2 text-2xs text-muted-foreground">
        Guidelines sit under your handwriting. Erasing never removes them.
      </p>
    </PopoverContent>
  </Popover>
</template>

<style scoped>
.paper-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.375rem;
}
.paper-option {
  display: grid;
  gap: 0.25rem;
  justify-items: center;
  padding: 0.25rem;
  border-radius: calc(var(--radius) - 1px);
  font: 500 0.6875rem/1.2 var(--font-ui);
  color: var(--foreground);
}
.paper-option:hover {
  background: var(--hover);
}
.paper-option[aria-checked='true'] {
  background: var(--selected);
  color: var(--primary);
}
.paper-swatch {
  width: 100%;
  height: 2rem;
  border: 1px solid var(--border-strong);
  border-radius: 2px;
  background-color: var(--paper);
  --r: color-mix(in srgb, var(--primary) 35%, transparent);
}
.paper-swatch[data-template='ruled'] {
  background-image: repeating-linear-gradient(to bottom, transparent 0 5px, var(--r) 5px 6px);
}
.paper-swatch[data-template='narrow'] {
  background-image: repeating-linear-gradient(to bottom, transparent 0 3px, var(--r) 3px 4px);
}
.paper-swatch[data-template='wide'] {
  background-image: repeating-linear-gradient(to bottom, transparent 0 8px, var(--r) 8px 9px);
}
.paper-swatch[data-template='dotted'] {
  background-image: radial-gradient(circle, var(--r) 0.9px, transparent 1.1px);
  background-size: 5px 5px;
}
.paper-swatch[data-template='grid'] {
  background-image:
    linear-gradient(to right, var(--r) 1px, transparent 1px),
    linear-gradient(to bottom, var(--r) 1px, transparent 1px);
  background-size: 5px 5px;
}
.ink-swatch {
  width: 1.5rem;
  height: 1.5rem;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
}
.ink-swatch[aria-checked='true'] {
  outline: 2px solid var(--ring);
  outline-offset: 2px;
}
.ink-chip {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 0.25rem;
  min-width: 2rem;
  height: 2rem;
  padding: 0 0.35rem;
  border-radius: calc(var(--radius) - 1px);
}
.ink-chip:hover:not(:disabled) {
  background: var(--hover);
}
.ink-chip:disabled {
  opacity: 0.4;
}
@media (pointer: coarse) {
  .ink-chip {
    min-width: 2.75rem;
    height: 2.75rem;
  }
}
</style>

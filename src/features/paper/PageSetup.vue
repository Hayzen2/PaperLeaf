<script setup lang="ts">
import { computed } from 'vue'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  clampMm,
  describePage,
  paperColors,
  paperSizes,
  paperTemplates,
  type LayoutMode,
  type Orientation,
  type PageSettings,
  type PaperSizeId,
  type PaperTemplate,
} from './paper'

const props = defineProps<{ modelValue: PageSettings; idPrefix: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: PageSettings] }>()

const page = computed(() => props.modelValue)

function patch(changes: Partial<PageSettings>) {
  emit('update:modelValue', { ...page.value, ...changes })
}

function setMargin(side: keyof PageSettings['margins'], value: string) {
  const mm = Math.min(80, Math.max(0, Number(value) || 0))
  patch({ margins: { ...page.value.margins, [side]: mm } })
}

const sizeOptions = [
  ...Object.entries(paperSizes).map(([id, size]) => ({ id, label: size.label })),
  { id: 'custom', label: 'Custom' },
]
</script>

<template>
  <div class="page-setup">
    <fieldset class="ps-group">
      <legend class="ps-legend">Layout</legend>
      <div class="segmented" role="radiogroup" :aria-label="'Page layout'">
        <button
          v-for="mode in ['paginated', 'continuous'] as LayoutMode[]"
          :key="mode"
          type="button"
          role="radio"
          :aria-checked="page.layout === mode"
          @click="patch({ layout: mode })"
        >
          {{ mode === 'paginated' ? 'Pages' : 'Continuous' }}
        </button>
      </div>
    </fieldset>

    <div class="ps-row">
      <label :for="`${idPrefix}-size`" class="ps-label">Paper size</label>
      <Select :model-value="page.size" @update:model-value="patch({ size: $event as PaperSizeId })">
        <SelectTrigger :id="`${idPrefix}-size`" size="sm" class="h-8 w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem v-for="option in sizeOptions" :key="option.id" :value="option.id">{{
            option.label
          }}</SelectItem>
        </SelectContent>
      </Select>
    </div>

    <div v-if="page.size === 'custom'" class="grid grid-cols-2 gap-2">
      <label class="ps-field">
        <span class="ps-label">Width (mm)</span>
        <input
          class="field h-8"
          type="number"
          min="50"
          max="600"
          :value="page.customWidthMm"
          @change="
            patch({ customWidthMm: clampMm(Number(($event.target as HTMLInputElement).value)) })
          "
        />
      </label>
      <label class="ps-field">
        <span class="ps-label">Height (mm)</span>
        <input
          class="field h-8"
          type="number"
          min="50"
          max="600"
          :value="page.customHeightMm"
          @change="
            patch({ customHeightMm: clampMm(Number(($event.target as HTMLInputElement).value)) })
          "
        />
      </label>
    </div>

    <fieldset class="ps-group">
      <legend class="ps-legend">Orientation</legend>
      <div class="segmented" role="radiogroup" aria-label="Orientation">
        <button
          v-for="value in ['portrait', 'landscape'] as Orientation[]"
          :key="value"
          type="button"
          role="radio"
          :aria-checked="page.orientation === value"
          @click="patch({ orientation: value })"
        >
          {{ value === 'portrait' ? 'Portrait' : 'Landscape' }}
        </button>
      </div>
    </fieldset>

    <fieldset class="ps-group">
      <legend class="ps-legend">Template</legend>
      <div class="template-grid" role="radiogroup" aria-label="Paper template">
        <button
          v-for="template in paperTemplates"
          :key="template.id"
          type="button"
          role="radio"
          class="template-option"
          :aria-checked="page.template === template.id"
          :title="template.description"
          @click="patch({ template: template.id as PaperTemplate })"
        >
          <span class="template-swatch" :data-template="template.id" aria-hidden="true" />
          <span>{{ template.label }}</span>
        </button>
      </div>
    </fieldset>

    <fieldset class="ps-group">
      <legend class="ps-legend">Paper colour</legend>
      <div class="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Paper colour">
        <button
          v-for="color in paperColors"
          :key="color.id"
          type="button"
          role="radio"
          class="paper-swatch"
          :aria-checked="page.color === color.value"
          :aria-label="color.label"
          :title="color.label"
          :style="{ background: color.value ?? 'var(--paper)' }"
          @click="patch({ color: color.value })"
        />
        <label class="ml-1 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          Custom
          <input
            type="color"
            class="h-6 w-9 cursor-pointer rounded border border-input bg-transparent"
            :value="page.color ?? '#fffdf8'"
            aria-label="Custom paper colour"
            @change="patch({ color: ($event.target as HTMLInputElement).value })"
          />
        </label>
      </div>
    </fieldset>

    <fieldset class="ps-group">
      <legend class="ps-legend">Margins (mm)</legend>
      <div class="grid grid-cols-4 gap-1.5">
        <label
          v-for="side in ['top', 'right', 'bottom', 'left'] as const"
          :key="side"
          class="ps-field"
        >
          <span class="ps-label capitalize">{{ side }}</span>
          <input
            class="field h-8 px-1.5 text-center tabular-nums"
            type="number"
            min="0"
            max="80"
            :value="page.margins[side]"
            @change="setMargin(side, ($event.target as HTMLInputElement).value)"
          />
        </label>
      </div>
    </fieldset>
    <p class="text-2xs text-muted-foreground">{{ describePage(page) }}</p>
  </div>
</template>

<style scoped>
.page-setup {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
}
.ps-group {
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
}
.ps-legend,
.ps-label {
  display: block;
  margin-bottom: 0.3rem;
  font-size: 0.6875rem;
  font-weight: 500;
  color: var(--muted-foreground);
}
.ps-field {
  display: flex;
  flex-direction: column;
}
.segmented {
  display: inline-flex;
  width: 100%;
  padding: 2px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
.segmented button {
  flex: 1;
  height: 1.625rem;
  border-radius: calc(var(--radius) - 2px);
  font-size: 0.75rem;
  color: var(--muted-foreground);
}
.segmented button[aria-checked='true'] {
  background: var(--selected);
  color: var(--primary);
  font-weight: 500;
}
.template-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.375rem;
}
.template-option {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.25rem;
  padding: 0.25rem 0;
  border-radius: var(--radius);
  font-size: 0.625rem;
  color: var(--muted-foreground);
}
.template-option[aria-checked='true'] {
  color: var(--primary);
  font-weight: 600;
}
.template-option[aria-checked='true'] .template-swatch {
  outline: 2px solid var(--ring);
  outline-offset: 1px;
}
.template-swatch {
  width: 100%;
  aspect-ratio: 3 / 4;
  border: 1px solid var(--border-strong);
  border-radius: 2px;
  background-color: var(--paper);
  --r: color-mix(in srgb, var(--primary) 30%, transparent);
}
.template-swatch[data-template='ruled'] {
  background-image: repeating-linear-gradient(to bottom, transparent 0 5px, var(--r) 5px 6px);
}
.template-swatch[data-template='narrow'] {
  background-image: repeating-linear-gradient(to bottom, transparent 0 4px, var(--r) 4px 5px);
}
.template-swatch[data-template='wide'] {
  background-image: repeating-linear-gradient(to bottom, transparent 0 7px, var(--r) 7px 8px);
}
.template-swatch[data-template='dotted'] {
  background-image: radial-gradient(circle, var(--r) 0.8px, transparent 1px);
  background-size: 5px 5px;
}
.template-swatch[data-template='grid'] {
  background-image:
    linear-gradient(to right, var(--r) 1px, transparent 1px),
    linear-gradient(to bottom, var(--r) 1px, transparent 1px);
  background-size: 5px 5px;
}
.paper-swatch {
  width: 1.5rem;
  height: 1.5rem;
  border-radius: 3px;
  border: 1px solid var(--border-strong);
}
.paper-swatch[aria-checked='true'] {
  outline: 2px solid var(--ring);
  outline-offset: 1px;
}
</style>

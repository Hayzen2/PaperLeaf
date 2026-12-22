<script setup lang="ts">
import { computed } from 'vue'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import {
  paperSizes,
  paperTemplates,
  type Orientation,
  type PageSettings,
  type PaperSizeId,
} from '@/features/paper/paper'
import { defaultSpacing } from '@/features/paper/guidelines'
import { LINE_SPACING_MM } from '../pageSettings'

/** Paper settings for handwritten pages: template, size, orientation, spacing, margins. */
const props = defineProps<{
  modelValue: PageSettings
  idPrefix: string
  showMargins?: boolean
}>()
const emit = defineEmits<{ patch: [changes: Partial<PageSettings>] }>()

const page = computed(() => props.modelValue)
const sizeOptions = Object.entries(paperSizes).map(([id, size]) => ({ id, label: size.label }))
const autoSpacingMm = computed(
  () => Math.round((defaultSpacing(page.value.template) / (96 / 25.4)) * 10) / 10,
)
const spacingMm = computed(() => page.value.lineSpacingMm ?? autoSpacingMm.value)

function setMargin(side: keyof PageSettings['margins'], value: string) {
  const mm = Math.min(60, Math.max(0, Number(value) || 0))
  emit('patch', { margins: { ...page.value.margins, [side]: mm } })
}
</script>

<template>
  <div class="paper-controls">
    <div class="pc-grid" role="radiogroup" aria-label="Paper">
      <button
        v-for="template in paperTemplates"
        :key="template.id"
        type="button"
        role="radio"
        class="pc-option"
        :aria-checked="page.template === template.id"
        :title="template.description"
        @click="emit('patch', { template: template.id, lineSpacingMm: null })"
      >
        <span class="pc-swatch" :data-template="template.id" aria-hidden="true" />
        <span>{{ template.label }}</span>
      </button>
    </div>

    <div class="mt-3 grid grid-cols-2 gap-2">
      <label class="pc-field">
        <span class="pc-label">Size</span>
        <Select
          :model-value="page.size === 'custom' ? 'A4' : page.size"
          @update:model-value="emit('patch', { size: $event as PaperSizeId })"
        >
          <SelectTrigger :id="`${idPrefix}-size`" class="h-8 w-full" aria-label="Paper size">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem v-for="option in sizeOptions" :key="option.id" :value="option.id">
              {{ option.label }}
            </SelectItem>
          </SelectContent>
        </Select>
      </label>
      <div class="pc-field">
        <span class="pc-label">Orientation</span>
        <div class="pc-segmented" role="radiogroup" aria-label="Orientation">
          <button
            v-for="value in ['portrait', 'landscape'] as Orientation[]"
            :key="value"
            type="button"
            role="radio"
            :aria-checked="page.orientation === value"
            @click="emit('patch', { orientation: value })"
          >
            {{ value === 'portrait' ? 'Portrait' : 'Landscape' }}
          </button>
        </div>
      </div>
    </div>

    <div class="mt-3 flex items-center justify-between">
      <span class="pc-label">Line spacing</span>
      <span class="text-2xs tabular-nums">
        {{ spacingMm.toFixed(1) }} mm
        <button
          v-if="page.lineSpacingMm !== null"
          type="button"
          class="ml-1 text-primary underline-offset-2 hover:underline"
          @click="emit('patch', { lineSpacingMm: null })"
        >
          Reset
        </button>
      </span>
    </div>
    <Slider
      class="mt-2"
      :model-value="[spacingMm]"
      :min="LINE_SPACING_MM[0]"
      :max="LINE_SPACING_MM[1]"
      :step="0.1"
      aria-label="Line spacing in millimetres"
      :disabled="page.template === 'blank'"
      @update:model-value="(v) => v && emit('patch', { lineSpacingMm: v[0]! })"
    />

    <label class="mt-3 flex items-center justify-between text-xs">
      <span>Margin line</span>
      <Switch
        :model-value="page.marginLine"
        aria-label="Margin line"
        @update:model-value="(v) => emit('patch', { marginLine: Boolean(v) })"
      />
    </label>

    <fieldset v-if="showMargins" class="mt-3">
      <legend class="pc-label mb-1.5">Margins (mm)</legend>
      <div class="grid grid-cols-4 gap-1.5">
        <label
          v-for="side in ['top', 'right', 'bottom', 'left'] as const"
          :key="side"
          class="pc-margin"
        >
          <span class="capitalize">{{ side }}</span>
          <input
            :id="`${idPrefix}-m-${side}`"
            type="number"
            min="0"
            max="60"
            step="1"
            inputmode="numeric"
            :value="page.margins[side]"
            :aria-label="`${side} margin in millimetres`"
            @change="setMargin(side, ($event.target as HTMLInputElement).value)"
          />
        </label>
      </div>
    </fieldset>
  </div>
</template>

<style scoped>
.pc-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.375rem;
}
.pc-option {
  display: grid;
  gap: 0.25rem;
  justify-items: center;
  padding: 0.25rem;
  border-radius: calc(var(--radius) - 1px);
  font: 500 0.6875rem/1.2 var(--font-ui);
  color: var(--foreground);
}
.pc-option:hover {
  background: var(--hover);
}
.pc-option[aria-checked='true'] {
  background: var(--selected);
  color: var(--primary);
}
.pc-swatch {
  width: 100%;
  height: 2rem;
  border: 1px solid var(--border-strong);
  border-radius: 2px;
  background-color: var(--paper);
  --r: color-mix(in srgb, var(--primary) 35%, transparent);
}
.pc-swatch[data-template='ruled'] {
  background-image: repeating-linear-gradient(to bottom, transparent 0 5px, var(--r) 5px 6px);
}
.pc-swatch[data-template='narrow'] {
  background-image: repeating-linear-gradient(to bottom, transparent 0 3px, var(--r) 3px 4px);
}
.pc-swatch[data-template='wide'] {
  background-image: repeating-linear-gradient(to bottom, transparent 0 8px, var(--r) 8px 9px);
}
.pc-swatch[data-template='dotted'] {
  background-image: radial-gradient(circle, var(--r) 0.9px, transparent 1.1px);
  background-size: 5px 5px;
}
.pc-swatch[data-template='grid'] {
  background-image:
    linear-gradient(to right, var(--r) 1px, transparent 1px),
    linear-gradient(to bottom, var(--r) 1px, transparent 1px);
  background-size: 5px 5px;
}
.pc-field {
  display: grid;
  gap: 0.25rem;
}
.pc-label {
  font: 500 0.6875rem var(--font-ui);
  color: var(--muted-foreground);
}
.pc-segmented {
  display: flex;
  height: 2rem;
  padding: 2px;
  border: 1px solid var(--input);
  border-radius: var(--radius);
}
.pc-segmented button {
  flex: 1;
  border-radius: calc(var(--radius) - 2px);
  font: 500 0.6875rem var(--font-ui);
}
.pc-segmented button[aria-checked='true'] {
  background: var(--selected);
  color: var(--primary);
}
.pc-margin {
  display: grid;
  gap: 2px;
  font: 400 0.625rem var(--font-ui);
  color: var(--muted-foreground);
}
.pc-margin input {
  width: 100%;
  height: 1.75rem;
  padding: 0 0.375rem;
  border: 1px solid var(--input);
  border-radius: calc(var(--radius) - 2px);
  background: transparent;
  color: var(--foreground);
  font: 400 0.75rem var(--font-ui);
  font-variant-numeric: tabular-nums;
}
</style>

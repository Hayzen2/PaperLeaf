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
import { type FontId, fontOptions } from '@/features/editor/fonts'
import type { ToolbarDock } from '../../settings'
import { useSettingsStore } from '../../settingsStore'
import SegmentedControl from '../SegmentedControl.vue'
import SettingRow from '../SettingRow.vue'

const store = useSettingsStore()
const s = computed(() => store.settings)

const toolbarPositions: { id: ToolbarDock; label: string }[] = [
  { id: 'top', label: 'Top' },
  { id: 'bottom', label: 'Bottom' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
]
</script>

<template>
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
    <SegmentedControl
      v-model="store.settings.inkToolbarDock"
      label="Toolbar position"
      :options="toolbarPositions"
    />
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

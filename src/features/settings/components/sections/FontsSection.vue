<script setup lang="ts">
import { computed } from 'vue'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { fontById, type FontId, fontOptions, fontSizes, lineHeights } from '@/features/editor/fonts'
import { useSettingsStore } from '../../settingsStore'
import SegmentedControl from '../SegmentedControl.vue'
import { setDefaultFont } from '../settingOptions'
import SettingRow from '../SettingRow.vue'

const store = useSettingsStore()
const s = computed(() => store.settings)

const lineSpacingOptions = lineHeights.map((height) => ({ id: height, label: String(height) }))
</script>

<template>
  <SettingRow
    label="Document font"
    description="Bundled fonts load only when used; nothing is fetched from the internet."
  >
    <Select :model-value="s.defaultFont" @update:model-value="setDefaultFont($event as FontId)">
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
    <SegmentedControl
      v-model="store.settings.defaultLineHeight"
      label="Line spacing"
      :options="lineSpacingOptions"
    />
  </SettingRow>
  <div
    class="type-preview"
    :style="{
      fontFamily: fontById(s.defaultFont).stack,
      fontSize: `${s.defaultFontSize}px`,
      lineHeight: s.defaultLineHeight,
    }"
  >
    <p class="mb-1 font-semibold" style="font-size: 1.3em">The reading room at low tide</p>
    <p>
      The archive opened at six, when the tide was furthest out and the reading room smelled of wet
      stone.
    </p>
  </div>
</template>

<style scoped>
.type-preview {
  margin-top: 0.75rem;
  padding: 1rem 1.25rem;
  border: 1px solid var(--border);
  border-radius: 2px;
  background: var(--paper);
}
</style>

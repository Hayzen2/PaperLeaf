<script setup lang="ts">
import { computed } from 'vue'
import { FileType } from '@lucide/vue'
import { Switch } from '@/components/ui/switch'
import { useSettingsStore } from '../../settingsStore'
import SegmentedControl from '../SegmentedControl.vue'
import { interfaceSizeOptions, setDefaultFont } from '../settingOptions'
import SettingRow from '../SettingRow.vue'

const store = useSettingsStore()
const s = computed(() => store.settings)
</script>

<template>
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
    <SegmentedControl
      v-model="store.settings.uiScale"
      label="Interface size"
      :options="interfaceSizeOptions"
    />
  </SettingRow>
  <SettingRow
    label="Legible document font"
    description="Atkinson Hyperlegible was designed for readers with low vision."
  >
    <button
      type="button"
      class="btn-quiet h-8 px-3"
      :aria-pressed="s.defaultFont === 'atkinson'"
      @click="setDefaultFont(s.defaultFont === 'atkinson' ? 'literata' : 'atkinson')"
    >
      <FileType class="size-3.5" aria-hidden="true" />
      {{ s.defaultFont === 'atkinson' ? 'Using Atkinson' : 'Use Atkinson' }}
    </button>
  </SettingRow>
</template>

<script setup lang="ts">
import { Switch } from '@/components/ui/switch'
import { useSettingsStore } from '../../settingsStore'
import SegmentedControl from '../SegmentedControl.vue'
import { interfaceSizeOptions, themeOptions } from '../settingOptions'
import SettingRow from '../SettingRow.vue'

const store = useSettingsStore()
</script>

<template>
  <SettingRow label="Theme">
    <SegmentedControl v-model="store.settings.theme" label="Theme" :options="themeOptions" />
  </SettingRow>
  <SettingRow label="Interface size" description="Scales the interface text and controls.">
    <SegmentedControl
      v-model="store.settings.uiScale"
      label="Interface size"
      :options="interfaceSizeOptions"
    />
  </SettingRow>
  <SettingRow
    label="Reduce motion"
    description="Turns off transitions. Your system preference is always respected."
  >
    <Switch v-model="store.settings.reduceMotion" aria-label="Reduce motion" />
  </SettingRow>
</template>

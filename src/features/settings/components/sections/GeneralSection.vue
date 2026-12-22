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
import type { ThemePreference } from '../../settings'
import { useSettingsStore } from '../../settingsStore'
import { themeOptions } from '../settingOptions'
import SettingRow from '../SettingRow.vue'

const store = useSettingsStore()
const s = computed(() => store.settings)
</script>

<template>
  <SettingRow label="Theme" description="Light, dark, or follow the operating system.">
    <Select
      :model-value="s.theme"
      @update:model-value="store.settings.theme = $event as ThemePreference"
    >
      <SelectTrigger size="sm" class="h-8 w-40" aria-label="Theme"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem v-for="theme in themeOptions" :key="theme.id" :value="theme.id">{{
          theme.label
        }}</SelectItem>
      </SelectContent>
    </Select>
  </SettingRow>
  <SettingRow label="Reopen documents" description="Restore your open tabs when Paperleaf starts.">
    <Switch v-model="store.settings.restoreSession" aria-label="Reopen documents" />
  </SettingRow>
  <SettingRow
    label="Confirm before moving to Trash"
    description="Items in Trash can always be restored."
  >
    <Switch v-model="store.settings.confirmTrash" aria-label="Confirm before moving to Trash" />
  </SettingRow>
  <SettingRow
    label="Version snapshots"
    :description="`Save a version every ${s.versionIntervalMinutes} minutes while writing.`"
    stacked
  >
    <Slider
      :model-value="[s.versionIntervalMinutes]"
      :min="2"
      :max="60"
      :step="1"
      aria-label="Minutes between versions"
      @update:model-value="(v) => v && (store.settings.versionIntervalMinutes = v[0]!)"
    />
  </SettingRow>
  <SettingRow label="Reset all settings" description="Documents are not affected.">
    <button type="button" class="btn-quiet h-8 px-3" @click="store.reset()">Reset</button>
  </SettingRow>
</template>

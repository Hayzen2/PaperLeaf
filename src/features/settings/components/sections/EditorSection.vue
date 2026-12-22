<script setup lang="ts">
import { computed } from 'vue'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { useSettingsStore } from '../../settingsStore'
import SettingRow from '../SettingRow.vue'

const store = useSettingsStore()
const s = computed(() => store.settings)
</script>

<template>
  <SettingRow
    label="Autosave delay"
    :description="`Changes are saved ${s.autosaveDelayMs} ms after you stop typing.`"
    stacked
  >
    <Slider
      :model-value="[s.autosaveDelayMs]"
      :min="200"
      :max="3000"
      :step="100"
      aria-label="Autosave delay"
      @update:model-value="(v) => v && (store.settings.autosaveDelayMs = v[0]!)"
    />
  </SettingRow>
  <SettingRow label="Code line numbers" description="Default for new code blocks.">
    <Switch v-model="store.settings.codeLineNumbers" aria-label="Code line numbers" />
  </SettingRow>
  <SettingRow
    label="Wrap long code lines"
    description="Default for new code blocks. Line numbers hide while wrapping."
  >
    <Switch v-model="store.settings.codeWrap" aria-label="Wrap long code lines" />
  </SettingRow>
  <SettingRow
    label="Spelling in code"
    description="Spelling, autocomplete and autocorrect are always off inside code blocks and inline code."
  >
    <span class="text-xs text-muted-foreground">Always off</span>
  </SettingRow>
</template>

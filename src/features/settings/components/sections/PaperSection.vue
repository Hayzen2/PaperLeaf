<script setup lang="ts">
import PageSetup from '@/features/paper/PageSetup.vue'
import { useSettingsStore } from '../../settingsStore'

const store = useSettingsStore()
</script>

<template>
  <p class="mb-3 text-xs text-muted-foreground">
    Defaults for documents without their own page setup. Change a single document from its
    Properties panel.
  </p>
  <div class="max-w-sm">
    <PageSetup v-model="store.settings.defaultPage" id-prefix="default-page" />
  </div>
</template>

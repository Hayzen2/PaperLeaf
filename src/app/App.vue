<script setup lang="ts">
import { computed } from 'vue'
import { SidebarProvider } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { useAppearance, isDarkMode } from '@/features/settings/theme'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import WorkspaceShell from '@/features/workspace/components/WorkspaceShell.vue'

useAppearance()
const workspace = useWorkspaceStore()
const libraryOpen = computed({
  get: () => workspace.layout.libraryOpen && !workspace.zen,
  set: (value: boolean) => (workspace.layout.libraryOpen = value),
})
</script>

<template>
  <SidebarProvider v-model:open="libraryOpen">
    <WorkspaceShell />
  </SidebarProvider>
  <Toaster
    :theme="isDarkMode ? 'dark' : 'light'"
    position="bottom-right"
    :offset="40"
    :visible-toasts="3"
    close-button
  />
</template>

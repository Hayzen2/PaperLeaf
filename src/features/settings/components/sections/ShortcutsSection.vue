<script setup lang="ts">
import { shortcutGroups } from '@/features/workspace/shortcuts'
import { shortcutLabel } from '@/lib/platform'
</script>

<template>
  <section v-for="group in shortcutGroups" :key="group.title" class="mb-5">
    <h3 class="mb-1.5 text-xs font-semibold text-muted-foreground">{{ group.title }}</h3>
    <table class="shortcut-table">
      <tbody>
        <tr v-for="item in group.items" :key="item.label">
          <td>{{ item.label }}</td>
          <td class="text-right">
            <kbd v-for="(key, i) in item.keys" :key="i" class="kbd ml-1">{{
              shortcutLabel(key)
            }}</kbd>
          </td>
        </tr>
      </tbody>
    </table>
  </section>
</template>

<style scoped>
.shortcut-table {
  width: 100%;
  font-size: 0.8125rem;
  border-collapse: collapse;
}
.shortcut-table td {
  padding: 0.375rem 0;
  border-bottom: 1px solid var(--border);
}
</style>

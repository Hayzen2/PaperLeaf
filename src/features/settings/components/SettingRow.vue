<script setup lang="ts">
defineProps<{ label: string; description?: string; for?: string; stacked?: boolean }>()
</script>

<template>
  <div class="setting-row" :class="{ stacked }">
    <div class="min-w-0">
      <label v-if="$props.for" :for="$props.for" class="setting-label">{{ label }}</label>
      <p v-else class="setting-label">{{ label }}</p>
      <p v-if="description" class="setting-desc">{{ description }}</p>
    </div>
    <div class="setting-control">
      <slot />
    </div>
  </div>
</template>

<style scoped>
.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.5rem;
  padding: 0.75rem 0;
  border-bottom: 1px solid var(--border);
}
.setting-row:last-child {
  border-bottom: 0;
}
.setting-row.stacked {
  flex-direction: column;
  align-items: stretch;
  gap: 0.6rem;
}
.setting-label {
  font-size: 0.8125rem;
  font-weight: 500;
}
.setting-desc {
  margin-top: 0.125rem;
  font-size: 0.75rem;
  color: var(--muted-foreground);
  max-width: 34rem;
}
.setting-control {
  flex: none;
}
.stacked .setting-control {
  flex: auto;
}
@media (max-width: 520px) {
  .setting-row {
    flex-direction: column;
    align-items: stretch;
    gap: 0.5rem;
  }
}
</style>

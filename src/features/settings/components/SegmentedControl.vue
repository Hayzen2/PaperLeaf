<script setup lang="ts" generic="Value extends string | number">
defineProps<{ label: string; options: readonly { id: Value; label: string }[] }>()
const model = defineModel<Value>({ required: true })
</script>

<template>
  <div class="segmented" role="radiogroup" :aria-label="label">
    <button
      v-for="option in options"
      :key="option.id"
      type="button"
      role="radio"
      :aria-checked="model === option.id"
      @click="model = option.id"
    >
      {{ option.label }}
    </button>
  </div>
</template>

<style scoped>
.segmented {
  display: inline-flex;
  padding: 2px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
.segmented button {
  height: 1.75rem;
  padding: 0 0.65rem;
  border-radius: calc(var(--radius) - 2px);
  font-size: 0.75rem;
  color: var(--muted-foreground);
}
.segmented button[aria-checked='true'] {
  background: var(--selected);
  color: var(--primary);
  font-weight: 500;
}
</style>

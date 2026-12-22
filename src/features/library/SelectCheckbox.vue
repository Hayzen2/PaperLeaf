<script setup lang="ts">
import { computed } from 'vue'

/**
 * A lightweight checkbox for selecting library items. It looks and behaves
 * like the shared shadcn-vue Checkbox (same classes, `role="checkbox"`,
 * `data-state`, Enter does nothing, Space and click activate), but it is a
 * single element with no slots and no animation presence check. In large
 * libraries the shared component re-rendered every row on each selection
 * change and read the indicator's computed style whenever a box changed,
 * which made selecting slow. The parent handles the click and decides what
 * selecting means.
 */
const props = defineProps<{ checked: boolean | 'indeterminate' }>()
const state = computed(() =>
  props.checked === 'indeterminate' ? 'indeterminate' : props.checked ? 'checked' : 'unchecked',
)
</script>

<template>
  <button
    type="button"
    role="checkbox"
    data-slot="checkbox"
    :aria-checked="checked === 'indeterminate' ? 'mixed' : checked"
    :data-state="state"
    class="row-check peer border-input data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=checked]:border-primary focus-visible:border-ring focus-visible:ring-ring/50 size-4 shrink-0 rounded-[4px] border transition-shadow outline-none focus-visible:ring-3"
    @keydown.enter.prevent
  >
    <!-- Always rendered and shown by state, so toggling changes one attribute
         instead of adding or removing the icon. -->
    <span data-slot="checkbox-indicator" class="grid place-content-center text-current">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        class="size-3.5"
        aria-hidden="true"
      >
        <path d="M20 6 9 17l-5-5" />
      </svg>
    </span>
  </button>
</template>

<style scoped>
.row-check[data-state='unchecked'] svg {
  visibility: hidden;
}
</style>

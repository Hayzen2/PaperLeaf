<script setup lang="ts">
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { shortcutLabel } from '@/lib/platform'

/**
 * Compact icon button for toolbars: always has an accessible name, a tooltip
 * with its shortcut, and exposes toggled state via aria-pressed.
 */
const props = withDefaults(
  defineProps<{
    label: string
    shortcut?: string
    pressed?: boolean | null
    disabled?: boolean
    side?: 'top' | 'bottom' | 'left' | 'right'
    size?: 'sm' | 'md'
  }>(),
  { pressed: null, shortcut: undefined, side: 'bottom', size: 'md' },
)
defineEmits<{ click: [event: MouseEvent] }>()
</script>

<template>
  <Tooltip>
    <TooltipTrigger as-child>
      <button
        type="button"
        class="tool-button"
        :data-size="size"
        :aria-label="label"
        :aria-pressed="props.pressed === null ? undefined : props.pressed"
        :aria-keyshortcuts="shortcut ? shortcut.replace('Mod', 'Control') : undefined"
        :disabled="disabled"
        @mousedown.prevent
        @click="$emit('click', $event)"
      >
        <slot />
      </button>
    </TooltipTrigger>
    <TooltipContent :side="side">
      {{ label }}
      <span v-if="shortcut" class="ml-1.5 text-muted-foreground">{{
        shortcutLabel(shortcut)
      }}</span>
    </TooltipContent>
  </Tooltip>
</template>

<style scoped>
.tool-button {
  position: relative;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 0.25rem;
  min-width: 2rem;
  height: 2rem;
  padding: 0 0.375rem;
  border-radius: calc(var(--radius) - 1px);
  color: var(--foreground);
  transition:
    background-color var(--dur-fast) var(--ease-out),
    color var(--dur-fast) var(--ease-out);
}
.tool-button[data-size='sm'] {
  min-width: 1.75rem;
  height: 1.75rem;
}
.tool-button :deep(svg) {
  width: 1rem;
  height: 1rem;
}
.tool-button:hover:not(:disabled) {
  background: var(--hover);
}
.tool-button[aria-pressed='true'] {
  background: var(--selected);
  color: var(--primary);
}
.tool-button:disabled {
  opacity: 0.4;
}
:global(html[data-targets='large']) .tool-button {
  min-width: 2.5rem;
  height: 2.5rem;
}
@media (pointer: coarse) {
  .tool-button {
    min-width: 2.5rem;
    height: 2.5rem;
  }
}
</style>

<script setup lang="ts">
import { ref } from 'vue'

/**
 * Keyboard- and pointer-operable splitter. `edge` is the side of the panel
 * the handle sits on, so dragging away from the panel grows it.
 */
const props = defineProps<{
  label: string
  value: number
  min: number
  max: number
  edge: 'right' | 'left'
  controls?: string
  /** Sits over an existing panel border instead of drawing its own. */
  flush?: boolean
}>()
const emit = defineEmits<{ resize: [value: number]; active: [active: boolean]; reset: [] }>()
const dragging = ref(false)
let startX = 0
let startValue = 0

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0) return
  event.preventDefault()
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  startX = event.clientX
  startValue = props.value
  dragging.value = true
  emit('active', true)
}

function onPointerMove(event: PointerEvent) {
  if (!dragging.value) return
  const delta = event.clientX - startX
  emit('resize', startValue + (props.edge === 'right' ? delta : -delta))
}

function onPointerUp() {
  if (!dragging.value) return
  dragging.value = false
  emit('active', false)
}

function onKeydown(event: KeyboardEvent) {
  const step = event.shiftKey ? 48 : 16
  const grow = props.edge === 'right' ? 'ArrowRight' : 'ArrowLeft'
  const shrink = props.edge === 'right' ? 'ArrowLeft' : 'ArrowRight'
  if (event.key === grow) emit('resize', props.value + step)
  else if (event.key === shrink) emit('resize', props.value - step)
  else if (event.key === 'Home') emit('resize', props.min)
  else if (event.key === 'End') emit('resize', props.max)
  else return
  event.preventDefault()
}
</script>

<template>
  <div
    class="resize-handle no-print"
    :class="[edge, { dragging, flush }]"
    role="separator"
    aria-orientation="vertical"
    :aria-label="label"
    :aria-valuenow="value"
    :aria-valuemin="min"
    :aria-valuemax="max"
    :aria-controls="controls"
    tabindex="0"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @lostpointercapture="onPointerUp"
    @dblclick="emit('reset')"
    @keydown="onKeydown"
  />
</template>

<style scoped>
.resize-handle {
  position: relative;
  z-index: 5;
  flex: none;
  width: 1px;
  background: var(--border);
  cursor: col-resize;
  touch-action: none;
}
.resize-handle.flush {
  margin-left: -1px;
  background: transparent;
}
.resize-handle::before {
  content: '';
  position: absolute;
  inset: 0 -4px;
}
.resize-handle::after {
  content: '';
  position: absolute;
  inset: 0 -1px;
  background: var(--primary);
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease-out);
}
.resize-handle:hover::after,
.resize-handle.dragging::after,
.resize-handle:focus-visible::after {
  opacity: 1;
}
.resize-handle:focus-visible {
  outline: none;
}
@media (pointer: coarse) {
  .resize-handle::before {
    inset: 0 -10px;
  }
}
</style>

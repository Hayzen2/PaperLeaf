<script setup lang="ts">
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { computed, onMounted, ref } from 'vue'
import { GripHorizontal } from '@lucide/vue'
import { createId } from '../../lib/id'
import { useWorkspaceStore } from '../workspace/workspaceStore'
import { normalizeInkPaper } from '../paper/guidelines'
import { useInkStore } from './inkStore'
import InkSurface from './InkSurface.vue'
import type { EncodedStroke } from './types'

/**
 * Handwriting area inside a typed document. Drawing lives in InkSurface;
 * this node view stores strokes in the node so undo/redo covers them, and
 * adds the height handle.
 */
const props = defineProps(nodeViewProps)

const ink = useInkStore()
const workspace = useWorkspaceStore()

const root = ref<{ $el: HTMLElement } | null>(null)
const blockId = computed(() => (props.node.attrs.id as string) || 'ink')
const height = computed(() => Number(props.node.attrs.height) || 360)
const zoom = computed(() => ink.zoomOf(blockId.value))
const active = computed(() => workspace.mode === 'handwriting' && props.editor.isEditable)

// Raw attribute references stay identical when another attribute changes, so
// switching paper does not redraw the ink and drawing does not touch the paper.
const rawStrokes = computed(() => (props.node.attrs.strokes as EncodedStroke[]) ?? [])
const rawPaper = computed(() => props.node.attrs.paper as unknown)
const paper = computed(() => normalizeInkPaper(rawPaper.value))

function onCommit(strokes: EncodedStroke[], extraHeight: number) {
  props.updateAttributes({
    strokes,
    ...(extraHeight ? { height: height.value + extraHeight } : {}),
  })
}

function setResizePreview(px: number | null) {
  const el = root.value?.$el
  if (!el) return
  if (px === null) el.style.removeProperty('--ink-h')
  else el.style.setProperty('--ink-h', `${px}px`)
}

// Height resize handle (pointer and keyboard).
let resizeFrom: { y: number; h: number } | null = null
function onResizeDown(event: PointerEvent) {
  resizeFrom = { y: event.clientY, h: height.value }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  event.preventDefault()
}
function onResizeMove(event: PointerEvent) {
  if (!resizeFrom) return
  setResizePreview(Math.max(160, Math.min(4000, resizeFrom.h + event.clientY - resizeFrom.y)))
}
function onResizeUp(event: PointerEvent) {
  if (!resizeFrom) return
  const next = Math.max(160, Math.min(4000, resizeFrom.h + event.clientY - resizeFrom.y))
  resizeFrom = null
  setResizePreview(null)
  props.updateAttributes({ height: Math.round(next) })
}
function onResizeKey(event: KeyboardEvent) {
  const step = event.shiftKey ? 120 : 40
  if (event.key === 'ArrowDown')
    props.updateAttributes({ height: Math.min(4000, height.value + step) })
  else if (event.key === 'ArrowUp')
    props.updateAttributes({ height: Math.max(160, height.value - step) })
  else return
  event.preventDefault()
}

onMounted(() => {
  if (!props.node.attrs.id) props.updateAttributes({ id: createId('ink') })
})
</script>

<template>
  <NodeViewWrapper
    ref="root"
    class="ink-block"
    :class="{ 'is-active': active, 'is-selected': selected }"
    data-drag-handle
  >
    <InkSurface
      :surface-id="blockId"
      :strokes="rawStrokes"
      :paper="paper"
      :zoom="zoom"
      :active="active"
      :view-height="height"
      label="Handwriting area"
      @commit="onCommit"
      @zoom="(z) => ink.setZoom(blockId, z)"
    />
    <div
      v-if="editor.isEditable"
      class="ink-resize"
      contenteditable="false"
      role="separator"
      tabindex="0"
      aria-orientation="horizontal"
      :aria-valuenow="height"
      aria-valuemin="160"
      aria-valuemax="4000"
      aria-label="Handwriting area height. Use arrow keys to resize."
      @pointerdown="onResizeDown"
      @pointermove="onResizeMove"
      @pointerup="onResizeUp"
      @keydown="onResizeKey"
    >
      <GripHorizontal class="size-3.5" aria-hidden="true" />
    </div>
  </NodeViewWrapper>
</template>

<style scoped>
.ink-block {
  position: relative;
  margin: 0.8em 0;
  border: 1px solid transparent;
  border-radius: 3px;
  transition: border-color var(--dur) var(--ease-out);
}
.ink-block.is-active {
  border: 1px dashed color-mix(in srgb, var(--primary) 45%, transparent);
}
.ink-block.is-selected {
  border-color: var(--primary);
}
.ink-resize {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 14px;
  color: var(--muted-foreground);
  cursor: ns-resize;
  opacity: 0;
  transition: opacity var(--dur) var(--ease-out);
  touch-action: none;
}
.ink-block:hover .ink-resize,
.ink-block.is-active .ink-resize,
.ink-resize:focus-visible {
  opacity: 1;
}
@media (hover: none) {
  .ink-resize {
    opacity: 1;
    height: 22px;
  }
}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import { guideColors, guideTile, MARGIN_X, type InkPaper } from '../paper/guidelines'

/**
 * Notebook guidelines for a handwriting area, drawn as an SVG pattern under
 * the ink canvases. It is a separate layer: strokes, erasing and clearing
 * never touch it, and drawing never redraws it. It only re-renders when the
 * paper, zoom, pan or theme changes, and the browser keeps it as vectors, so
 * it stays sharp at any zoom without a bitmap of its own.
 */
const props = defineProps<{
  paper: InkPaper
  blockId: string
  zoom: number
  pan: { x: number; y: number }
  dark: boolean
  /**
   * Full pages: the area the guidelines cover and the margin rule position,
   * in unzoomed page pixels. Handwriting areas cover everything.
   */
  area?: { left: number; top: number; width: number; height: number }
  marginX?: number
}>()

const tile = computed(() => guideTile(props.paper))
const colors = computed(() => guideColors(props.paper, props.dark))
const patternId = computed(() => `pl-paper-${props.blockId.replace(/[^\w-]/g, '')}`)
const transform = computed(() => {
  const ox = (props.area?.left ?? 0) * props.zoom + props.pan.x
  const oy = (props.area?.top ?? 0) * props.zoom + props.pan.y
  return `translate(${ox} ${oy}) scale(${props.zoom})`
})
const fill = computed(() =>
  props.area
    ? {
        x: props.area.left * props.zoom,
        y: props.area.top * props.zoom,
        width: Math.max(0, props.area.width * props.zoom),
        height: Math.max(0, props.area.height * props.zoom),
      }
    : { x: 0, y: 0, width: '100%', height: '100%' },
)
const marginX = computed(() => (props.marginX ?? MARGIN_X) * props.zoom + props.pan.x)
const marginW = computed(() => Math.max(1, props.paper.thickness * props.zoom))
</script>

<template>
  <svg
    v-if="tile || paper.margin"
    class="ink-paper"
    :data-template="paper.template"
    aria-hidden="true"
    focusable="false"
  >
    <template v-if="tile">
      <defs>
        <pattern
          :id="patternId"
          :width="tile.size"
          :height="tile.size"
          patternUnits="userSpaceOnUse"
          :patternTransform="transform"
        >
          <rect
            v-for="(r, i) in tile.rects"
            :key="i"
            :x="r.x"
            :y="r.y"
            :width="r.w"
            :height="r.h"
            :fill="colors.line"
          />
          <circle
            v-if="tile.dot"
            :cx="tile.dot.cx"
            :cy="tile.dot.cy"
            :r="tile.dot.r"
            :fill="colors.line"
          />
        </pattern>
      </defs>
      <rect v-bind="fill" :fill="`url(#${patternId})`" :opacity="colors.opacity" />
    </template>
    <rect
      v-if="paper.margin"
      class="ink-paper-margin"
      :x="marginX"
      y="0"
      :width="marginW"
      height="100%"
      :fill="colors.margin"
      :opacity="Math.min(1, colors.opacity + 0.25)"
    />
  </svg>
</template>

<style scoped>
.ink-paper {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
</style>

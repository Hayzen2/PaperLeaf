import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { readJson, writeJson } from '../../lib/persist'
import type { InkTool, ShapeKind } from './types'

const KEY = 'paperleaf.ink'

export const inkPalette = [
  { id: 'ink', label: 'Ink (follows theme)', value: 'ink' },
  { id: 'aubergine', label: 'Aubergine', value: '#78405c' },
  { id: 'rosewood', label: 'Rosewood', value: '#b76e72' },
  { id: 'navy', label: 'Navy', value: '#2f4a7a' },
  { id: 'forest', label: 'Forest', value: '#3d6b4c' },
  { id: 'amber', label: 'Amber', value: '#c9852a' },
  { id: 'yellow', label: 'Highlighter yellow', value: '#f2d65c' },
] as const

interface ToolPrefs {
  tool: InkTool
  color: string
  widths: Record<'pen' | 'pencil' | 'highlighter' | 'shape' | 'eraser' | 'smart', number>
  shape: ShapeKind
}

export const useInkStore = defineStore('ink', () => {
  const prefs = readJson<ToolPrefs>(KEY, {
    tool: 'pen',
    color: 'ink',
    widths: { pen: 2.4, pencil: 1.4, highlighter: 14, shape: 2, eraser: 14, smart: 2.4 },
    shape: 'rect',
  })
  const tool = ref<InkTool>(prefs.tool)
  const color = ref(prefs.color)
  const widths = ref({ ...prefs.widths })
  const shape = ref<ShapeKind>(prefs.shape)
  /** Ink block that last received input; zoom controls act on it. */
  const activeBlockId = ref<string | null>(null)
  /** Per-block view zoom, not persisted in the document. */
  const zoomByBlock = ref<Record<string, number>>({})
  /** True while a pointer is down on an ink canvas. */
  const drawing = ref(false)

  watch(
    [tool, color, widths, shape],
    () =>
      writeJson(KEY, {
        tool: tool.value,
        color: color.value,
        widths: widths.value,
        shape: shape.value,
      }),
    { deep: true },
  )

  function widthFor(current: InkTool = tool.value): number {
    if (current === 'lasso') return 1
    return widths.value[current] ?? 2
  }

  function setWidth(value: number) {
    if (tool.value === 'lasso') return
    widths.value[tool.value] = value
  }

  function zoomOf(blockId: string): number {
    return zoomByBlock.value[blockId] ?? 1
  }

  function setZoom(blockId: string | null, value: number) {
    if (!blockId) return
    zoomByBlock.value = {
      ...zoomByBlock.value,
      [blockId]: Math.min(3, Math.max(0.5, Math.round(value * 100) / 100)),
    }
  }

  return {
    tool,
    color,
    widths,
    shape,
    activeBlockId,
    zoomByBlock,
    drawing,
    widthFor,
    setWidth,
    zoomOf,
    setZoom,
  }
})

<script setup lang="ts">
import type { Editor } from '@tiptap/core'
import { computed } from 'vue'
import {
  Circle,
  Eraser,
  Highlighter,
  Lasso,
  Minus,
  MoveRight,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelTop,
  Pen,
  Pencil,
  PointerOff,
  Redo2,
  Shapes,
  Sparkles,
  Square,
  SquarePlus,
  Undo2,
  ZoomIn,
  ZoomOut,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from '@lucide/vue'
import ToolButton from '@/components/app/ToolButton.vue'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Separator } from '@/components/ui/separator'
import { useSettingsStore } from '@/features/settings/settingsStore'
import type { ToolbarDock } from '@/features/settings/settings'
import { inkPalette, useInkStore } from '../inkStore'
import { insertInkBlock } from '../inkCommands'
import PaperPopover from './PaperPopover.vue'
import { resolveInkColor } from '../drawing/strokeShape'
import { isDarkMode } from '@/features/settings/theme'
import type { InkTool, ShapeKind } from '../types'
import type { HistoryTarget } from '@/features/editor/editorBridgeStore'
import { useOverflowStrip } from '@/lib/useOverflowStrip'

/**
 * Works on the editor in a typed document, or on the given undo history on handwritten
 * pages.
 */
const props = defineProps<{ editor?: Editor | null; history?: HistoryTarget | null }>()
const ink = useInkStore()
const settings = useSettingsStore()

const dock = computed(() => settings.settings.inkToolbarDock)
const vertical = computed(() => dock.value === 'left' || dock.value === 'right')
const tooltipSide = computed<'top' | 'bottom' | 'left' | 'right'>(() =>
  dock.value === 'left'
    ? 'right'
    : dock.value === 'right'
      ? 'left'
      : dock.value === 'bottom'
        ? 'top'
        : 'bottom',
)

const horizontal = computed(() => !vertical.value)
const { strip, overflow, measure, scrollBy, onWheel } = useOverflowStrip(horizontal)

const tools: { id: InkTool; label: string; icon: unknown; key: string }[] = [
  { id: 'pen', label: 'Pen', icon: Pen, key: 'P' },
  { id: 'pencil', label: 'Pencil', icon: Pencil, key: 'N' },
  { id: 'highlighter', label: 'Highlighter', icon: Highlighter, key: 'H' },
  { id: 'eraser', label: 'Eraser', icon: Eraser, key: 'E' },
  { id: 'lasso', label: 'Lasso select', icon: Lasso, key: 'L' },
]

const shapes: { id: ShapeKind; label: string; icon: unknown }[] = [
  { id: 'line', label: 'Line', icon: Minus },
  { id: 'arrow', label: 'Arrow', icon: MoveRight },
  { id: 'rect', label: 'Rectangle', icon: Square },
  { id: 'ellipse', label: 'Ellipse', icon: Circle },
]

const widthRange = computed(() =>
  ink.tool === 'highlighter' ? [6, 40] : ink.tool === 'eraser' ? [6, 60] : [0.6, 12],
)
const currentWidth = computed(() => ink.widthFor())
const canUndo = computed(() =>
  props.editor ? props.editor.can().undo() : Boolean(props.history?.canUndo),
)
const canRedo = computed(() =>
  props.editor ? props.editor.can().redo() : Boolean(props.history?.canRedo),
)
function undo() {
  if (props.editor) props.editor.chain().focus().undo().run()
  else props.history?.undo()
}
function redo() {
  if (props.editor) props.editor.chain().focus().redo().run()
  else props.history?.redo()
}
const hasBlocks = computed(() => {
  let found = false
  props.editor?.state.doc.descendants((node) => {
    if (node.type.name === 'inkBlock') found = true
    return !found
  })
  return found
})

function addArea() {
  if (props.editor) ink.activeBlockId = insertInkBlock(props.editor)
}

function zoom(delta: number | null) {
  const id = ink.activeBlockId
  if (!id) return
  ink.setZoom(id, delta === null ? 1 : ink.zoomOf(id) * delta)
}

const dockOptions: { id: ToolbarDock; label: string; icon: unknown }[] = [
  { id: 'top', label: 'Top', icon: PanelTop },
  { id: 'bottom', label: 'Bottom', icon: PanelBottom },
  { id: 'left', label: 'Left', icon: PanelLeft },
  { id: 'right', label: 'Right', icon: PanelRight },
]
</script>

<template>
  <div
    class="ink-toolbar"
    :data-dock="dock"
    role="toolbar"
    aria-label="Handwriting tools"
    :aria-orientation="vertical ? 'vertical' : 'horizontal'"
  >
    <button
      v-if="overflow.start"
      type="button"
      class="ink-scroll start"
      tabindex="-1"
      aria-hidden="true"
      @mousedown.prevent
      @click="scrollBy(-1)"
    >
      <ChevronLeft class="size-4" />
    </button>
    <div ref="strip" class="ink-strip no-scrollbar" @scroll.passive="measure" @wheel="onWheel">
      <ToolButton
        v-for="tool in tools"
        :key="tool.id"
        :label="tool.label"
        :shortcut="tool.key"
        :side="tooltipSide"
        :pressed="ink.tool === tool.id"
        @click="ink.tool = tool.id"
      >
        <component :is="tool.icon" aria-hidden="true" />
      </ToolButton>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <button
            type="button"
            class="ink-chip"
            :aria-pressed="ink.tool === 'shape'"
            aria-label="Shape tool"
            @click="ink.tool = 'shape'"
          >
            <Shapes class="size-4" aria-hidden="true" />
            <ChevronDown class="size-3 opacity-60" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent :side="tooltipSide" class="w-40">
          <DropdownMenuLabel class="text-2xs text-muted-foreground">Shape</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            :model-value="ink.shape"
            @update:model-value="
              (value) => {
                ink.shape = value as ShapeKind
                ink.tool = 'shape'
              }
            "
          >
            <DropdownMenuRadioItem v-for="shape in shapes" :key="shape.id" :value="shape.id">
              <component :is="shape.icon" class="size-4" aria-hidden="true" /> {{ shape.label }}
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <ToolButton
        label="Smart Pen: handwriting to text"
        shortcut="S"
        :side="tooltipSide"
        :pressed="ink.tool === 'smart'"
        @click="ink.tool = 'smart'"
      >
        <Sparkles aria-hidden="true" />
        <span class="text-xs font-medium max-xl:hidden" :class="{ hidden: vertical }"
          >Smart Pen</span
        >
      </ToolButton>

      <Separator :orientation="vertical ? 'horizontal' : 'vertical'" class="ink-sep" />

      <Popover>
        <PopoverTrigger as-child>
          <button type="button" class="ink-chip" aria-label="Colour and stroke width">
            <span
              class="size-4 rounded-full border border-border-strong"
              :style="{ background: resolveInkColor(ink.color, isDarkMode) }"
              aria-hidden="true"
            />
            <span
              class="w-6 text-center text-2xs tabular-nums text-muted-foreground"
              :class="{ hidden: vertical }"
            >
              {{ currentWidth.toFixed(currentWidth < 10 ? 1 : 0) }}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent class="w-60 p-3" :side="tooltipSide">
          <p class="mb-2 text-2xs font-medium text-muted-foreground">Colour</p>
          <div class="grid grid-cols-7 gap-1.5" role="radiogroup" aria-label="Ink colour">
            <button
              v-for="swatch in inkPalette"
              :key="swatch.id"
              type="button"
              role="radio"
              class="ink-swatch"
              :aria-checked="ink.color === swatch.value"
              :aria-label="swatch.label"
              :title="swatch.label"
              :style="{ background: resolveInkColor(swatch.value, isDarkMode) }"
              @click="ink.color = swatch.value"
            />
          </div>
          <label class="mt-2 flex items-center gap-2 text-xs">
            <span class="text-muted-foreground">Custom</span>
            <input
              type="color"
              class="h-6 w-10 cursor-pointer rounded border border-input bg-transparent"
              :value="ink.color.startsWith('#') ? ink.color : '#352c33'"
              aria-label="Custom ink colour"
              @input="ink.color = ($event.target as HTMLInputElement).value"
            />
          </label>
          <div class="mt-3 flex items-center justify-between">
            <p class="text-2xs font-medium text-muted-foreground">Width</p>
            <span class="text-2xs tabular-nums">{{ currentWidth.toFixed(1) }} px</span>
          </div>
          <Slider
            class="mt-2"
            :model-value="[currentWidth]"
            :min="widthRange[0]"
            :max="widthRange[1]"
            :step="0.2"
            aria-label="Stroke width"
            :disabled="ink.tool === 'lasso'"
            @update:model-value="(v) => v && ink.setWidth(v[0]!)"
          />
          <label class="mt-3 flex items-center justify-between text-xs">
            <span>Pressure sensitivity</span>
            <Switch v-model="settings.settings.penPressure" aria-label="Pressure sensitivity" />
          </label>
          <label class="mt-2 flex items-center justify-between gap-3 text-xs">
            <span>Stylus only <span class="text-muted-foreground">(fingers scroll)</span></span>
            <Switch v-model="settings.settings.stylusOnly" aria-label="Stylus only" />
          </label>
        </PopoverContent>
      </Popover>

      <ToolButton
        label="Stylus only"
        :side="tooltipSide"
        :pressed="settings.settings.stylusOnly"
        @click="settings.settings.stylusOnly = !settings.settings.stylusOnly"
      >
        <PointerOff aria-hidden="true" />
      </ToolButton>

      <PaperPopover v-if="editor" :editor="editor" :side="tooltipSide" :compact="vertical" />
      <slot name="page" :side="tooltipSide" :vertical="vertical" />

      <Separator :orientation="vertical ? 'horizontal' : 'vertical'" class="ink-sep" />

      <ToolButton
        label="Undo"
        shortcut="Mod+Z"
        :side="tooltipSide"
        :disabled="!canUndo"
        @click="undo"
      >
        <Undo2 aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label="Redo"
        shortcut="Mod+Y"
        :side="tooltipSide"
        :disabled="!canRedo"
        @click="redo"
      >
        <Redo2 aria-hidden="true" />
      </ToolButton>
      <template v-if="editor">
        <ToolButton
          label="Zoom out"
          :side="tooltipSide"
          :disabled="!ink.activeBlockId"
          @click="zoom(0.8)"
        >
          <ZoomOut aria-hidden="true" />
        </ToolButton>
        <button
          type="button"
          class="ink-chip w-12 justify-center text-2xs tabular-nums"
          :class="{ hidden: vertical }"
          aria-label="Reset handwriting zoom"
          :disabled="!ink.activeBlockId"
          @click="zoom(null)"
        >
          {{ Math.round((ink.activeBlockId ? ink.zoomOf(ink.activeBlockId) : 1) * 100) }}%
        </button>
        <ToolButton
          label="Zoom in"
          :side="tooltipSide"
          :disabled="!ink.activeBlockId"
          @click="zoom(1.25)"
        >
          <ZoomIn aria-hidden="true" />
        </ToolButton>

        <Separator :orientation="vertical ? 'horizontal' : 'vertical'" class="ink-sep" />
        <ToolButton label="New handwriting area" :side="tooltipSide" @click="addArea">
          <SquarePlus aria-hidden="true" />
          <span v-if="!hasBlocks && !vertical" class="text-xs font-medium"
            >Add handwriting area</span
          >
        </ToolButton>
      </template>
      <slot name="insert" :side="tooltipSide" :vertical="vertical" />

      <div :class="vertical ? 'mt-auto' : 'ml-auto'">
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <button type="button" class="ink-chip" aria-label="Dock handwriting toolbar">
              <component
                :is="dockOptions.find((d) => d.id === dock)!.icon"
                class="size-4"
                aria-hidden="true"
              />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent :side="tooltipSide" class="w-36">
            <DropdownMenuLabel class="text-2xs text-muted-foreground"
              >Dock toolbar</DropdownMenuLabel
            >
            <DropdownMenuRadioGroup
              :model-value="dock"
              @update:model-value="settings.settings.inkToolbarDock = $event as ToolbarDock"
            >
              <DropdownMenuRadioItem
                v-for="option in dockOptions"
                :key="option.id"
                :value="option.id"
              >
                <component :is="option.icon" class="size-4" aria-hidden="true" /> {{ option.label }}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
    <button
      v-if="overflow.end"
      type="button"
      class="ink-scroll end"
      tabindex="-1"
      aria-hidden="true"
      @mousedown.prevent
      @click="scrollBy(1)"
    >
      <ChevronRight class="size-4" />
    </button>
  </div>
</template>

<style scoped>
.ink-toolbar {
  display: flex;
  background: var(--paper);
  z-index: 6;
}
.ink-strip {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 1px;
  min-width: 0;
  min-height: 0;
  overflow-x: auto;
  overscroll-behavior-x: contain;
}
/* Every tool keeps its size and its label stays on one line; the strip scrolls. */
.ink-strip > :deep(*) {
  flex: none;
  white-space: nowrap;
}
.ink-toolbar[data-dock='top'] {
  position: relative;
  height: var(--toolbar-h);
  border-bottom: 1px solid var(--border);
}
.ink-toolbar[data-dock='top'] .ink-strip {
  padding: 0 0.5rem;
}
.ink-toolbar[data-dock='bottom'] {
  position: absolute;
  bottom: 0.75rem;
  left: 50%;
  transform: translateX(-50%);
  max-width: calc(100% - 1.5rem);
  border: 1px solid var(--border-strong);
  border-radius: calc(var(--radius) + 2px);
  box-shadow: 0 10px 24px -14px rgb(33 30 33 / 0.45);
  overflow: hidden;
}
.ink-toolbar[data-dock='bottom'] .ink-strip {
  padding: 0.25rem;
}
.ink-toolbar[data-dock='left'],
.ink-toolbar[data-dock='right'] {
  position: absolute;
  top: 0.75rem;
  max-height: calc(100% - 1.5rem);
  flex-direction: column;
  border: 1px solid var(--border-strong);
  border-radius: calc(var(--radius) + 2px);
  box-shadow: 0 10px 24px -14px rgb(33 30 33 / 0.45);
}
.ink-toolbar[data-dock='left'] .ink-strip,
.ink-toolbar[data-dock='right'] .ink-strip {
  flex-direction: column;
  padding: 0.25rem;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior-y: contain;
}
.ink-toolbar[data-dock='left'] {
  left: 0.75rem;
}
.ink-toolbar[data-dock='right'] {
  right: 1.25rem;
}
.ink-scroll {
  position: absolute;
  top: 1px;
  bottom: 1px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  background: var(--paper);
  color: var(--muted-foreground);
}
.ink-scroll:hover {
  color: var(--foreground);
  background: var(--hover);
}
.ink-scroll.start {
  left: 0;
  border-right: 1px solid var(--border);
}
.ink-scroll.end {
  right: 0;
  border-left: 1px solid var(--border);
}
.ink-sep {
  flex: none;
}
.ink-toolbar[data-dock='top'] .ink-sep,
.ink-toolbar[data-dock='bottom'] .ink-sep {
  height: 1.25rem;
  margin: 0 0.3rem;
}
.ink-toolbar[data-dock='left'] .ink-sep,
.ink-toolbar[data-dock='right'] .ink-sep {
  width: 1.25rem;
  margin: 0.3rem 0;
}
.ink-chip {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 0.25rem;
  min-width: 2rem;
  height: 2rem;
  padding: 0 0.35rem;
  border-radius: calc(var(--radius) - 1px);
}
.ink-chip:hover:not(:disabled) {
  background: var(--hover);
}
.ink-chip[aria-pressed='true'] {
  background: var(--selected);
  color: var(--primary);
}
.ink-chip:disabled {
  opacity: 0.4;
}
.ink-swatch {
  width: 1.625rem;
  height: 1.625rem;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
}
.ink-swatch[aria-checked='true'] {
  outline: 2px solid var(--ring);
  outline-offset: 2px;
}
@media (pointer: coarse) {
  .ink-chip {
    min-width: 2.75rem;
    height: 2.75rem;
  }
  .ink-toolbar[data-dock='top'] {
    height: 3.25rem;
  }
}
</style>

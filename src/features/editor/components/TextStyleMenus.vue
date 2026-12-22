<script setup lang="ts">
import type { Editor } from '@tiptap/core'
import { ChevronDown } from '@lucide/vue'
import { computed } from 'vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ensureFont, fontByStack, fontOptions, fontSizes } from '../fonts'

/** Menus for the heading level, font and text size. */
const props = defineProps<{ editor: Editor; inCode: boolean }>()
const e = computed(() => props.editor)

const blockStyles = [
  { id: 'paragraph', label: 'Body text', short: 'Body' },
  { id: 'h1', label: 'Heading 1', short: 'H1', level: 1 },
  { id: 'h2', label: 'Heading 2', short: 'H2', level: 2 },
  { id: 'h3', label: 'Heading 3', short: 'H3', level: 3 },
  { id: 'h4', label: 'Heading 4', short: 'H4', level: 4 },
] as const

const currentBlock = computed(() => {
  for (const style of blockStyles) {
    if ('level' in style && e.value.isActive('heading', { level: style.level })) return style
  }
  return blockStyles[0]
})

function setBlock(id: string) {
  const style = blockStyles.find((s) => s.id === id)
  const chain = e.value.chain().focus()
  if (style && 'level' in style) chain.setHeading({ level: style.level }).run()
  else chain.setParagraph().run()
}

const currentFont = computed(() => {
  const stack = e.value.getAttributes('textStyle').fontFamily as string | undefined
  return fontByStack(stack)?.label ?? 'Default font'
})

async function setFont(id: string) {
  const font = fontOptions.find((f) => f.id === id)
  if (!font) return
  await ensureFont(font.id)
  e.value.chain().focus().setFontFamily(font.stack).run()
}

function clearFont() {
  e.value.chain().focus().unsetFontFamily().run()
}

const currentSize = computed(() => {
  const size = e.value.getAttributes('textStyle').fontSize as string | undefined
  return size ? size.replace('px', '') : 'Auto'
})

function setSize(value: string) {
  if (value === 'auto') e.value.chain().focus().unsetFontSize().run()
  else e.value.chain().focus().setFontSize(`${value}px`).run()
}
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <button
        type="button"
        class="toolbar-select w-[6.5rem]"
        aria-label="Text style"
        :disabled="inCode"
      >
        <span class="truncate">{{ currentBlock.label }}</span>
        <ChevronDown class="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" class="w-48">
      <DropdownMenuRadioGroup
        :model-value="currentBlock.id"
        @update:model-value="setBlock(String($event))"
      >
        <DropdownMenuRadioItem v-for="style in blockStyles" :key="style.id" :value="style.id">
          <span
            class="font-serif"
            :class="{
              'text-lg font-semibold': style.id === 'h1',
              'text-base font-semibold': style.id === 'h2',
              'font-semibold': style.id === 'h3',
              'italic font-semibold': style.id === 'h4',
            }"
          >
            {{ style.label }}
          </span>
        </DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>

  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <button
        type="button"
        class="toolbar-select w-[8.5rem] max-md:hidden!"
        aria-label="Font family"
      >
        <span class="truncate">{{ currentFont }}</span>
        <ChevronDown class="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" class="w-56">
      <DropdownMenuItem @select="clearFont">Default font</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem v-for="font in fontOptions" :key="font.id" @select="setFont(font.id)">
        <span :style="{ fontFamily: font.stack }">{{ font.label }}</span>
        <span v-if="font.note" class="ml-auto text-2xs text-muted-foreground">{{ font.note }}</span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>

  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <button type="button" class="toolbar-select w-[3.75rem]" aria-label="Font size">
        <span class="tabular-nums">{{ currentSize }}</span>
        <ChevronDown class="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" class="max-h-72 w-28 overflow-y-auto">
      <DropdownMenuRadioGroup
        :model-value="currentSize === 'Auto' ? 'auto' : currentSize"
        @update:model-value="setSize(String($event))"
      >
        <DropdownMenuRadioItem value="auto">Auto</DropdownMenuRadioItem>
        <DropdownMenuRadioItem v-for="size in fontSizes" :key="size" :value="String(size)">
          {{ size }} px
        </DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>
</template>

<style scoped src="./toolbarControls.css"></style>

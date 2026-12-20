<script setup lang="ts">
import type { Editor } from '@tiptap/core'
import { computed, ref } from 'vue'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  Braces,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Highlighter,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  Search,
  Strikethrough,
  Table2,
  Underline,
  Undo2,
  Rows3,
  Columns3,
  Trash2,
  MoveVertical,
} from '@lucide/vue'
import { toast } from 'vue-sonner'
import ToolButton from '@/components/app/ToolButton.vue'
import { useOverflowStrip } from '@/lib/overflowStrip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { ensureFont, fontByStack, fontOptions, fontSizes, lineHeights } from '../fonts'
import { readImageFile } from '../images'

const props = defineProps<{ editor: Editor; findOpen: boolean }>()
const emit = defineEmits<{ toggleFind: [] }>()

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

const textColors = [
  { label: 'Default', value: null },
  { label: 'Aubergine', value: '#78405c' },
  { label: 'Rosewood', value: '#96525a' },
  { label: 'Ink blue', value: '#2f4a7a' },
  { label: 'Forest', value: '#3d6b4c' },
  { label: 'Amber', value: '#8a5a12' },
  { label: 'Grey', value: '#74656e' },
]

function setColor(value: string | null) {
  if (value) e.value.chain().focus().setColor(value).run()
  else e.value.chain().focus().unsetColor().run()
}

const alignments = [
  { id: 'left', label: 'Align left', icon: AlignLeft },
  { id: 'center', label: 'Align centre', icon: AlignCenter },
  { id: 'right', label: 'Align right', icon: AlignRight },
  { id: 'justify', label: 'Justify', icon: AlignJustify },
] as const

const currentAlign = computed(
  () => alignments.find((a) => e.value.isActive({ textAlign: a.id })) ?? alignments[0],
)

const linkOpen = ref(false)
const linkUrl = ref('')
function openLink() {
  linkUrl.value = (e.value.getAttributes('link').href as string | undefined) ?? ''
}
function applyLink() {
  const url = linkUrl.value.trim()
  linkOpen.value = false
  if (!url) {
    e.value.chain().focus().extendMarkRange('link').unsetLink().run()
    return
  }
  const href = /^(https?:|mailto:|#|\/)/i.test(url) ? url : `https://${url}`
  if (e.value.state.selection.empty && !e.value.isActive('link')) {
    e.value
      .chain()
      .focus()
      .insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href } }] })
      .run()
  } else {
    e.value.chain().focus().extendMarkRange('link').setLink({ href }).run()
  }
}

const fileInput = ref<HTMLInputElement>()
async function onImage(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  ;(event.target as HTMLInputElement).value = ''
  if (!file) return
  try {
    const src = await readImageFile(file)
    e.value
      .chain()
      .focus()
      .setImage({ src, alt: file.name.replace(/\.[^.]+$/, '') })
      .run()
  } catch (cause) {
    toast.error('Image not added', {
      description: cause instanceof Error ? cause.message : 'The file could not be read.',
    })
  }
}

const inTable = computed(() => e.value.isActive('table'))
const inCode = computed(() => e.value.isActive('codeBlock'))
const currentLineHeight = computed(
  () => (e.value.getAttributes('paragraph').lineHeight as string | null) ?? 'default',
)

// Edge buttons and the mouse wheel reveal tools hidden by horizontal overflow.
const { strip, overflow, measure, scrollBy, onWheel } = useOverflowStrip()
</script>

<template>
  <div class="toolbar-shell">
    <button
      v-if="overflow.start"
      type="button"
      class="toolbar-scroll start"
      tabindex="-1"
      aria-hidden="true"
      @mousedown.prevent
      @click="scrollBy(-1)"
    >
      <ChevronLeft class="size-4" />
    </button>
    <div
      ref="strip"
      class="editor-toolbar no-scrollbar"
      role="toolbar"
      aria-label="Formatting"
      aria-orientation="horizontal"
      @scroll.passive="measure"
      @wheel="onWheel"
    >
      <ToolButton
        label="Undo"
        shortcut="Mod+Z"
        :disabled="!e.can().undo()"
        @click="e.chain().focus().undo().run()"
      >
        <Undo2 aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label="Redo"
        shortcut="Mod+Shift+Z"
        :disabled="!e.can().redo()"
        @click="e.chain().focus().redo().run()"
      >
        <Redo2 aria-hidden="true" />
      </ToolButton>
      <Separator orientation="vertical" class="toolbar-sep" />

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
            <span v-if="font.note" class="ml-auto text-2xs text-muted-foreground">{{
              font.note
            }}</span>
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
      <Separator orientation="vertical" class="toolbar-sep" />

      <ToolButton
        label="Bold"
        shortcut="Mod+B"
        :pressed="e.isActive('bold')"
        @click="e.chain().focus().toggleBold().run()"
      >
        <Bold aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label="Italic"
        shortcut="Mod+I"
        :pressed="e.isActive('italic')"
        @click="e.chain().focus().toggleItalic().run()"
      >
        <Italic aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label="Underline"
        shortcut="Mod+U"
        :pressed="e.isActive('underline')"
        @click="e.chain().focus().toggleUnderline().run()"
      >
        <Underline aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label="Strikethrough"
        shortcut="Mod+Shift+S"
        :pressed="e.isActive('strike')"
        @click="e.chain().focus().toggleStrike().run()"
      >
        <Strikethrough aria-hidden="true" />
      </ToolButton>

      <Popover>
        <PopoverTrigger as-child>
          <button type="button" class="toolbar-icon" aria-label="Text colour">
            <Baseline class="size-4" aria-hidden="true" />
            <span
              class="absolute inset-x-2 bottom-1 h-0.5 rounded-full"
              :style="{
                background: (e.getAttributes('textStyle').color as string) || 'currentColor',
              }"
              aria-hidden="true"
            />
          </button>
        </PopoverTrigger>
        <PopoverContent class="w-auto p-2" align="start">
          <p class="mb-1.5 text-2xs font-medium text-muted-foreground">Text colour</p>
          <div class="grid grid-cols-7 gap-1">
            <button
              v-for="color in textColors"
              :key="color.label"
              type="button"
              class="swatch"
              :aria-label="color.label"
              :title="color.label"
              :style="{ background: color.value ?? 'var(--foreground)' }"
              @click="setColor(color.value)"
            />
          </div>
        </PopoverContent>
      </Popover>
      <ToolButton
        label="Highlight"
        shortcut="Mod+Shift+H"
        :pressed="e.isActive('highlight')"
        @click="e.chain().focus().toggleHighlight().run()"
      >
        <Highlighter aria-hidden="true" />
      </ToolButton>
      <Separator orientation="vertical" class="toolbar-sep" />

      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <button
            type="button"
            class="toolbar-icon"
            :aria-label="`Alignment: ${currentAlign.label}`"
          >
            <component :is="currentAlign.icon" class="size-4" aria-hidden="true" />
            <ChevronDown class="size-3 opacity-60" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem
            v-for="align in alignments"
            :key="align.id"
            @select="e.chain().focus().setTextAlign(align.id).run()"
          >
            <component :is="align.icon" class="size-4" aria-hidden="true" />
            {{ align.label }}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ToolButton
        label="Decrease indent"
        shortcut="Mod+["
        @click="
          e.chain().focus().outdent().run() || e.chain().focus().liftListItem('listItem').run()
        "
      >
        <IndentDecrease aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label="Increase indent"
        shortcut="Mod+]"
        @click="
          e.chain().focus().indent().run() || e.chain().focus().sinkListItem('listItem').run()
        "
      >
        <IndentIncrease aria-hidden="true" />
      </ToolButton>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <button type="button" class="toolbar-icon max-sm:hidden!" aria-label="Line spacing">
            <MoveVertical class="size-4" aria-hidden="true" />
            <ChevronDown class="size-3 opacity-60" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="w-40">
          <DropdownMenuLabel class="text-2xs text-muted-foreground">Line spacing</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            :model-value="String(currentLineHeight)"
            @update:model-value="
              e
                .chain()
                .focus()
                .setBlockLineHeight($event === 'default' ? null : Number($event))
                .run()
            "
          >
            <DropdownMenuRadioItem value="default">Document default</DropdownMenuRadioItem>
            <DropdownMenuRadioItem v-for="lh in lineHeights" :key="lh" :value="String(lh)">{{
              lh
            }}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Separator orientation="vertical" class="toolbar-sep" />

      <ToolButton
        label="Bulleted list"
        shortcut="Mod+Shift+8"
        :pressed="e.isActive('bulletList')"
        @click="e.chain().focus().toggleBulletList().run()"
      >
        <List aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label="Numbered list"
        shortcut="Mod+Shift+7"
        :pressed="e.isActive('orderedList')"
        @click="e.chain().focus().toggleOrderedList().run()"
      >
        <ListOrdered aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label="Checklist"
        shortcut="Mod+Shift+9"
        :pressed="e.isActive('taskList')"
        @click="e.chain().focus().toggleTaskList().run()"
      >
        <ListChecks aria-hidden="true" />
      </ToolButton>
      <Separator orientation="vertical" class="toolbar-sep" />

      <Popover v-model:open="linkOpen" @update:open="$event && openLink()">
        <PopoverTrigger as-child>
          <button
            type="button"
            class="toolbar-icon"
            aria-label="Link"
            :aria-pressed="e.isActive('link')"
          >
            <Link2 class="size-4" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent class="w-72 p-2" align="start">
          <form class="flex gap-1.5" @submit.prevent="applyLink">
            <label class="sr-only" for="link-url">Link address</label>
            <input
              id="link-url"
              v-model="linkUrl"
              class="field h-8 flex-1"
              placeholder="https://example.com"
              autocomplete="off"
              spellcheck="false"
            />
            <button type="submit" class="btn-primary h-8 px-2.5">
              {{ linkUrl ? 'Apply' : 'Remove' }}
            </button>
          </form>
          <p class="mt-1.5 text-2xs text-muted-foreground">
            Links are stored with the document; nothing is fetched.
          </p>
        </PopoverContent>
      </Popover>
      <ToolButton label="Insert image" @click="fileInput?.click()">
        <ImagePlus aria-hidden="true" />
      </ToolButton>
      <input
        ref="fileInput"
        type="file"
        accept="image/*"
        class="hidden"
        tabindex="-1"
        aria-hidden="true"
        @change="onImage"
      />
      <ToolButton
        label="Insert table"
        :disabled="inTable || inCode"
        @click="e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()"
      >
        <Table2 aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label="Quote"
        shortcut="Mod+Shift+B"
        :pressed="e.isActive('blockquote')"
        @click="e.chain().focus().toggleBlockquote().run()"
      >
        <Quote aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Separator" @click="e.chain().focus().setHorizontalRule().run()">
        <Minus aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label="Code block"
        shortcut="Mod+Alt+C"
        :pressed="inCode"
        @click="e.chain().focus().toggleCodeBlock().run()"
      >
        <Braces aria-hidden="true" />
      </ToolButton>

      <template v-if="inTable">
        <Separator orientation="vertical" class="toolbar-sep" />
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <button type="button" class="toolbar-select context-chip" aria-label="Table options">
              <Table2 class="size-3.5" aria-hidden="true" /> Table
              <ChevronDown class="size-3 opacity-60" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" class="w-52">
            <DropdownMenuItem @select="e.chain().focus().addRowBefore().run()"
              ><Rows3 class="size-4" /> Row above</DropdownMenuItem
            >
            <DropdownMenuItem @select="e.chain().focus().addRowAfter().run()"
              ><Rows3 class="size-4" /> Row below</DropdownMenuItem
            >
            <DropdownMenuItem @select="e.chain().focus().addColumnBefore().run()"
              ><Columns3 class="size-4" /> Column left</DropdownMenuItem
            >
            <DropdownMenuItem @select="e.chain().focus().addColumnAfter().run()"
              ><Columns3 class="size-4" /> Column right</DropdownMenuItem
            >
            <DropdownMenuSeparator />
            <DropdownMenuItem @select="e.chain().focus().toggleHeaderRow().run()"
              >Toggle header row</DropdownMenuItem
            >
            <DropdownMenuItem @select="e.chain().focus().mergeOrSplit().run()"
              >Merge or split cells</DropdownMenuItem
            >
            <DropdownMenuSeparator />
            <DropdownMenuItem @select="e.chain().focus().deleteRow().run()"
              >Delete row</DropdownMenuItem
            >
            <DropdownMenuItem @select="e.chain().focus().deleteColumn().run()"
              >Delete column</DropdownMenuItem
            >
            <DropdownMenuItem
              class="text-destructive"
              @select="e.chain().focus().deleteTable().run()"
            >
              <Trash2 class="size-4" /> Delete table
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </template>
      <span v-if="inCode" class="context-note max-lg:hidden!"
        >Code · Tab indents, spelling off</span
      >

      <div class="ml-auto flex items-center pl-1">
        <ToolButton
          label="Find and replace"
          shortcut="Mod+F"
          :pressed="findOpen"
          @click="emit('toggleFind')"
        >
          <Search aria-hidden="true" />
        </ToolButton>
      </div>
    </div>
    <button
      v-if="overflow.end"
      type="button"
      class="toolbar-scroll end"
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
.toolbar-shell {
  position: relative;
  flex: none;
}
.toolbar-scroll {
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
.toolbar-scroll:hover {
  color: var(--foreground);
  background: var(--hover);
}
.toolbar-scroll.start {
  left: 0;
  border-right: 1px solid var(--border);
}
.toolbar-scroll.end {
  right: 0;
  border-left: 1px solid var(--border);
}
.editor-toolbar {
  display: flex;
  align-items: center;
  gap: 1px;
  height: var(--toolbar-h);
  padding: 0 0.5rem;
  overflow-x: auto;
  overflow-y: hidden;
  background: var(--paper);
  border-bottom: 1px solid var(--border);
}
.toolbar-sep {
  height: 1.25rem;
  margin: 0 0.3rem;
  flex: none;
}
.toolbar-select {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 0.25rem;
  height: 1.875rem;
  padding: 0 0.4rem 0 0.55rem;
  border-radius: calc(var(--radius) - 1px);
  font-size: 0.8125rem;
  color: var(--foreground);
}
.toolbar-select:hover:not(:disabled),
.toolbar-icon:hover {
  background: var(--hover);
}
.toolbar-select:disabled {
  opacity: 0.45;
}
.toolbar-icon {
  position: relative;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 1px;
  min-width: 2rem;
  height: 2rem;
  padding: 0 0.3rem;
  border-radius: calc(var(--radius) - 1px);
}
.toolbar-icon[aria-pressed='true'] {
  background: var(--selected);
  color: var(--primary);
}
.context-chip {
  color: var(--primary);
  background: var(--selected);
}
.context-note {
  flex: none;
  margin-left: 0.5rem;
  font-size: 0.75rem;
  color: var(--muted-foreground);
}
.swatch {
  width: 1.5rem;
  height: 1.5rem;
  border-radius: 3px;
  border: 1px solid var(--border-strong);
}
.swatch:hover {
  outline: 2px solid var(--ring);
  outline-offset: 1px;
}
@media (pointer: coarse) {
  .toolbar-select,
  .toolbar-icon {
    height: 2.5rem;
    min-width: 2.5rem;
  }
  .editor-toolbar {
    height: 3rem;
  }
}
</style>

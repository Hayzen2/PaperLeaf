<script setup lang="ts">
import { NodeViewContent, NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { computed, onMounted, ref, watch } from 'vue'
import {
  Check,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  ListOrdered,
  WrapText,
} from '@lucide/vue'
import { toast } from 'vue-sonner'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  ensureLanguage,
  languageLabel,
  languageOptions,
  lowlight,
  resolveLanguage,
} from '../languages'

const props = defineProps(nodeViewProps)

const language = computed(() => resolveLanguage(props.node.attrs.language as string))
const lineCount = computed(() => Math.max(1, props.node.textContent.split('\n').length))
const showNumbers = computed(() => Boolean(props.node.attrs.lineNumbers) && !props.node.attrs.wrap)
const collapsed = computed(() => Boolean(props.node.attrs.collapsed))
const collapsible = computed(() => lineCount.value > 6)
const pickerOpen = ref(false)
const loading = ref(false)
const copied = ref(false)

async function loadCurrent() {
  if (language.value === 'plaintext' || lowlight.registered(language.value)) return
  loading.value = true
  const ok = await ensureLanguage(language.value)
  loading.value = false
  // Set the language again, so the code is highlighted now that its definition has loaded.
  if (ok && props.editor.isEditable) props.updateAttributes({ language: language.value })
}

onMounted(loadCurrent)
watch(language, loadCurrent)

async function selectLanguage(id: string) {
  pickerOpen.value = false
  props.updateAttributes({ language: id })
  props.editor.commands.focus()
}

function toggle(attr: 'lineNumbers' | 'wrap' | 'collapsed') {
  props.updateAttributes({ [attr]: !props.node.attrs[attr] })
}

async function copy() {
  try {
    await navigator.clipboard.writeText(props.node.textContent)
    copied.value = true
    setTimeout(() => (copied.value = false), 1400)
  } catch {
    toast.error('Copy failed', { description: 'Clipboard access was blocked by the browser.' })
  }
}
</script>

<template>
  <NodeViewWrapper
    class="code-block"
    :data-wrap="String(Boolean(node.attrs.wrap))"
    :data-collapsed="String(collapsed && collapsible)"
  >
    <div class="code-block-head" contenteditable="false">
      <Popover v-model:open="pickerOpen">
        <PopoverTrigger as-child>
          <button
            type="button"
            class="inline-flex h-6 items-center gap-1 rounded-sm px-1.5 font-medium text-muted-foreground hover:bg-hover hover:text-foreground"
            :aria-label="`Code language: ${languageLabel(language)}. Change language`"
            :disabled="!editor.isEditable"
          >
            {{ languageLabel(language) }}
            <span v-if="loading" class="sr-only">Loading highlighting</span>
            <ChevronDown class="size-3" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent class="w-56 p-0" align="start">
          <Command>
            <CommandInput placeholder="Search languages…" />
            <CommandList class="max-h-64">
              <CommandEmpty>No language found.</CommandEmpty>
              <CommandGroup>
                <CommandItem
                  v-for="option in languageOptions"
                  :key="option.id"
                  :value="`${option.label} ${option.aliases?.join(' ') ?? ''}`"
                  @select="selectLanguage(option.id)"
                >
                  {{ option.label }}
                  <Check
                    v-if="option.id === language"
                    class="ml-auto size-3.5 text-primary"
                    aria-hidden="true"
                  />
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <span class="ml-1 text-2xs text-muted-foreground">
        {{ lineCount }} {{ lineCount === 1 ? 'line' : 'lines' }}
      </span>
      <div class="ml-auto flex items-center">
        <Tooltip>
          <TooltipTrigger as-child>
            <button
              type="button"
              class="code-tool"
              :aria-pressed="Boolean(node.attrs.lineNumbers)"
              aria-label="Line numbers"
              :disabled="Boolean(node.attrs.wrap)"
              @click="toggle('lineNumbers')"
            >
              <ListOrdered class="size-3.5" aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent>
            {{ node.attrs.wrap ? 'Line numbers are hidden while wrapping' : 'Line numbers' }}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger as-child>
            <button
              type="button"
              class="code-tool"
              :aria-pressed="Boolean(node.attrs.wrap)"
              aria-label="Wrap long lines"
              @click="toggle('wrap')"
            >
              <WrapText class="size-3.5" aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Wrap long lines</TooltipContent>
        </Tooltip>
        <Tooltip v-if="collapsible">
          <TooltipTrigger as-child>
            <button
              type="button"
              class="code-tool"
              :aria-expanded="!collapsed"
              :aria-label="collapsed ? 'Expand code block' : 'Collapse code block'"
              @click="toggle('collapsed')"
            >
              <ChevronsUpDown v-if="collapsed" class="size-3.5" aria-hidden="true" />
              <ChevronsDownUp v-else class="size-3.5" aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent>{{ collapsed ? 'Expand' : 'Collapse' }}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger as-child>
            <button type="button" class="code-tool" aria-label="Copy code" @click="copy">
              <Check v-if="copied" class="size-3.5 text-success" aria-hidden="true" />
              <Copy v-else class="size-3.5" aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent>{{ copied ? 'Copied' : 'Copy code' }}</TooltipContent>
        </Tooltip>
        <span class="sr-only" aria-live="polite">{{ copied ? 'Code copied' : '' }}</span>
      </div>
    </div>
    <div class="code-block-body">
      <div v-if="showNumbers" class="code-gutter" aria-hidden="true" contenteditable="false">
        <div v-for="n in lineCount" :key="n">{{ n }}</div>
      </div>
      <pre
        spellcheck="false"
      ><NodeViewContent as="code" :class="`hljs language-${language}`" /></pre>
    </div>
    <button
      v-if="collapsible && collapsed"
      type="button"
      contenteditable="false"
      class="code-expand"
      @click="toggle('collapsed')"
    >
      Show all {{ lineCount }} lines
    </button>
  </NodeViewWrapper>
</template>

<style scoped>
.code-tool {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.5rem;
  border-radius: 3px;
  color: var(--muted-foreground);
}
.code-tool:hover:not(:disabled) {
  background: var(--hover);
  color: var(--foreground);
}
.code-tool[aria-pressed='true'] {
  color: var(--primary);
}
.code-tool:disabled {
  opacity: 0.45;
}
.code-expand {
  display: block;
  width: 100%;
  height: 1.75rem;
  border-top: 1px solid var(--border);
  font: 500 0.75rem var(--font-ui);
  color: var(--primary);
  background: var(--code-head);
}
.code-expand:hover {
  text-decoration: underline;
}
</style>

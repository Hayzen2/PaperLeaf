<script setup lang="ts">
import type { Editor } from '@tiptap/core'
import { computed, nextTick, ref, watch } from 'vue'
import { AlertTriangle, Loader2, ScanText, Settings2, Sparkles, X } from '@lucide/vue'
import { toast } from 'vue-sonner'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useSettingsStore } from '@/features/settings/settingsStore'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import { ensureFont, fontById, fontOptions, type FontId } from '@/features/editor/fonts'
import { useModelStore } from '@/features/recognition/models/modelStore'
import { useDocumentStore } from '@/features/documents/documentStore'
import type { EncodedStroke } from '../types'
import { matchesInput, useSmartPenStore } from '../smartPenStore'
import { useInkStore } from '../inkStore'
import { findInkBlock, convertInkToText, restoreConversion } from '../inkCommands'

/**
 * Converted text becomes a paragraph after the handwriting area. Handwritten pages pass
 * `convert` and `restore` to place it on the page instead.
 */
const props = defineProps<{
  pageStrokes?: (id: string) => EncodedStroke[] | undefined
  editor?: Editor | null
  convert?: (blockId: string, strokeIds: string[], text: string, font: string) => string | null
  restore?: (conversionId: string) => void
}>()
const smart = useSmartPenStore()
const ink = useInkStore()
const settings = useSettingsStore()
const workspace = useWorkspaceStore()
const models = useModelStore()
const input = ref<HTMLInputElement>()

const visible = computed(
  () =>
    workspace.mode === 'handwriting' &&
    (ink.tool === 'smart' || smart.status !== 'idle' || smart.strokeIds.length > 0),
)
const font = computed({
  get: () => settings.settings.smartPenFont,
  set: (value: FontId) => {
    settings.settings.smartPenFont = value
    void ensureFont(value)
  },
})
const engineLabel = computed(() => {
  const engine = smart.resolveEngine()
  if (!engine) return 'No engine'
  if (engine === 'native') return 'Native recognition'
  if (engine === 'preview') return 'Interface preview'
  return models.activeLabel ?? 'Model'
})

watch(
  () => smart.status,
  async (status) => {
    if (status === 'result') {
      await nextTick()
      input.value?.focus()
      input.value?.select()
    }
  },
)

const documents = useDocumentStore()
const blocked = computed(() => !!smart.documentId && documents.blocked(smart.documentId))
function confirm() {
  if (!smart.blockId || !smart.text.trim()) return
  if (blocked.value) return
  const current =
    props.pageStrokes?.(smart.blockId) ??
    (props.editor ? findInkBlock(props.editor, smart.blockId)?.node.attrs.strokes : undefined)
  if (!current || !matchesInput(current, smart.strokeIds, smart.input)) {
    smart.status = 'error'
    smart.error = 'The handwriting changed after recognition. Recognize it again.'
    return
  }
  const stack = fontById(font.value).stack
  const id = props.convert
    ? props.convert(smart.blockId, [...smart.strokeIds], smart.text, stack)
    : props.editor
      ? convertInkToText(props.editor, smart.blockId, smart.strokeIds, smart.text, stack)
      : null
  smart.reset()
  if (!id) {
    toast.error('Conversion failed', { description: 'The handwriting area could not be found.' })
    return
  }
  toast.success('Handwriting converted to text', {
    description: 'The original strokes are kept with the document.',
    action: {
      label: 'Restore handwriting',
      onClick: () => {
        if (props.restore) props.restore(id)
        else if (props.editor) restoreConversion(props.editor, id)
      },
    },
  })
}

function keepInk() {
  smart.reset()
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    event.preventDefault()
    confirm()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    keepInk()
  }
}
</script>

<template>
  <section
    v-if="visible"
    class="smart-panel"
    aria-label="Smart Pen"
    aria-live="polite"
    :aria-busy="smart.status === 'recognizing'"
  >
    <header class="smart-head">
      <Sparkles class="size-3.5 text-primary" aria-hidden="true" />
      <h2 class="text-xs font-semibold">Smart Pen</h2>
      <span class="truncate text-2xs text-muted-foreground">· English · {{ engineLabel }}</span>
      <button
        v-if="smart.status !== 'idle' || smart.strokeIds.length"
        type="button"
        class="ml-auto inline-flex size-6 items-center justify-center rounded-sm hover:bg-hover"
        aria-label="Dismiss and keep handwriting"
        @click="keepInk"
      >
        <X class="size-3.5" aria-hidden="true" />
      </button>
    </header>

    <div class="smart-body">
      <label class="smart-font">
        <span class="text-2xs text-muted-foreground">Output font</span>
        <Select v-model="font">
          <SelectTrigger size="sm" class="h-7 w-40 text-xs" aria-label="Output font">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem v-for="option in fontOptions" :key="option.id" :value="option.id">
              <span :style="{ fontFamily: option.stack }">{{ option.label }}</span>
            </SelectItem>
          </SelectContent>
        </Select>
      </label>

      <template v-if="smart.status === 'idle'">
        <p v-if="!smart.strokeIds.length" class="smart-hint">
          Write a word or line in a handwriting area. Recognition starts after a short pause.
        </p>
        <div v-else class="flex items-center justify-between gap-2">
          <p class="smart-hint">
            {{ smart.strokeIds.length }}
            {{ smart.strokeIds.length === 1 ? 'stroke' : 'strokes' }} waiting
          </p>
          <button type="button" class="btn-quiet h-7 px-2" @click="smart.recognize()">
            <ScanText class="size-3.5" aria-hidden="true" /> Recognise now
          </button>
        </div>
      </template>

      <div
        v-else-if="smart.status === 'recognizing'"
        class="flex items-center justify-between gap-2"
      >
        <p class="smart-hint flex items-center gap-1.5">
          <Loader2 class="size-3.5 animate-spin" aria-hidden="true" /> Recognising handwriting…
        </p>
        <button type="button" class="btn-quiet h-7 px-2" @click="smart.cancel()">Cancel</button>
      </div>

      <div v-else-if="smart.status === 'unavailable'" class="space-y-2">
        <p class="smart-hint">
          No English recognition engine is available on this device. Your handwriting is kept as
          ink.
        </p>
        <button
          type="button"
          class="btn-quiet h-7 px-2"
          @click="workspace.openSettings('recognition')"
        >
          <Settings2 class="size-3.5" aria-hidden="true" /> Recognition settings
        </button>
      </div>

      <div v-else-if="smart.status === 'error'" class="space-y-2">
        <p class="smart-error">
          <AlertTriangle class="size-3.5 shrink-0" aria-hidden="true" /> {{ smart.error }}
        </p>
        <div class="flex gap-1.5">
          <button type="button" class="btn-quiet h-7 px-2" @click="smart.recognize()">
            Try again
          </button>
          <button type="button" class="btn-quiet h-7 px-2" @click="keepInk">
            Keep handwriting
          </button>
        </div>
      </div>

      <div v-else-if="smart.status === 'result'" class="space-y-2" @keydown="onKey">
        <p v-if="smart.result?.simulated" class="smart-sim" role="note">
          <AlertTriangle class="size-3.5 shrink-0" aria-hidden="true" />
          Simulated result from the interface preview. It was not read from your handwriting.
        </p>
        <label class="block">
          <span class="text-2xs text-muted-foreground"
            >Recognised text, edit before converting</span
          >
          <input
            ref="input"
            v-model="smart.text"
            class="field mt-1 h-8 text-sm"
            :style="{ fontFamily: fontById(font).stack }"
            spellcheck="true"
            lang="en"
          />
        </label>
        <div
          v-if="smart.result?.alternatives.length"
          class="flex flex-wrap gap-1"
          role="group"
          aria-label="Alternatives"
        >
          <button
            v-for="alt in smart.result.alternatives"
            :key="alt"
            type="button"
            class="smart-alt"
            :aria-pressed="smart.text === alt"
            @click="smart.text = alt"
          >
            {{ alt }}
          </button>
        </div>
        <div class="flex justify-end gap-1.5 pt-1">
          <button type="button" class="btn-quiet h-7 px-2.5" @click="keepInk">
            Keep handwriting
          </button>
          <button
            type="button"
            class="btn-primary h-7 px-2.5"
            :disabled="blocked || !smart.text.trim()"
            :title="blocked ? 'Resolve the conflict first' : undefined"
            @click="confirm"
          >
            Convert to text
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.smart-panel {
  position: absolute;
  right: 1.25rem;
  bottom: 1rem;
  z-index: 7;
  width: min(21rem, calc(100% - 1.5rem));
  background: var(--popover);
  border: 1px solid var(--border-strong);
  border-radius: calc(var(--radius) + 2px);
  box-shadow: 0 12px 28px -16px rgb(33 30 33 / 0.5);
  animation: smart-in var(--dur) var(--ease-out);
}
@keyframes smart-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
}
.smart-head {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  height: 2.25rem;
  padding: 0 0.5rem 0 0.75rem;
  border-bottom: 1px solid var(--border);
}
.smart-body {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
  padding: 0.625rem 0.75rem 0.75rem;
}
.smart-font {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}
.smart-hint {
  margin: 0;
  font-size: 0.75rem;
  color: var(--muted-foreground);
}
.smart-error,
.smart-sim {
  display: flex;
  gap: 0.375rem;
  margin: 0;
  font-size: 0.75rem;
  line-height: 1.35;
}
.smart-error {
  color: var(--destructive);
}
.smart-sim {
  padding: 0.375rem 0.5rem;
  border: 1px solid color-mix(in srgb, var(--warning) 45%, transparent);
  border-radius: var(--radius);
  color: var(--warning);
  background: color-mix(in srgb, var(--warning) 8%, transparent);
}
.smart-alt {
  height: 1.625rem;
  padding: 0 0.5rem;
  border: 1px solid var(--border-strong);
  border-radius: 999px;
  font-size: 0.75rem;
}
.smart-alt:hover {
  background: var(--hover);
}
.smart-alt[aria-pressed='true'] {
  border-color: var(--primary);
  color: var(--primary);
  background: var(--selected);
}
@media (max-width: 640px) {
  .smart-panel {
    right: 0.75rem;
    left: 0.75rem;
    width: auto;
    bottom: calc(0.75rem + env(safe-area-inset-bottom));
  }
}
</style>

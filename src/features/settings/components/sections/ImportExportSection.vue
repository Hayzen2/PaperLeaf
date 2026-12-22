<script setup lang="ts">
import { computed, ref } from 'vue'
import { FileDown, FileUp, X } from '@lucide/vue'
import { toast } from 'vue-sonner'
import { Progress } from '@/components/ui/progress'
import { Switch } from '@/components/ui/switch'
import { announce } from '@/features/documents/coordination/messages'
import { importFiles } from '@/features/export/importNotes'
import { useExport, type ExportFormat } from '@/features/export/useExport'
import { useOperationsStore } from '@/features/export/operationsStore'
import { isManuscript } from '@/features/library/types'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import { useSettingsStore } from '../../settingsStore'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import SettingRow from '../SettingRow.vue'

const operations = useOperationsStore()
const library = useLibraryStore()
const workspace = useWorkspaceStore()
const settings = useSettingsStore()
const exportItem = useExport()
const fileInput = ref<HTMLInputElement>()

const target = computed(() => {
  const item = workspace.activeItem
  if (!item) return null
  // Wider scopes: the chapter the document is in, and its whole notebook.
  const nearestFirst = library.path(item.id).reverse()
  const chapter =
    item.kind === 'chapter' ? null : (nearestFirst.find((a) => a.kind === 'chapter') ?? null)
  const notebook = nearestFirst.find((a) => a.kind === 'notebook') ?? null
  return { doc: item, chapter, notebook }
})
const groups = computed(() => {
  const t = target.value
  if (!t) return []
  const list: { id: string; label: string }[] = []
  if (t.chapter) list.push({ id: t.chapter.id, label: `Chapter “${t.chapter.title}”` })
  if (t.notebook) {
    list.push({
      id: t.notebook.id,
      label: `${isManuscript(t.notebook) ? 'Whole manuscript' : 'Whole notebook'} “${t.notebook.title}”`,
    })
  }
  return list
})
const importOp = computed(() => operations.operations.find((op) => op.label === 'Import'))
const exportOp = computed(() => operations.operations.find((op) => op.label.startsWith('Export')))

async function runExport(format: ExportFormat, itemId: string | undefined) {
  if (itemId) await exportItem(format, itemId)
}

async function onImport(event: Event) {
  const files = [...((event.target as HTMLInputElement).files ?? [])]
  ;(event.target as HTMLInputElement).value = ''
  if (!files.length) return
  const controller = new AbortController()
  const id = operations.start('Import', () => controller.abort())
  try {
    const created = await importFiles(
      files,
      null,
      (done, total, detail) => {
        operations.update(id, { progress: done / total, detail: detail ?? '' })
      },
      controller.signal,
    )
    announce({ type: 'items-changed', ids: created })
    await library.reloadItems(created)
    operations.finish(id, 'done')
    toast.success(`Imported ${created.length} ${created.length === 1 ? 'note' : 'notes'}`, {
      description: 'Tagged #imported at the library root.',
    })
  } catch (cause) {
    const cancelled = cause instanceof DOMException && cause.name === 'AbortError'
    operations.finish(id, cancelled ? 'cancelled' : 'failed')
    await library.reload()
    if (!cancelled) toast.error('Import stopped', { description: 'Some files could not be read.' })
  }
}
</script>

<template>
  <div>
    <SettingRow
      label="Import files"
      description="Markdown, plain text or HTML files become notes. Files are read locally and never uploaded."
      stacked
    >
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn-quiet h-8 px-3"
          :disabled="importOp?.status === 'running'"
          @click="fileInput?.click()"
        >
          <FileUp class="size-3.5" aria-hidden="true" /> Choose files
        </button>
        <input
          ref="fileInput"
          type="file"
          multiple
          accept=".md,.markdown,.txt,.html,.htm,text/markdown,text/plain,text/html"
          class="hidden"
          tabindex="-1"
          aria-hidden="true"
          @change="onImport"
        />
        <template v-if="importOp?.status === 'running'">
          <Progress
            :model-value="importOp.progress === null ? null : importOp.progress * 100"
            class="h-1.5 w-40"
            aria-label="Import progress"
          />
          <span class="truncate text-2xs text-muted-foreground">{{ importOp.detail }}</span>
          <button type="button" class="btn-quiet h-7 px-2" @click="importOp.cancel?.()">
            <X class="size-3.5" /> Cancel
          </button>
        </template>
      </div>
    </SettingRow>

    <SettingRow
      label="Export"
      :description="
        target ? `Current document: ${target.doc.title}` : 'Open a document to export it.'
      "
      stacked
    >
      <div class="space-y-2">
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="btn-quiet h-8 px-3"
            :disabled="!target"
            @click="runExport('markdown', target?.doc.id)"
          >
            <FileDown class="size-3.5" aria-hidden="true" /> Markdown
          </button>
          <button
            type="button"
            class="btn-quiet h-8 px-3"
            :disabled="!target"
            @click="runExport('pdf', target?.doc.id)"
          >
            <FileDown class="size-3.5" aria-hidden="true" /> PDF
          </button>
          <button
            type="button"
            class="btn-quiet h-8 px-3"
            :disabled="!target"
            @click="runExport('epub', target?.doc.id)"
          >
            <FileDown class="size-3.5" aria-hidden="true" /> EPUB
          </button>
        </div>
        <div v-for="group in groups" :key="group.id" class="flex flex-wrap items-center gap-2">
          <span class="text-xs text-muted-foreground">{{ group.label }}:</span>
          <button type="button" class="btn-quiet h-8 px-3" @click="runExport('epub', group.id)">
            EPUB
          </button>
          <button type="button" class="btn-quiet h-8 px-3" @click="runExport('pdf', group.id)">
            PDF
          </button>
          <button type="button" class="btn-quiet h-8 px-3" @click="runExport('markdown', group.id)">
            Markdown
          </button>
        </div>
        <div v-if="exportOp?.status === 'running'" class="flex items-center gap-2">
          <Progress
            :model-value="exportOp.progress === null ? null : exportOp.progress * 100"
            class="h-1.5 w-40"
            aria-label="Export progress"
          />
          <span class="text-2xs text-muted-foreground">{{ exportOp.detail }}</span>
        </div>
        <p class="text-2xs text-muted-foreground">
          PDF uses your browser’s print dialog: choose “Save as PDF”. PDF and EPUB draw handwriting
          as vector strokes on its paper. Markdown cannot hold handwriting, so it downloads as a
          .zip with each page or handwriting area as an SVG image linked from the text. Manuscripts
          add their cover, contents and (in PDF) page numbers. Any item can also be exported from
          its menu in the library.
        </p>
      </div>
    </SettingRow>
    <SettingRow
      label="Include paper guidelines"
      description="Draw the ruled, dotted or grid lines behind handwriting in PDF and EPUB. Turn off to export the strokes on plain paper."
    >
      <Switch v-model="settings.settings.exportGuidelines" aria-label="Include paper guidelines" />
    </SettingRow>
  </div>
</template>

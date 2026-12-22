<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import {
  BookMarked,
  FileText,
  Files,
  NotebookPen,
  NotebookText,
  PenLine,
  Layers,
  Notebook,
} from '@lucide/vue'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import type { ManuscriptOptions, WritingMode } from '@/features/library/types'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import { useLibraryActions } from '@/features/library/composables/useLibraryActions'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import type { PageSettings } from '@/features/paper/paper'
import {
  chapterModes,
  defaultManuscript,
  type NotebookTemplate,
  notebookTemplates,
  noteModes,
  templateOf,
} from '../notebookTemplates'
import { resolvePageSettings } from '../pageSettings'
import { useNotebooks } from '../useNotebooks'
import PaperControls from './PaperControls.vue'
import { useSettingsStore } from '@/features/settings/settingsStore'

/**
 * Creates notes and notebooks and edits notebook settings. Templates only fill in starting
 * values.
 */
const workspace = useWorkspaceStore()
const library = useLibraryStore()
const settings = useSettingsStore()
const actions = useLibraryActions()
const notebooks = useNotebooks()

const request = computed(() => workspace.createDialog)
const isNote = computed(() => request.value?.kind === 'note')
const editing = computed(() => library.get(request.value?.editId))

const title = ref('')
let expectedTitle = ''
const noteMode = ref<WritingMode>('typed')
const template = ref<NotebookTemplate>('standard')
const chapterMode = ref<WritingMode>('typed')
const manuscript = ref<ManuscriptOptions>({ ...defaultManuscript })
const paper = ref<Partial<PageSettings>>({})
const busy = ref(false)
const titleInput = ref<HTMLInputElement>()

const open = computed({
  get: () => request.value !== null,
  set: (value) => {
    if (!value) workspace.createDialog = null
  },
})

const noteIcons = { typed: FileText, handwritten: PenLine, mixed: Files }
const templateIcons = {
  standard: NotebookText,
  handwritten: NotebookPen,
  manuscript: BookMarked,
  mixed: Layers,
}

const templateOption = computed(() => notebookTemplates.find((t) => t.id === template.value)!)
/** The writing mode the chosen options give new documents. */
const writing = computed<WritingMode>(() => {
  if (isNote.value) return noteMode.value
  return template.value === 'manuscript' ? chapterMode.value : templateOption.value.writing
})
const usesPaper = computed(() => writing.value !== 'typed')
const resolved = computed(() =>
  resolvePageSettings(settings.settings.defaultPage, [inheritedPaper.value, paper.value]),
)
/** Paper the new item inherits: the notebook it goes in, for a note. */
const inheritedPaper = computed(() =>
  isNote.value ? notebooks.notebookOf(request.value?.contextId)?.pageDefaults : undefined,
)

const heading = computed(() =>
  editing.value ? 'Notebook settings' : isNote.value ? 'New note' : 'New notebook',
)
const description = computed(() =>
  editing.value
    ? 'Change how this notebook is organised and how new documents start.'
    : isNote.value
      ? 'Choose how you will write it. You can add handwritten pages to any note later.'
      : 'Templates only set starting options. You can change them later.',
)

watch(request, async (next) => {
  if (!next) return
  busy.value = false
  const item = next.editId ? library.get(next.editId) : null
  if (item) {
    expectedTitle = item.title
    title.value = item.title
    template.value = templateOf(item)
    chapterMode.value = item.writing ?? 'typed'
    manuscript.value = { ...defaultManuscript, ...item.manuscript }
    paper.value = { ...item.pageDefaults }
  } else {
    title.value = ''
    noteMode.value = next.kind === 'note' ? notebooks.defaultWriting(next.contextId) : 'typed'
    template.value = next.template ?? 'standard'
    chapterMode.value = 'typed'
    manuscript.value = { ...defaultManuscript }
    paper.value = {}
  }
  await nextTick()
  titleInput.value?.focus()
})

function patchPaper(changes: Partial<PageSettings>) {
  paper.value = { ...paper.value, ...changes }
}

/** Only what the writer chose is stored; the rest keeps inheriting. */
function chosenPaper(): Partial<PageSettings> | undefined {
  if (!usesPaper.value) return Object.keys(paper.value).length ? paper.value : undefined
  return { template: 'ruled', ...paper.value }
}

async function submit() {
  if (busy.value || !request.value) return
  busy.value = true
  try {
    if (editing.value) await saveNotebook(editing.value.id)
    else if (isNote.value) await createNote()
    else await createNotebook()
    workspace.createDialog = null
  } catch (cause) {
    toast.error(editing.value ? 'Could not save settings' : 'Could not create it', {
      description: cause instanceof Error ? cause.message : 'Storage error.',
    })
  } finally {
    busy.value = false
  }
}

async function createNote() {
  const item = await actions.createAndOpen('note', request.value!.contextId, {
    title: title.value.trim() || undefined,
    writing: noteMode.value,
    pageDefaults: usesPaper.value ? chosenPaper() : undefined,
  })
  if (!item) throw new Error('The note could not be created here.')
}

async function createNotebook() {
  const option = templateOption.value
  const manuscriptStructure = option.structure === 'manuscript'
  const notebook = await workspace.track(
    library.create('notebook', null, {
      title: title.value.trim() || (manuscriptStructure ? 'Untitled manuscript' : undefined),
      extra: {
        structure: manuscriptStructure ? 'manuscript' : undefined,
        manuscript: manuscriptStructure ? { ...manuscript.value } : undefined,
        writing: writing.value === 'typed' ? undefined : writing.value,
        pageDefaults: usesPaper.value ? chosenPaper() : undefined,
      },
    }),
  )
  library.setExpanded(notebook.id, true)
  // Open somewhere to write straight away: Chapter 1 or a first note.
  await actions.createAndOpen(manuscriptStructure ? 'chapter' : 'note', notebook.id)
}

async function saveNotebook(id: string) {
  const option = templateOption.value
  const manuscriptStructure = option.structure === 'manuscript'
  const clean = title.value.trim()
  if (clean && clean !== expectedTitle) await library.rename(id, clean, expectedTitle)
  await library.configure(id, {
    structure: manuscriptStructure ? 'manuscript' : undefined,
    manuscript: manuscriptStructure ? { ...manuscript.value } : editing.value?.manuscript,
    writing: writing.value === 'typed' ? undefined : writing.value,
    pageDefaults: chosenPaper(),
  })
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{{ heading }}</DialogTitle>
        <DialogDescription>{{ description }}</DialogDescription>
      </DialogHeader>

      <form id="create-form" class="grid gap-4" @submit.prevent="submit">
        <label class="grid gap-1.5">
          <span class="text-xs font-medium">Title</span>
          <input
            ref="titleInput"
            v-model="title"
            class="nb-input"
            :placeholder="isNote ? 'Untitled note' : 'Untitled notebook'"
            :aria-label="isNote ? 'Note title' : 'Notebook title'"
            autocomplete="off"
          />
        </label>

        <fieldset v-if="isNote" class="grid gap-1.5">
          <legend class="mb-1.5 text-xs font-medium">Note type</legend>
          <div class="nb-modes" role="radiogroup" aria-label="Note type">
            <button
              v-for="option in noteModes"
              :key="option.id"
              type="button"
              role="radio"
              class="nb-mode"
              :aria-checked="noteMode === option.id"
              @click="noteMode = option.id"
            >
              <component
                :is="noteIcons[option.id]"
                class="size-5 text-primary"
                aria-hidden="true"
              />
              <span class="text-sm font-medium">{{ option.label }}</span>
              <span class="text-2xs leading-snug text-muted-foreground">{{
                option.description
              }}</span>
            </button>
          </div>
        </fieldset>

        <template v-else>
          <fieldset class="grid gap-1.5">
            <legend class="mb-1.5 text-xs font-medium">Template</legend>
            <div class="nb-modes nb-modes-2" role="radiogroup" aria-label="Notebook template">
              <button
                v-for="option in notebookTemplates"
                :key="option.id"
                type="button"
                role="radio"
                class="nb-mode"
                :aria-checked="template === option.id"
                @click="template = option.id"
              >
                <component
                  :is="templateIcons[option.id]"
                  class="size-5 text-primary"
                  aria-hidden="true"
                />
                <span class="text-sm font-medium">{{ option.label }}</span>
                <span class="text-2xs leading-snug text-muted-foreground">{{
                  option.description
                }}</span>
              </button>
            </div>
          </fieldset>

          <fieldset v-if="template === 'manuscript'" class="grid gap-3">
            <legend class="mb-1.5 text-xs font-medium">Manuscript</legend>
            <div class="grid gap-1.5">
              <span id="chapter-mode-label" class="text-2xs text-muted-foreground">Chapters</span>
              <div class="nb-segmented" role="radiogroup" aria-labelledby="chapter-mode-label">
                <button
                  v-for="option in chapterModes"
                  :key="option.id"
                  type="button"
                  role="radio"
                  :aria-checked="chapterMode === option.id"
                  :title="option.description"
                  @click="chapterMode = option.id"
                >
                  {{ option.label }}
                </button>
              </div>
            </div>
            <div class="grid grid-cols-2 gap-2 max-sm:grid-cols-1">
              <label class="grid gap-1">
                <span class="text-2xs text-muted-foreground">Author</span>
                <input
                  v-model="manuscript.author"
                  class="nb-input"
                  autocomplete="off"
                  aria-label="Author"
                />
              </label>
              <label class="grid gap-1">
                <span class="text-2xs text-muted-foreground">Subtitle</span>
                <input
                  v-model="manuscript.subtitle"
                  class="nb-input"
                  autocomplete="off"
                  aria-label="Subtitle"
                />
              </label>
            </div>
            <div class="grid gap-2">
              <label class="nb-switch">
                <span>Cover page</span>
                <Switch v-model="manuscript.cover" aria-label="Cover page" />
              </label>
              <label class="nb-switch">
                <span>Table of contents</span>
                <Switch v-model="manuscript.contents" aria-label="Table of contents" />
              </label>
              <label class="nb-switch">
                <span>Page numbers <span class="text-muted-foreground">(PDF)</span></span>
                <Switch v-model="manuscript.pageNumbers" aria-label="Page numbers" />
              </label>
            </div>
          </fieldset>
        </template>

        <fieldset v-if="usesPaper" class="grid gap-1.5">
          <legend class="mb-1.5 text-xs font-medium">
            Paper for handwritten pages
            <span class="font-normal text-muted-foreground">(each page can override it)</span>
          </legend>
          <PaperControls
            :model-value="resolved"
            id-prefix="create"
            show-margins
            @patch="patchPaper"
          />
        </fieldset>
        <p v-if="editing" class="nb-note">
          <Notebook class="size-3.5 shrink-0" aria-hidden="true" />
          Existing notes and chapters keep their own type. These settings apply to new documents and
          to paper that pages inherit.
        </p>
      </form>

      <DialogFooter>
        <button type="button" class="btn-quiet h-8 px-3" @click="open = false">Cancel</button>
        <button type="submit" form="create-form" class="btn-primary h-8 px-3" :disabled="busy">
          {{ editing ? 'Save' : isNote ? 'Create note' : 'Create notebook' }}
        </button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.nb-input {
  height: 2.25rem;
  padding: 0 0.625rem;
  border: 1px solid var(--input);
  border-radius: var(--radius);
  background: transparent;
  font: 400 0.875rem var(--font-ui);
}
.nb-input:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: 1px;
}
.nb-modes {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.5rem;
}
.nb-modes-2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
@media (max-width: 520px) {
  .nb-modes,
  .nb-modes-2 {
    grid-template-columns: 1fr;
  }
}
.nb-mode {
  display: grid;
  align-content: start;
  justify-items: start;
  gap: 0.25rem;
  padding: 0.75rem;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  text-align: left;
  transition: border-color var(--dur) var(--ease-out);
}
.nb-mode:hover {
  background: var(--hover);
}
.nb-mode[aria-checked='true'] {
  border-color: var(--primary);
  background: var(--selected);
}
.nb-segmented {
  display: flex;
  height: 2rem;
  padding: 2px;
  border: 1px solid var(--input);
  border-radius: var(--radius);
}
.nb-segmented button {
  flex: 1;
  border-radius: calc(var(--radius) - 2px);
  font: 500 0.75rem var(--font-ui);
}
.nb-segmented button[aria-checked='true'] {
  background: var(--selected);
  color: var(--primary);
}
.nb-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  font-size: 0.8125rem;
}
.nb-note {
  display: flex;
  gap: 0.5rem;
  font: 400 0.6875rem/1.45 var(--font-ui);
  color: var(--muted-foreground);
}
</style>

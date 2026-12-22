<script setup lang="ts">
import { computed, ref, shallowRef, toRaw, watch } from 'vue'
import {
  History,
  ListTree,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Star,
  Files,
  Loader2,
} from '@lucide/vue'
import { toast } from 'vue-sonner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatDateTime, formatRelative, pluralize } from '@/lib/format'
import { useWorkspaceStore, type RightPanelTab } from './workspaceStore'
import { useLibraryStore } from '../library/libraryStore'
import { useBulkStore } from '../library/bulkStore'
import { useDocumentStore } from '../documents/documentStore'
import { pageNavigator, useEditorBridge } from '../editor/editorBridge'
import { useSettingsStore } from '../settings/settingsStore'
import { listVersions } from '../documents/documentRepository'
import type { DocumentVersion } from '../documents/types'
import { normalizePageSettings, type PageSettings } from '../paper/paper'
import PageSetup from '../paper/PageSetup.vue'
import ItemIcon from '../library/ItemIcon.vue'
import { isManuscript, itemLabel, kindLabels, type LibraryItem } from '../library/types'
import { readInkPage } from '../notebooks/notebooks'
import { useNotebooks } from '../notebooks/useNotebooks'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useLibraryActions } from '../library/useLibraryActions'

const workspace = useWorkspaceStore()
const library = useLibraryStore()
const bulk = useBulkStore()
const documents = useDocumentStore()
const bridge = useEditorBridge()
const settings = useSettingsStore()
const actions = useLibraryActions()
const notebooks = useNotebooks()

const item = computed(() => workspace.activeItem)
const record = computed(() => documents.get(workspace.activeId))
const page = computed(() =>
  normalizePageSettings({ ...settings.settings.defaultPage, ...record.value?.page }),
)

/** The manuscript the open document belongs to: its contents and word count. */
const manuscript = computed(() => {
  if (!item.value) return null
  return library.path(item.value.id).find((a) => isManuscript(a)) ?? null
})
const manuscriptContents = computed(() => {
  if (!manuscript.value) return { rows: [], words: 0 }
  const rows: { item: LibraryItem; depth: number }[] = []
  let words = 0
  const visit = (parentId: string, depth: number) => {
    for (const child of library.children(parentId)) {
      words += child.words ?? 0
      // Handwritten pages are listed under their chapter only when it is open.
      if (child.kind === 'page' && child.surface === 'ink') continue
      rows.push({ item: child, depth })
      visit(child.id, depth + 1)
    }
  }
  visit(manuscript.value.id, 0)
  return { rows, words }
})

function setPage(value: PageSettings) {
  if (workspace.activeId) documents.update(workspace.activeId, { page: value })
}

// ---- Pages (virtualised list for long documents) ----------------------------------
const PAGE_ROW = 32
const pageScroll = ref(0)
const pageViewport = ref(400)
const pageWindow = computed(() => {
  const total = bridge.pages
  const start = Math.max(0, Math.floor(pageScroll.value / PAGE_ROW) - 5)
  const end = Math.min(total, Math.ceil((pageScroll.value + pageViewport.value) / PAGE_ROW) + 5)
  return { start, end, total }
})
function onPageScroll(event: Event) {
  const el = event.target as HTMLElement
  pageScroll.value = el.scrollTop
  pageViewport.value = el.clientHeight
}

// ---- Version history ---------------------------------------------------------------
// A note or chapter with handwritten pages keeps versions per page, so the panel
// can switch between the document and each of its pages.
const historyTargets = computed(() => {
  const active = item.value
  if (!active) return []
  const own = { id: active.id, label: `This ${kindLabels[active.kind].toLowerCase()}` }
  if (active.kind !== 'note' && active.kind !== 'chapter') return [own]
  const pages = library.children(active.id).filter((child) => notebooks.isInkPage(child))
  return [own, ...pages.map((child) => ({ id: child.id, label: child.title }))]
})
const historyChoice = ref<string | null>(null)
const historyId = computed(() =>
  historyTargets.value.some((target) => target.id === historyChoice.value)
    ? historyChoice.value
    : (workspace.activeId ?? null),
)
const historyIsPage = computed(() => notebooks.isInkPage(library.get(historyId.value)))

/** The page in view for a handwritten document, otherwise the document itself. */
function defaultHistoryTarget(): string | null {
  const targets = historyTargets.value
  if (targets.some((target) => target.id === bridge.inkPageId)) return bridge.inkPageId
  if (notebooks.isHandwrittenDocument(item.value) && targets[1]) return targets[1].id
  return workspace.activeId ?? null
}

// Shallow: version content goes back into IndexedDB, which cannot clone Vue proxies.
const versions = shallowRef<DocumentVersion[]>([])
const versionsLoading = ref(false)
const versionsError = ref<string | null>(null)

async function loadVersions() {
  const id = historyId.value
  if (!id) return
  versionsLoading.value = true
  versionsError.value = null
  try {
    versions.value = await listVersions(id)
  } catch {
    versionsError.value = 'Version history could not be read.'
  } finally {
    versionsLoading.value = false
  }
}

watch(
  () => [workspace.layout.rightTab, workspace.activeId] as const,
  ([tab]) => {
    if (tab !== 'history') return
    historyChoice.value = defaultHistoryTarget()
    void loadVersions()
  },
  { immediate: true },
)
watch(historyId, () => {
  if (workspace.layout.rightTab === 'history') void loadVersions()
})

async function saveVersion() {
  const id = historyId.value
  if (!id) return
  try {
    if (!(await documents.open(id))) throw new Error('missing')
    await documents.snapshotNow(id, 'manual')
    toast.success('Version saved')
    await loadVersions()
  } catch {
    toast.error('Could not save a version')
  }
}

async function restoreVersion(version: DocumentVersion) {
  const id = historyId.value
  if (!id) return
  const current = documents.get(id) ?? (await documents.open(id))
  if (!current) {
    toast.error('Could not restore the version')
    return
  }
  const what = historyIsPage.value ? 'page' : 'text'
  if (
    !window.confirm(
      `Restore the version from ${formatDateTime(version.createdAt)}? The current ${what} is saved as a version first.`,
    )
  )
    return
  await documents.snapshotNow(id, 'restore')
  documents.replace({
    ...current,
    content: toRaw(version).content,
    page: 'page' in version ? toRaw(version).page : current.page,
    updatedAt: Date.now(),
  })
  toast.success('Version restored')
  await loadVersions()
}

/** Words for typed text; strokes for a handwritten page, which has no words. */
function versionSize(version: DocumentVersion): string {
  if (historyIsPage.value) return pluralize(readInkPage(version.content).strokes.length, 'stroke')
  return pluralize(version.words, 'word')
}

const reasonLabels: Record<DocumentVersion['reason'], string> = {
  autosave: 'Automatic',
  manual: 'Saved manually',
  restore: 'Before restore',
  conflict: 'Before conflict',
  conversion: 'Before conversion',
}

const tabs: { id: RightPanelTab; label: string; icon: unknown }[] = [
  { id: 'outline', label: 'Outline', icon: ListTree },
  { id: 'properties', label: 'Properties', icon: SlidersHorizontal },
  { id: 'pages', label: 'Pages', icon: Files },
  { id: 'history', label: 'History', icon: History },
]
</script>

<template>
  <Tabs
    :model-value="workspace.layout.rightTab"
    class="right-panel"
    @update:model-value="workspace.layout.rightTab = $event as RightPanelTab"
  >
    <TabsList class="panel-tabs" aria-label="Document panel">
      <TabsTrigger
        v-for="tab in tabs"
        :key="tab.id"
        :value="tab.id"
        class="panel-tab"
        :title="tab.label"
      >
        <component :is="tab.icon" class="size-3.5" aria-hidden="true" />
        <span>{{ tab.label }}</span>
      </TabsTrigger>
    </TabsList>

    <div v-if="!item" class="panel-empty">Open a document to see its outline and properties.</div>

    <template v-else>
      <TabsContent value="outline" class="panel-body">
        <section v-if="manuscript" aria-labelledby="toc-heading" class="mb-4">
          <div class="flex items-center justify-between gap-2">
            <h2 id="toc-heading" class="panel-heading">{{ manuscript.title }} · contents</h2>
            <button
              type="button"
              class="panel-link"
              aria-label="Manuscript settings"
              @click="actions.editNotebook(manuscript.id)"
            >
              Settings
            </button>
          </div>
          <p class="panel-hint mb-2">
            {{ manuscriptContents.words.toLocaleString('en') }}
            {{ manuscriptContents.words === 1 ? 'word' : 'words' }} in the manuscript
          </p>
          <ol class="space-y-px">
            <li v-for="row in manuscriptContents.rows" :key="row.item.id">
              <button
                type="button"
                class="outline-row"
                :aria-current="row.item.id === workspace.activeId ? 'true' : undefined"
                :style="{ paddingLeft: `${0.5 + row.depth * 0.875}rem` }"
                @click="
                  row.item.kind === 'folder'
                    ? library.reveal(row.item.id)
                    : workspace.openDocument(row.item.id)
                "
              >
                <ItemIcon :kind="row.item.kind" :item="row.item" />
                <span class="truncate">{{ row.item.title }}</span>
              </button>
            </li>
          </ol>
        </section>
        <h2 class="panel-heading">Headings</h2>
        <ol v-if="bridge.outline.length" class="space-y-px">
          <li v-for="entry in bridge.outline" :key="entry.index">
            <button
              type="button"
              class="outline-row"
              :aria-current="bridge.activeHeading === entry.index ? 'true' : undefined"
              :style="{ paddingLeft: `${0.5 + (entry.level - 1) * 0.875}rem` }"
              @click="workspace.activeId && workspace.requestJump(workspace.activeId, entry.index)"
            >
              <span class="truncate" :class="{ 'font-medium': entry.level <= 2 }">{{
                entry.text || 'Untitled heading'
              }}</span>
            </button>
          </li>
        </ol>
        <p v-else class="panel-hint">
          Headings you add appear here. Use the Text style menu or type “# ” at the start of a line.
        </p>
      </TabsContent>

      <TabsContent value="properties" class="panel-body">
        <dl class="props">
          <div>
            <dt>Kind</dt>
            <dd class="flex items-center gap-1.5">
              <ItemIcon :kind="item.kind" :item="item" />{{ itemLabel(item) }}
            </dd>
          </div>
          <div>
            <dt>Location</dt>
            <dd class="truncate">
              {{
                library
                  .path(item.id)
                  .map((a) => a.title)
                  .join(' › ') || 'Library'
              }}
            </dd>
          </div>
          <div>
            <dt>Words</dt>
            <dd class="tabular-nums">{{ bridge.words.toLocaleString('en') }}</dd>
          </div>
          <div>
            <dt>Created</dt>
            <dd>{{ formatDateTime(item.createdAt) }}</dd>
          </div>
          <div>
            <dt>Modified</dt>
            <dd>{{ formatRelative(item.updatedAt) }}</dd>
          </div>
          <div>
            <dt>Tags</dt>
            <dd class="flex flex-wrap gap-1">
              <span v-for="tag in item.tags" :key="tag" class="prop-tag">#{{ tag }}</span>
              <span v-if="!item.tags.length" class="text-muted-foreground">None</span>
            </dd>
          </div>
        </dl>
        <button
          type="button"
          class="btn-quiet mt-2 h-7 w-full"
          @click="bulk.run({ kind: 'favourite', value: !item.favorite }, [item.id])"
        >
          <Star
            class="size-3.5"
            :class="{ 'fill-rosewood text-rosewood': item.favorite }"
            aria-hidden="true"
          />
          {{ item.favorite ? 'Remove from favourites' : 'Add to favourites' }}
        </button>
        <h2 class="panel-heading mt-5">Page setup</h2>
        <PageSetup :model-value="page" id-prefix="doc-page" @update:model-value="setPage" />
      </TabsContent>

      <TabsContent value="pages" class="panel-body flex min-h-0 flex-col">
        <template v-if="page.layout === 'paginated'">
          <p class="panel-hint mb-2">
            {{ pluralize(bridge.pages, 'page') }} · page {{ bridge.currentPage }} in view
          </p>
          <div class="pages-scroll" role="list" aria-label="Pages" @scroll.passive="onPageScroll">
            <div :style="{ height: `${pageWindow.total * PAGE_ROW}px`, position: 'relative' }">
              <button
                v-for="n in pageWindow.end - pageWindow.start"
                :key="pageWindow.start + n"
                type="button"
                role="listitem"
                class="page-row"
                :aria-current="bridge.currentPage === pageWindow.start + n ? 'page' : undefined"
                :style="{ top: `${(pageWindow.start + n - 1) * PAGE_ROW}px` }"
                @click="pageNavigator.scrollToPage?.(pageWindow.start + n)"
              >
                <span class="page-thumb" aria-hidden="true" />
                Page {{ pageWindow.start + n }}
              </button>
            </div>
          </div>
        </template>
        <div v-else class="panel-hint">
          This document uses continuous layout.
          <button
            type="button"
            class="mt-2 block text-primary underline"
            @click="setPage({ ...page, layout: 'paginated' })"
          >
            Switch to pages
          </button>
        </div>
      </TabsContent>

      <TabsContent value="history" class="panel-body">
        <label v-if="historyTargets.length > 1" class="mb-2 block">
          <span class="text-2xs text-muted-foreground">Versions of</span>
          <Select v-model="historyChoice">
            <SelectTrigger size="sm" class="mt-1 h-7 w-full text-xs" aria-label="Versions of">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem v-for="target in historyTargets" :key="target.id" :value="target.id">
                {{ target.label }}
              </SelectItem>
            </SelectContent>
          </Select>
        </label>
        <button type="button" class="btn-quiet h-7 w-full" @click="saveVersion">
          <Save class="size-3.5" aria-hidden="true" /> Save a version now
        </button>
        <p class="panel-hint mt-2">
          Versions are kept on this device, every
          {{ settings.settings.versionIntervalMinutes }} minutes while you write (up to 50 per
          document).
        </p>
        <div
          v-if="versionsLoading"
          class="mt-3 flex items-center gap-2 text-xs text-muted-foreground"
        >
          <Loader2 class="size-3.5 animate-spin" aria-hidden="true" /> Loading versions…
        </div>
        <p v-else-if="versionsError" class="mt-3 text-xs text-destructive">{{ versionsError }}</p>
        <ol v-else-if="versions.length" class="mt-3 space-y-1">
          <li v-for="version in versions" :key="version.id" class="version-row">
            <div class="min-w-0">
              <p class="truncate text-xs font-medium">{{ formatDateTime(version.createdAt) }}</p>
              <p class="text-2xs text-muted-foreground">
                {{ reasonLabels[version.reason] }} · {{ versionSize(version) }}
              </p>
            </div>
            <button
              type="button"
              class="version-restore"
              :aria-label="`Restore version from ${formatDateTime(version.createdAt)}`"
              @click="restoreVersion(version)"
            >
              <RotateCcw class="size-3.5" aria-hidden="true" />
            </button>
          </li>
        </ol>
        <p v-else class="panel-hint mt-3">No versions yet.</p>
      </TabsContent>
    </template>
  </Tabs>
</template>

<style scoped>
.panel-link {
  font: 500 0.6875rem var(--font-ui);
  color: var(--primary);
  text-decoration: underline;
  text-underline-offset: 2px;
}
.right-panel {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: 0;
  background: var(--paper);
}
.panel-tabs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  height: var(--tabs-h);
  padding: 0 0.25rem;
  border-bottom: 1px solid var(--border);
  border-radius: 0;
  background: transparent;
  flex: none;
}
.panel-tab {
  height: calc(var(--tabs-h) - 6px);
  gap: 0.25rem;
  font-size: 0.6875rem;
  border-radius: var(--radius);
  box-shadow: none !important;
  color: var(--muted-foreground);
  border: 0;
}
.panel-tab[data-state='active'] {
  background: var(--selected);
  color: var(--primary);
}
.panel-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0.75rem;
}
.panel-heading {
  margin-bottom: 0.375rem;
  font-size: 0.6875rem;
  font-weight: 600;
  color: var(--muted-foreground);
}
.panel-hint,
.panel-empty {
  font-size: 0.75rem;
  color: var(--muted-foreground);
}
.panel-empty {
  padding: 1.25rem 0.75rem;
}
.outline-row {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.375rem;
  min-height: 1.75rem;
  padding-right: 0.5rem;
  border-radius: calc(var(--radius) - 1px);
  text-align: left;
  font-size: 0.8125rem;
}
.outline-row:hover {
  background: var(--hover);
}
.outline-row[aria-current='true'] {
  background: var(--selected);
  color: var(--primary);
}
.props {
  display: grid;
  gap: 0.5rem;
  font-size: 0.75rem;
}
.props > div {
  display: grid;
  grid-template-columns: 5rem minmax(0, 1fr);
  gap: 0.5rem;
}
.props dt {
  color: var(--muted-foreground);
}
.prop-tag {
  padding: 0 0.3rem;
  border-radius: 3px;
  background: var(--selected);
  color: var(--primary);
  font-size: 0.6875rem;
}
.pages-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.page-row {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  gap: 0.5rem;
  height: 30px;
  padding: 0 0.5rem;
  border-radius: calc(var(--radius) - 1px);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
.page-row:hover {
  background: var(--hover);
}
.page-row[aria-current='page'] {
  background: var(--selected);
  color: var(--primary);
}
.page-thumb {
  width: 0.9rem;
  height: 1.2rem;
  border: 1px solid var(--border-strong);
  border-radius: 1px;
  background: var(--paper);
}
.version-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.375rem 0.5rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
.version-restore {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 3px;
  color: var(--muted-foreground);
}
.version-restore:hover {
  background: var(--hover);
  color: var(--foreground);
}
</style>

import { computed, ref, shallowRef, toRaw, watch } from 'vue'
import { toast } from 'vue-sonner'
import { listVersions } from '@/features/documents/documentRepository'
import { useDocumentStore } from '@/features/documents/documentStore'
import type { DocumentVersion } from '@/features/documents/types'
import { useEditorBridge } from '@/features/editor/editorBridgeStore'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import { kindLabels } from '@/features/library/types'
import { readInkPage } from '@/features/notebooks/pageStack/inkPageContent'
import { useNotebooks } from '@/features/notebooks/useNotebooks'
import { formatDateTime, pluralize } from '@/lib/format'
import { useWorkspaceStore } from './workspaceStore'

/**
 * Saved versions of the active document. Handwritten pages keep their own
 * versions, so the user can switch between the document and each page.
 */
export function useVersionHistory() {
  const workspace = useWorkspaceStore()
  const library = useLibraryStore()
  const documents = useDocumentStore()
  const bridge = useEditorBridge()
  const notebooks = useNotebooks()

  const historyTargets = computed(() => {
    const active = workspace.activeItem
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
    if (notebooks.isHandwrittenDocument(workspace.activeItem) && targets[1]) return targets[1].id
    return workspace.activeId ?? null
  }

  // Version content is saved again when restored, and IndexedDB cannot store Vue's
  // reactive objects.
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

  return {
    historyTargets,
    historyChoice,
    historyId,
    versions,
    versionsLoading,
    versionsError,
    loadVersions,
    saveVersion,
    restoreVersion,
    versionSize,
  }
}

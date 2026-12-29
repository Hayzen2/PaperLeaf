import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import { readJson, writeJson } from '@/lib/persist'
import { useDocumentStore } from '@/features/documents/documentStore'
import { useInkStore } from '@/features/ink/inkStore'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import { isDocumentKind } from '@/features/library/types'
import { useNotebookLookup } from '@/features/notebooks/useNotebookLookup'

const LAYOUT_KEY = 'paperleaf.layout'
const SESSION_KEY = 'paperleaf.session'

export type EditMode = 'write' | 'handwriting'
export type RightPanelTab = 'outline' | 'properties' | 'pages' | 'history'
export type SettingsSection =
  | 'general'
  | 'appearance'
  | 'editor'
  | 'fonts'
  | 'paper'
  | 'handwriting'
  | 'recognition'
  | 'writing'
  | 'shortcuts'
  | 'storage'
  | 'import-export'
  | 'accessibility'

interface LayoutState {
  libraryOpen: boolean
  libraryWidth: number
  outlineOpen: boolean
  outlineWidth: number
  rightTab: RightPanelTab
  toolbarExpanded: boolean
}

interface SessionState {
  tabs: string[]
  activeId: string | null
}

export const LIBRARY_MIN = 208
export const LIBRARY_MAX = 440
export const OUTLINE_MIN = 220
export const OUTLINE_MAX = 420

export interface CreateRequest {
  kind: 'note' | 'notebook'
  contextId: string | null
  /** Edit this notebook's settings instead of creating one. */
  editId?: string
  /** Template selected when the New Notebook dialog opens. */
  template?: 'standard' | 'handwritten' | 'manuscript' | 'mixed'
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export const useWorkspaceStore = defineStore('workspace', () => {
  const layout = ref<LayoutState>(
    readJson<LayoutState>(LAYOUT_KEY, {
      libraryOpen: true,
      libraryWidth: 264,
      outlineOpen: false,
      outlineWidth: 280,
      rightTab: 'outline',
      toolbarExpanded: true,
    }),
  )
  const session = readJson<SessionState>(SESSION_KEY, { tabs: [], activeId: null })
  const tabs = ref<string[]>(Array.isArray(session.tabs) ? session.tabs.slice(0, 12) : [])
  const activeId = ref<string | null>(session.activeId)
  const mode = ref<EditMode>('write')
  const zen = ref(false)
  const fullscreen = ref(false)
  const commandOpen = ref(false)
  const settingsOpen = ref(false)
  /**
   * `editId` opens the settings of an existing notebook. `contextId` is where a new item
   * goes.
   */
  const createDialog = shallowRef<CreateRequest | null>(null)
  const settingsSection = ref<SettingsSection>('general')
  const findOpen = ref(false)
  const mobileLibraryOpen = ref(false)
  const mobilePanelOpen = ref(false)
  /** How many operations are running; the loading bar shows while there are any. */
  const busy = ref(0)
  const zoom = ref(1)
  /** A pending "scroll to this handwritten page" request for a page-stack view. */
  const pageJump = shallowRef<{ viewId: string; pageId: string; at: number } | null>(null)
  /** A request to scroll to a heading, handled by the editor of that document. */
  const jumpRequest = shallowRef<{ id: string; headingIndex: number; at: number } | null>(null)

  watch(layout, (value) => writeJson(LAYOUT_KEY, value), { deep: true })
  watch(
    [tabs, activeId],
    () => writeJson(SESSION_KEY, { tabs: tabs.value, activeId: activeId.value }),
    {
      deep: true,
    },
  )

  const activeItem = computed(() => useLibraryStore().get(activeId.value))

  function setLibraryWidth(px: number) {
    layout.value.libraryWidth = clamp(Math.round(px), LIBRARY_MIN, LIBRARY_MAX)
    document.documentElement.style.setProperty('--library-w', `${layout.value.libraryWidth}px`)
  }

  function setOutlineWidth(px: number) {
    layout.value.outlineWidth = clamp(Math.round(px), OUTLINE_MIN, OUTLINE_MAX)
    document.documentElement.style.setProperty('--outline-w', `${layout.value.outlineWidth}px`)
  }

  async function openDocument(id: string, options: { background?: boolean } = {}) {
    const library = useLibraryStore()
    // Pages of a handwritten note or chapter open in its page stack.
    const viewId = useNotebookLookup().viewFor(id)
    if (viewId !== id) {
      pageJump.value = { viewId, pageId: id, at: Date.now() }
      await openDocument(viewId, options)
      return
    }
    const item = library.get(id)
    if (!item || !isDocumentKind(item.kind)) return
    if (!tabs.value.includes(id)) {
      const insertAt = activeId.value ? tabs.value.indexOf(activeId.value) + 1 : tabs.value.length
      tabs.value.splice(insertAt, 0, id)
      // Keep at most 12 tabs; drop the oldest inactive one.
      if (tabs.value.length > 12) {
        const drop = tabs.value.find((tab) => tab !== id && tab !== activeId.value)
        if (drop) closeTab(drop)
      }
    }
    if (!options.background) activeId.value = id
    library.touchOpened(id)
    library.reveal(id)
    mobileLibraryOpen.value = false
    busy.value++
    try {
      await useDocumentStore().open(id)
    } finally {
      busy.value--
    }
  }

  function closeTab(id: string) {
    const index = tabs.value.indexOf(id)
    if (index < 0) return
    // A stroke in progress must reach the store before the document closes.
    if (activeId.value === id) useInkStore().gesture.interrupt()
    tabs.value.splice(index, 1)
    useDocumentStore().close(id)
    if (activeId.value === id) {
      activeId.value = tabs.value[Math.min(index, tabs.value.length - 1)] ?? null
    }
  }

  function closeOtherTabs(id: string) {
    for (const tab of [...tabs.value]) if (tab !== id) closeTab(tab)
  }

  function moveTab(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || from >= tabs.value.length || to >= tabs.value.length)
      return
    const [tab] = tabs.value.splice(from, 1)
    tabs.value.splice(to, 0, tab!)
  }

  function cycleTab(direction: 1 | -1) {
    if (!tabs.value.length) return
    const index = activeId.value ? tabs.value.indexOf(activeId.value) : -1
    const next = (index + direction + tabs.value.length) % tabs.value.length
    activeId.value = tabs.value[next] ?? null
  }

  /** Drops tabs whose documents were deleted or trashed. */
  function pruneTabs() {
    const library = useLibraryStore()
    for (const tab of [...tabs.value]) {
      const item = library.get(tab)
      const docs = useDocumentStore()
      if (
        (!item || !library.visibleItems.includes(item)) &&
        !docs.busy.has(tab) &&
        !docs.unsaved(tab) &&
        !docs.blocked(tab) &&
        !library.drafts.has(tab)
      )
        closeTab(tab)
    }
  }

  function toggleLibrary() {
    layout.value.libraryOpen = !layout.value.libraryOpen
  }

  function toggleOutline(tab?: RightPanelTab) {
    if (tab && layout.value.outlineOpen && layout.value.rightTab !== tab) {
      layout.value.rightTab = tab
      return
    }
    if (tab) layout.value.rightTab = tab
    layout.value.outlineOpen = !layout.value.outlineOpen
  }

  function openSettings(section: SettingsSection = 'general') {
    settingsSection.value = section
    settingsOpen.value = true
  }

  async function track<T>(work: Promise<T>): Promise<T> {
    busy.value++
    try {
      return await work
    } finally {
      busy.value--
    }
  }

  function setZoom(value: number) {
    zoom.value = clamp(Math.round(value * 100) / 100, 0.5, 2)
  }

  function requestJump(id: string, headingIndex: number) {
    jumpRequest.value = { id, headingIndex, at: Date.now() }
  }

  return {
    layout,
    tabs,
    activeId,
    activeItem,
    mode,
    zen,
    fullscreen,
    commandOpen,
    settingsOpen,
    createDialog,
    settingsSection,
    findOpen,
    mobileLibraryOpen,
    mobilePanelOpen,
    busy,
    zoom,
    jumpRequest,
    pageJump,
    setLibraryWidth,
    setOutlineWidth,
    openDocument,
    closeTab,
    closeOtherTabs,
    moveTab,
    cycleTab,
    pruneTabs,
    toggleLibrary,
    toggleOutline,
    openSettings,
    track,
    setZoom,
    requestJump,
  }
})

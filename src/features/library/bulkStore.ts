import { defineStore } from 'pinia'
import { ref, shallowReactive, shallowRef } from 'vue'
import { toast } from 'vue-sonner'
import { createId } from '../../lib/id'
import { pluralize } from '../../lib/format'
import { announce } from '../documents/coordination/messages'
import { useDocumentStore } from '../documents/documentStore'
import { LibraryReplaced, NewerBuildActive } from '../documents/revision'
import { useExport, type ExportFormat } from '../export/useExport'
import { useSettingsStore } from '../settings/settingsStore'
import { useWorkspaceStore } from '../workspace/workspaceStore'
import type { Placement, TagChange } from './bulk'
import {
  conflictDescription,
  conflictTitle,
  doneTitle,
  failedDescription,
  failedTitle,
  nothingTitle,
  outcomeDetails,
  runningLabel,
  undoTitle,
  type BulkAction,
} from './bulkMessages'
import type { BulkOutcome, CheckedResult, UndoRecord } from './bulkRepository'
import { useLibraryStore } from './libraryStore'
import { useSelectionStore } from './selectionStore'
import { countdown, UNDO_MS, type Countdown } from './undoCountdown'
import type { StampedField } from './types'

export type BulkInput =
  | { kind: 'move'; destination: string | null; placement?: Placement }
  | { kind: 'tags'; change: TagChange }
  | { kind: 'favourite'; value: boolean }
  | { kind: 'trash' }

export type BulkResult =
  | { status: 'done'; opId: string; outcome: BulkOutcome; undo: UndoRecord | null }
  | { status: 'nothing'; outcome: BulkOutcome }
  | { status: 'refused'; reason: string }
  | { status: 'failed'; error: unknown }

interface Running {
  kind: BulkInput['kind'] | 'undo'
  /** Status shown once the operation has run for a moment. */
  label: string
  /** `confirm` while the Trash confirmation is open: nothing runs yet. */
  phase: 'confirm' | 'run'
}

export interface ConfirmRequest {
  title: string
  description: string
  confirmLabel: string
  answer: (ok: boolean) => void
}

/**
 * A request to open the Move or Tags dialog. `ids` is null when the dialog
 * works on the current selection, which it follows while open: the action
 * applies to whatever is selected when the user confirms.
 */
export interface DialogRequest {
  kind: 'move' | 'tags'
  ids: readonly string[] | null
}

/** At most this many Undo records are kept; the oldest goes first. */
const MAX_UNDO = 10
/** Operations that finish faster than this never flash a busy indicator. */
const BUSY_DELAY_MS = 300

const fieldOf: Record<BulkInput['kind'], StampedField> = {
  move: 'place',
  tags: 'tags',
  favourite: 'favorite',
  trash: 'trash',
}

/**
 * The tab-wide state of library operations: the one running move, tag,
 * favourite, Trash or Undo, the one running selection export, and the Undo
 * records. Every entry point (both selection toolbars, item menus, the right
 * panel, the Delete key, drag and drop, page reordering, the dialogs and
 * each Undo toast) goes through this store, so no second operation can start
 * from anywhere while one runs.
 *
 * A result is reported in two phases. Until the transaction commits, any
 * failure means nothing was written. After it commits, the operation is
 * reported as done with its Undo even if refreshing or announcing fails.
 */
export const useBulkStore = defineStore('libraryBulk', () => {
  const library = useLibraryStore()
  const selection = useSelectionStore()
  const documents = useDocumentStore()
  const workspace = useWorkspaceStore()
  const settings = useSettingsStore()
  const runExportOf = useExport()

  const running = shallowRef<Running | null>(null)
  const busyVisible = ref(false)
  const exporting = ref(false)
  const confirmRequest = shallowRef<ConfirmRequest | null>(null)
  const dialog = shallowRef<DialogRequest | null>(null)
  const undoRecords = shallowReactive(new Map<string, UndoRecord>())
  const countdowns = new Map<string, Countdown>()
  const toasts = new Map<string, string | number>()
  let busyTimer: ReturnType<typeof setTimeout> | undefined

  /** Takes the single operation slot synchronously, before any await. */
  function claim(next: Running): boolean {
    if (running.value || selection.blocked) return false
    running.value = next
    return true
  }
  function startBusy(label: string) {
    running.value = running.value && { ...running.value, label, phase: 'run' }
    clearTimeout(busyTimer)
    busyTimer = setTimeout(() => (busyVisible.value = true), BUSY_DELAY_MS)
  }
  function finish() {
    clearTimeout(busyTimer)
    busyVisible.value = false
    running.value = null
  }

  function actionOf(input: BulkInput): BulkAction {
    if (input.kind === 'move')
      return {
        kind: 'move',
        destinationTitle: input.destination
          ? (library.get(input.destination)?.title ?? 'the destination')
          : 'Library',
      }
    if (input.kind === 'favourite') return { kind: 'favourite', value: input.value }
    return { kind: input.kind }
  }

  /**
   * Runs a move, tag change or favourite change over the given ids (every
   * originally selected id, in tree order). Returns null when another
   * operation is running or the tab must reload.
   */
  async function run(input: BulkInput, ids: readonly string[]): Promise<BulkResult | null> {
    if (!ids.length || !claim({ kind: input.kind, label: '', phase: 'run' })) return null
    try {
      return await execute(input, ids)
    } finally {
      finish()
    }
  }

  /**
   * Moves items to the Trash. Asks first when the "confirm before Trash"
   * setting is on, and always when some selected items are not shown where
   * Trash was chosen. The operation slot is held while the question is open,
   * so a second Trash from anywhere does nothing.
   */
  async function trash(
    ids: readonly string[],
    options: { notShown?: number } = {},
  ): Promise<BulkResult | null> {
    if (!ids.length || !claim({ kind: 'trash', label: '', phase: 'confirm' })) return null
    try {
      const notShown = options.notShown ?? 0
      if (settings.settings.confirmTrash || notShown > 0) {
        const single = ids.length === 1 ? library.get(ids[0]) : undefined
        const ok = await confirm({
          title: single ? `Move “${single.title}” to Trash?` : `Move ${ids.length} items to Trash?`,
          description:
            (notShown > 0
              ? `${pluralize(notShown, 'selected item is', 'selected items are')} not shown here. `
              : '') + 'You can restore them from the Trash later.',
          confirmLabel: 'Move to Trash',
        })
        if (!ok) return null
      }
      return await execute({ kind: 'trash' }, ids)
    } finally {
      finish()
    }
  }

  function confirm(request: Omit<ConfirmRequest, 'answer'>): Promise<boolean> {
    return new Promise((resolve) => {
      confirmRequest.value = {
        ...request,
        answer: (ok) => {
          confirmRequest.value = null
          resolve(ok)
        },
      }
    })
  }

  async function execute(input: BulkInput, ids: readonly string[]): Promise<BulkResult> {
    const action = actionOf(input)
    startBusy(runningLabel(action, ids.length))
    const opId = createId('op')
    let checked: CheckedResult
    try {
      const repository = await import('./bulkRepository')
      try {
        checked = await (input.kind === 'move'
          ? repository.moveChecked(opId, ids, input.destination, input.placement)
          : input.kind === 'tags'
            ? repository.tagsChecked(opId, ids, input.change)
            : input.kind === 'favourite'
              ? repository.favouriteChecked(opId, ids, input.value)
              : repository.trashChecked(opId, ids))
      } catch (cause) {
        if (cause instanceof repository.BulkRefused) {
          toast.error(failedTitle(action), {
            description: `${cause.message} Nothing was changed.`,
          })
          return { status: 'refused', reason: cause.message }
        }
        throw cause
      }
    } catch (cause) {
      // Before or during commit: the transaction wrote nothing.
      if (cause instanceof LibraryReplaced || cause instanceof NewerBuildActive)
        documents.reloadNeeded()
      else toast.error(failedTitle(action), { description: failedDescription(cause) })
      return { status: 'failed', error: cause }
    }
    return afterCommit(input, action, opId, ids, checked)
  }

  /** Everything after the commit. Nothing here may report the operation as not done. */
  async function afterCommit(
    input: BulkInput,
    action: BulkAction,
    opId: string,
    ids: readonly string[],
    { outcome, entries }: CheckedResult,
  ): Promise<BulkResult> {
    const written = [...outcome.changed, ...outcome.reordered]
    if (!written.length) {
      toast(nothingTitle(action), { description: outcomeDetails(action, outcome).join(' · ') })
      return { status: 'nothing', outcome }
    }
    // Name the item when exactly one changed, even if more were selected.
    const only =
      outcome.changed.length === 1 ? outcome.changed[0] : ids.length === 1 ? ids[0] : null
    const single = only ? library.get(only)?.title : undefined
    const record: UndoRecord = {
      opId,
      field: fieldOf[input.kind],
      label: doneTitle(action, outcome.changed.length || written.length, single),
      entries,
    }
    // Undo is registered first, so a later failure can never lose it.
    register(record)
    if (input.kind === 'trash') selection.expectRemoval([...outcome.changed, ...outcome.carried])
    let refreshFailed = false
    try {
      await library.refresh(written)
    } catch {
      refreshFailed = true
      void library.refresh().catch(() => undefined)
    }
    try {
      announce({ type: 'items-changed', ids: written })
    } catch {
      // Other tabs catch up when they next revalidate.
    }
    if (input.kind === 'trash') await afterTrash(outcome.changed)
    if (input.kind === 'move' && input.destination) library.setExpanded(input.destination, true)
    try {
      const details = outcomeDetails(action, outcome)
      if (refreshFailed) details.push('The library view will refresh.')
      showUndoToast(record, details.join(' · '))
    } catch {
      showUndoToast(record, '')
    }
    return { status: 'done', opId, outcome, undo: record }
  }

  /**
   * Open documents inside trashed items: pending edits are saved into the
   * trashed document first, then tabs close unless they are busy, unsaved,
   * in conflict or have a title draft (those stay until resolved).
   */
  async function afterTrash(trashed: readonly string[]) {
    const roots = new Set(trashed)
    for (const id of documents.records.keys()) {
      const inside = roots.has(id) || library.path(id).some((parent) => roots.has(parent.id))
      if (inside && documents.unsaved(id)) await documents.flush(id).catch(() => undefined)
    }
    workspace.pruneTabs()
  }

  // ---- Undo ---------------------------------------------------------------------------

  function register(record: UndoRecord) {
    undoRecords.set(record.opId, record)
    while (undoRecords.size > MAX_UNDO) {
      const oldest = undoRecords.keys().next().value!
      releaseUndo(oldest)
    }
  }

  /** Forgets an Undo record and closes its toast. */
  function releaseUndo(opId: string) {
    undoRecords.delete(opId)
    countdowns.get(opId)?.stop()
    countdowns.delete(opId)
    const toastId = toasts.get(opId)
    toasts.delete(opId)
    if (toastId !== undefined) toast.dismiss(toastId)
  }

  function showUndoToast(record: UndoRecord, description: string) {
    const id = toast(record.label, {
      description: description || undefined,
      duration: Number.POSITIVE_INFINITY,
      class: `undo-toast undo-${record.opId}`,
      action: { label: 'Undo', onClick: () => void runUndo(record.opId, 'all') },
      onDismiss: (closed) => dismissed(record.opId, closed.id),
    })
    toasts.set(record.opId, id)
    countdowns.set(
      record.opId,
      countdown(UNDO_MS, () => releaseUndo(record.opId)),
    )
    watchToastFocus()
  }

  // The countdown pauses while its toast is hovered or holds keyboard focus.
  let watching = false
  function watchToastFocus() {
    if (watching || typeof document === 'undefined') return
    watching = true
    const opOf = (target: EventTarget | null) => {
      const toastEl = (target as Element | null)?.closest?.('.undo-toast')
      const name = [...(toastEl?.classList ?? [])].find((c) => c.startsWith('undo-op_'))
      return name?.slice('undo-'.length)
    }
    const hold = (reason: 'hover' | 'focus', active: boolean) => (event: Event) => {
      const opId = opOf(event.target)
      const related = opOf((event as FocusEvent | PointerEvent).relatedTarget)
      if (opId && opId !== related) countdowns.get(opId)?.hold(reason, active)
    }
    document.addEventListener('pointerover', hold('hover', true))
    document.addEventListener('pointerout', hold('hover', false))
    document.addEventListener('focusin', hold('focus', true))
    document.addEventListener('focusout', hold('focus', false))
  }

  /**
   * Reverts an operation. `all` writes nothing when any entry changed since
   * and offers to undo the others; `others` re-checks everything and reverts
   * only the entries that are still safe. A record runs once at a time and is
   * forgotten after it ran.
   */
  async function runUndo(opId: string, mode: 'all' | 'others') {
    const record = undoRecords.get(opId)
    if (!record || !claim({ kind: 'undo', label: '', phase: 'run' })) return null
    countdowns.get(opId)?.stop()
    startBusy('Undoing…')
    try {
      const repository = await import('./bulkRepository')
      let result
      try {
        result = await repository.undoChecked(record, createId('op'), mode)
      } catch (cause) {
        if (cause instanceof repository.UndoConflict) {
          showConflict(record, cause.conflicts.length, cause.safe)
          return null
        }
        if (cause instanceof LibraryReplaced || cause instanceof NewerBuildActive)
          documents.reloadNeeded()
        else toast.error("Couldn't undo", { description: failedDescription(cause) })
        releaseUndo(opId)
        return null
      }
      releaseUndo(opId)
      const total = record.entries.length
      if (result.reverted.length) {
        await library.refresh(result.reverted).catch(() => void library.refresh().catch(() => {}))
        try {
          announce({ type: 'items-changed', ids: result.reverted })
        } catch {
          // Other tabs catch up when they next revalidate.
        }
      }
      const notes: string[] = []
      if (result.conflicts.length)
        notes.push(`${pluralize(result.conflicts.length, 'item')} kept the newer change`)
      if (result.stillHidden.length)
        notes.push(
          `${pluralize(result.stillHidden.length, 'item is', 'items are')} inside an item in the Trash`,
        )
      if (!result.reverted.length) toast('Nothing was undone', { description: notes.join(' · ') })
      else
        toast.success(undoTitle(result.reverted.length, total), {
          description: notes.join(' · ') || undefined,
        })
      return result
    } finally {
      finish()
    }
  }

  /** Stays until answered or dismissed, as the choice affects the newer changes. */
  function showConflict(record: UndoRecord, conflicts: number, safe: number) {
    const total = record.entries.length
    const old = toasts.get(record.opId)
    toasts.delete(record.opId)
    if (old !== undefined) toast.dismiss(old)
    const id = toast.warning(conflictTitle(conflicts, total), {
      description: conflictDescription(safe),
      duration: Number.POSITIVE_INFINITY,
      action: safe
        ? { label: `Undo the other ${safe}`, onClick: () => void runUndo(record.opId, 'others') }
        : undefined,
      cancel: { label: safe ? 'Keep all' : 'OK', onClick: () => releaseUndo(record.opId) },
      onDismiss: (closed) => dismissed(record.opId, closed.id),
    })
    toasts.set(record.opId, id)
  }

  /** The user closed a toast; only the toast currently showing a record releases it. */
  function dismissed(opId: string, toastId: string | number) {
    if (toasts.get(opId) === toastId) releaseUndo(opId)
  }

  // ---- Export -------------------------------------------------------------------------

  /** One selection export at a time in this tab, whichever toolbar starts it. */
  async function runExport(format: ExportFormat, ids: readonly string[]) {
    if (exporting.value || !ids.length) return
    exporting.value = true
    try {
      await runExportOf(format, ids)
    } finally {
      exporting.value = false
    }
  }

  return {
    running,
    busyVisible,
    exporting,
    confirmRequest,
    dialog,
    openDialog: (kind: DialogRequest['kind'], ids: readonly string[] | null = null) => {
      dialog.value = { kind, ids }
    },
    closeDialog: () => {
      dialog.value = null
    },
    undoRecords,
    run,
    trash,
    runUndo,
    runExport,
    releaseUndo,
  }
})

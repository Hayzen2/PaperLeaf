import type { DocumentRevision } from './types'
import type { applyOperation, OperationRecord } from './recovery/recoveryOperations'
import { useRecoveryOffers } from './recovery/recoveryOffers'
import {
  writeEntry,
  removePart,
  journalKey,
  type Part,
  type Entry,
} from './recovery/recoveryJournal'
import { tabId } from './coordination/tabIdentity'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import { notifySaved, announce } from './coordination/messages'
import { defineStore } from 'pinia'
import { ref, shallowRef, shallowReactive, triggerRef } from 'vue'
import { storageNotice } from '@/storage/storageStatus'
import { transition, saveStatusOf, type State, type Removal } from './sessionState'
import {
  baseOf,
  isVerified,
  matchesBase,
  LibraryReplaced,
  RevisionConflict,
  type Base,
} from './revision'
import type { JSONContent } from '@tiptap/core'
import type { DocumentRecord, SaveStatus } from './types'
import { loadDocument, saveBodyChecked } from './documentRepository'
import { countWords, excerptOf, plainText } from './documentText'
import { createVersionSnapshots } from './versionSnapshots'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import { useSettingsStore } from '@/features/settings/settingsStore'

interface Session {
  base: Base
  /** Counts edits; `committed` is the last one that was saved. */
  seq: number
  committed: number
  /** Changes when another stored body is adopted, so a running save knows it is outdated. */
  epoch: number
  state: State
  stuck?: ReturnType<typeof setTimeout>
  rewrite?: ReturnType<typeof setTimeout>
}
type InteractionSource = 'pointer' | 'composition'
export interface DocumentPatch {
  content?: JSONContent
  page?: DocumentRecord['page']
}

/**
 * Open documents, autosave and recovery. Writes run one after another, and a failed write
 * never blocks later ones.
 */
export const useDocumentStore = defineStore('documents', () => {
  const records = shallowRef(new Map<string, DocumentRecord>())
  const statuses = shallowRef(new Map<string, SaveStatus>())
  const lastSavedAt = ref<number | null>(null)
  const lastError = ref<string | null>(null)
  const library = useLibraryStore()
  const sessions = new Map<string, Session>()
  const conflicts = shallowReactive(new Map<string, { theirs?: Base; error?: string }>())
  const present = shallowReactive(new Set<string>())
  const busy = shallowReactive(new Set<string>())
  const deferred = shallowReactive(new Map<string, Removal | 'changed'>())
  const resolving = shallowReactive(new Set<string>())
  const persistence = shallowReactive(new Map<string, 'committed' | 'pending' | 'journaled'>())
  const announcement = ref('')
  const stopped = ref(false)
  const journalWarning = ref(false)
  const apply: typeof applyOperation = async (...args) =>
    (await import('./recovery/recoveryOperations')).applyOperation(...args)
  const repository = { save: saveBodyChecked, apply }
  const warn = () => {
    journalWarning.value = true
  }
  const { recoverable, checkRecovery, discardRecovery, finish } = useRecoveryOffers(warn, (id) =>
    conflicts.has(id),
  )

  function hasJournal(id: string) {
    try {
      return !!localStorage.getItem(journalKey(id))
    } catch {
      return false
    }
  }

  function clearPart(id: string, part: Part, snap?: string) {
    try {
      removePart(id, part, snap)
    } catch {
      warn()
    }
  }

  /** Copies unsaved work to localStorage, so it can be recovered after a crash. */
  function journal(id: string, reason: Entry['reason']) {
    const record = pending.get(id),
      current = sessions.get(id)
    const draft = library.drafts.get(id)
    if (!record && !draft) return
    let failed = false
    const entry = writeEntry(
      id,
      reason,
      record && current
        ? { content: record.content, page: record.page, base: current.base }
        : undefined,
      draft,
      undefined,
      tabId,
      () => {
        failed = true
        warn()
      },
    )
    if (record) persistence.set(id, failed ? 'pending' : 'journaled')
    return entry
  }

  library.titleHooks.journal = (id) => {
    journal(id, 'failed')
  }
  library.titleHooks.clear = (id) => clearPart(id, 'title')

  function change(id: string, event: Parameters<typeof transition>[1], removal?: Removal) {
    const current = sessions.get(id)
    if (!current) return
    current.state = transition(current.state, event, unsaved(id), removal)
    setStatus(id, saveStatusOf(current.state))
  }

  function unsaved(id: string) {
    return pending.has(id) || dirty.has(id)
  }

  /** True while saving must wait for a reload, a conflict decision or a running recovery. */
  function blocked(id: string) {
    return stopped.value || conflicts.has(id) || deferred.has(id) || resolving.has(id)
  }

  function older(record: DocumentRecord) {
    if (record.rev && !isVerified(record) && !stopped.value)
      storageNotice.value = 'older-build-write'
  }

  function start(id: string, record: DocumentRecord) {
    older(record)
    sessions.set(id, {
      base: baseOf(record),
      epoch: 0,
      seq: 0,
      committed: 0,
      state: { phase: 'clean' },
    })
    persistence.set(id, 'committed')
  }

  /** The last document replaced as a whole, so views that cache its content can reload it. */
  const replaced = shallowRef<{ id: string; at: number } | null>(null)
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const pending = new Map<string, DocumentRecord>()
  /**
   * Documents with edits their editor has not pushed yet. A save that finishes meanwhile
   * must not report them as saved.
   */
  const dirty = new Set<string>()
  const versions = createVersionSnapshots()
  let queue: Promise<void> = Promise.resolve()
  /** Editors register a function that pushes their latest JSON into the store. */
  const flushers = new Map<string, () => void>()

  function setStatus(id: string, status: SaveStatus) {
    if (statuses.value.get(id) === status) return
    statuses.value.set(id, status)
    triggerRef(statuses)
  }

  function statusOf(id: string | null | undefined): SaveStatus {
    return (id && statuses.value.get(id)) || 'idle'
  }

  function get(id: string | null | undefined): DocumentRecord | undefined {
    return id ? records.value.get(id) : undefined
  }

  async function open(id: string): Promise<DocumentRecord | undefined> {
    const cached = records.value.get(id)
    if (cached) return cached
    setStatus(id, 'loading')
    try {
      const record = await loadDocument(id)
      if (!record) {
        setStatus(id, 'error')
        return undefined
      }
      if (records.value.has(id)) return records.value.get(id)
      start(id, record)
      records.value.set(id, record)
      triggerRef(records)
      setStatus(id, 'saved')
      return record
    } catch (cause) {
      lastError.value = cause instanceof Error ? cause.message : 'Could not read the document.'
      setStatus(id, 'error')
      return undefined
    }
  }

  function release(id: string) {
    if (unsaved(id) || blocked(id) || busy.has(id)) return
    records.value.delete(id)
    sessions.delete(id)
    versions.forget(id)
    statuses.value.delete(id)
    persistence.delete(id)
    triggerRef(records)
  }

  function close(id: string) {
    flushers.get(id)?.()
    if (unsaved(id)) {
      journal(id, 'hidden')
      void flush(id).then(() => {
        if (!useWorkspaceStore().tabs.includes(id)) release(id)
      })
    } else release(id)
  }

  function edited(id: string) {
    const current = sessions.get(id)
    if (!current) return
    current.seq++
    persistence.set(id, 'pending')
    change(id, 'edit')
    if (blocked(id)) {
      current.rewrite ??= setTimeout(() => {
        current.rewrite = undefined
        flushers.get(id)?.()
        journal(id, 'conflict')
      }, 1000)
    } else
      current.stuck ??= setTimeout(() => {
        current.stuck = undefined
        flushers.get(id)?.()
        journal(id, 'stuck')
      }, 5000)
  }

  function update(id: string, patch: DocumentPatch) {
    const current = get(id)
    if (!current) return
    if (patch.content !== undefined) dirty.delete(id)
    const next = {
      ...current,
      ...patch,
      page: patch.page ? { ...current.page, ...patch.page } : current.page,
      updatedAt: Date.now(),
    }
    records.value.set(id, next)
    if (patch.page) triggerRef(records)
    pending.set(id, next)
    edited(id)
    clearTimeout(timers.get(id))
    if (!blocked(id))
      timers.set(
        id,
        setTimeout(() => void flush(id), useSettingsStore().settings.autosaveDelayMs),
      )
  }

  /** Everything of this document is saved, so its timers and journal entry can go. */
  function settled(id: string) {
    const current = sessions.get(id)!
    clearTimeout(timers.get(id))
    timers.delete(id)
    clearTimeout(current.stuck)
    current.stuck = undefined
    clearTimeout(current.rewrite)
    current.rewrite = undefined
    pending.delete(id)
    dirty.delete(id)
    conflicts.delete(id)
    persistence.set(id, 'committed')
    clearPart(id, 'body')
    change(id, 'adopt')
  }

  /** Shows the version another tab saved. */
  function adopt(record: DocumentRecord) {
    const id = record.id
    const current = sessions.get(id)!
    current.epoch++
    current.base = baseOf(record)
    current.committed = current.seq
    records.value.set(id, record)
    settled(id)
    triggerRef(records)
    replaced.value = { id, at: Date.now() }
    announcement.value = 'Updated from another tab'
  }

  /**
   * Handles a stored document that this tab did not expect. It is adopted when nothing
   * is unsaved here; otherwise the user decides.
   */
  function compare(id: string, record?: DocumentRecord) {
    const current = sessions.get(id)
    if (!current || stopped.value) return
    if (record) older(record)
    const conflict = conflicts.get(id)
    if (record && matchesBase(record, current.base) && !conflict) {
      if (current.state.phase === 'refreshing') change(id, 'adopt')
      return
    }
    if (
      conflict &&
      ((!record && !conflict.theirs) ||
        (record && conflict.theirs && matchesBase(record, conflict.theirs)))
    )
      return
    if (busy.has(id)) {
      defer(id, record ? undefined : 'deleted')
      return
    }
    flushers.get(id)?.()
    const local = get(id)!
    if (
      record &&
      ((!unsaved(id) && !conflicts.has(id)) ||
        JSON.stringify([record.content, record.page]) ===
          JSON.stringify([local.content, local.page]))
    ) {
      adopt(record)
      return
    }
    conflicts.set(id, { theirs: record ? baseOf(record) : undefined })
    pending.set(id, local)
    change(id, record ? 'changed' : 'missing')
    journal(id, 'conflict')
  }

  function flush(id: string): Promise<void> {
    clearTimeout(timers.get(id))
    timers.delete(id)
    const snapshot = pending.get(id)
    const current = sessions.get(id)
    if (!snapshot || !current || blocked(id) || busy.has(id)) return queue
    // Saves in this tab move the base forward, but adopting another body cancels this save.
    const { epoch, seq } = current
    queue = queue.then(async () => {
      if (
        sessions.get(id) !== current ||
        epoch !== current.epoch ||
        seq <= current.committed ||
        blocked(id) ||
        busy.has(id)
      )
        return
      change(id, 'flush')
      try {
        const rev = await repository.save(snapshot, current.base)
        if (current.epoch !== epoch) return
        current.base = { kind: 'verified', n: rev.n, token: rev.token }
        current.committed = seq
        const latest = get(id)!
        latest.rev = rev
        if (current.seq === seq && !dirty.has(id)) settled(id)
        else {
          change(id, 'commit')
          if (hasJournal(id)) journal(id, 'hidden')
        }
        lastSavedAt.value = Date.now()
        lastError.value = null
        library.syncDocumentMeta(id, {
          excerpt: excerptOf(snapshot.content),
          words: countWords(plainText(snapshot.content, false)),
          updatedAt: snapshot.updatedAt,
        })
        notifySaved(id, rev)
        await versions.addIfDue(snapshot)
      } catch (cause) {
        if (cause instanceof RevisionConflict) {
          compare(id, cause.stored)
          return
        }
        if (cause instanceof LibraryReplaced) {
          reloadNeeded()
          return
        }
        flushers.get(id)?.()
        journal(id, 'failed')
        lastError.value =
          cause instanceof Error && cause.name === 'QuotaExceededError'
            ? 'Browser storage is full. Free space or export a backup.'
            : 'Could not save to browser storage.'
        change(id, 'fail')
      }
    })
    return queue
  }

  async function flushAll() {
    for (const push of flushers.values()) push()
    await Promise.all([...pending.keys()].map((id) => flush(id)))
    await queue
  }
  async function snapshotNow(id: string, reason: 'manual' | 'restore' | 'conversion' = 'manual') {
    const record = records.value.get(id)
    if (!record) return
    await flush(id)
    await versions.add(record, reason, Date.now())
  }

  /** Shows and saves a restored version, also in open editors. */
  function replace(record: DocumentRecord) {
    if (!sessions.has(record.id)) start(record.id, record)
    records.value.set(record.id, record)
    pending.set(record.id, record)
    edited(record.id)
    triggerRef(records)
    replaced.value = { id: record.id, at: Date.now() }
    void flush(record.id)
  }

  function hasPending() {
    return pending.size > 0 || dirty.size > 0 || library.drafts.size > 0 || conflicts.size > 0
  }

  function markDirty(id: string) {
    dirty.add(id)
    edited(id)
  }
  function registerFlusher(id: string, flushEditor: () => void) {
    flushers.set(id, flushEditor)
  }

  function unregisterFlusher(id: string) {
    flushers.delete(id)
  }

  // Stop writes immediately, even if an interaction still needs to finish.
  function reloadNeeded() {
    if (stopped.value) return
    stopped.value = true
    library.stopRenames()
    if (storageNotice.value !== 'changed-elsewhere') storageNotice.value = 'reload-needed'
    for (const id of sessions.keys()) {
      if (busy.has(id)) defer(id, 'replaced')
      change(id, 'reload')
    }
    journalPending()
  }

  /** Waits with a change until the current pointer or typing interaction ends. */
  function defer(id: string, removal?: Removal) {
    deferred.set(id, removal ?? deferred.get(id) ?? 'changed')
    change(id, 'defer', removal)
  }

  const interactions = { revalidate: () => {} }
  const interacting = new Map<string, Set<InteractionSource>>()

  /**
   * Protects a document from other tabs' updates while the user is changing it. Drawing and text
   * composition can overlap, so protection lasts until both have ended.
   */
  function interact(id: string, active: boolean, source: InteractionSource = 'pointer') {
    const sources = interacting.get(id) ?? new Set()
    if (active) {
      interacting.set(id, sources.add(source))
      busy.add(id)
      return
    }
    if (!sources.delete(source)) return
    flushers.get(id)?.()
    if (sources.size) return
    interacting.delete(id)
    busy.delete(id)
    const reason = deferred.get(id)
    deferred.delete(id)
    if (reason) {
      journal(id, stopped.value ? 'reload-needed' : 'conflict')
      change(id, 'finish')
      interactions.revalidate()
    } else if (unsaved(id) && !timers.has(id)) void flush(id)
  }

  /** Applies the user's decision about a conflict. */
  async function resolve(id: string, kind: OperationRecord['kind']) {
    if (resolving.has(id) || busy.has(id) || stopped.value) return
    flushers.get(id)?.()
    const conflict = conflicts.get(id)
    const current = sessions.get(id)
    if (!conflict || !current) return
    const entry = journal(id, 'recovering')
    if (!entry?.body) return
    const seq = current.seq
    resolving.add(id)
    change(id, 'resolve')
    try {
      const result = await repository.apply(
        entry,
        kind,
        'body',
        conflict.theirs ?? library.get(id)?.title ?? get(id)?.title,
      )
      flushers.get(id)?.()
      const { rev, newItemId } = result.outcome
      if (newItemId) {
        await openCopy(newItemId, id, seq, entry)
      } else if (result.kind === 'use-theirs') {
        const latest = await loadDocument(id)
        flushers.get(id)?.()
        if (!latest) throw new RevisionConflict('deleted')
        if (current.seq !== seq || busy.has(id)) {
          conflicts.set(id, { theirs: baseOf(latest) })
          change(id, 'changed')
          journal(id, 'conflict')
        } else adopt(latest)
      } else if (rev) {
        commitOperation(id, seq, rev)
      }
    } catch (cause) {
      if (cause instanceof LibraryReplaced) reloadNeeded()
      else if (cause instanceof RevisionConflict) compare(id, cause.stored)
      else {
        conflicts.set(id, {
          ...conflict,
          error: 'Could not save this choice. Your changes are still here. Try again.',
        })
        change(id, conflict.theirs ? 'changed' : 'missing')
      }
    } finally {
      resolving.delete(id)
    }
    if (unsaved(id) && !blocked(id)) await flush(id)
    interactions.revalidate()
    await checkRecovery()
  }

  function commitOperation(id: string, seq: number, rev: DocumentRevision) {
    const current = sessions.get(id)!
    current.base = { kind: 'verified', token: rev.token, n: rev.n }
    current.committed = seq
    get(id)!.rev = rev
    conflicts.delete(id)
    if (seq === current.seq) settled(id)
    else {
      change(id, 'commit')
      journal(id, 'recovering')
    }
    notifySaved(id, rev)
  }

  /** Opens the new note made from a conflict and moves edits typed meanwhile into it. */
  async function openCopy(newId: string, id: string, seq: number, entry: Entry) {
    await library.reloadItems([newId])
    announce({ type: 'items-changed', ids: [newId] })
    const workspace = useWorkspaceStore()
    await workspace.openDocument(newId)
    if (!get(newId)) throw Error('Could not open the new note')
    flushers.get(id)?.()
    const current = sessions.get(id)
    const latest = get(id)
    if (current && latest && current.seq !== seq) {
      update(newId, { content: latest.content, page: latest.page })
      triggerRef(records)
      journal(newId, 'recovering')
    }
    const title = library.drafts.get(id)
    if (title) {
      if (title.draft !== entry.title?.draft) {
        library.editTitle(newId, title.draft)
        journal(newId, 'recovering')
      }
      library.discardTitle(id)
    }
    if (current) {
      settled(id)
      resolving.delete(id)
      workspace.closeTab(id)
      release(id)
    }
  }

  function discard(id: string) {
    if (!confirm('Discard your unsaved changes?')) return
    library.discardTitle(id)
    settled(id)
    useWorkspaceStore().closeTab(id)
    release(id)
    interactions.revalidate()
  }

  /** Recovers unsaved work that another tab left behind. */
  async function recover(offerId: string, part: Part = 'body', choice?: OperationRecord['kind']) {
    const offer = recoverable.value.find((row) => row.id === offerId)
    if (!offer || !offer.state[part]) return
    const source = offer.entry,
      id = source.documentId
    if (resolving.has(id) || busy.has(id) || stopped.value) return
    flushers.get(id)?.()
    if (unsaved(id) || library.drafts.has(id)) {
      await flush(id)
      // This tab's edits were saved first, so compare the recovered work with them again.
      await library.commitTitle(id)
      await checkRecovery()
      return
    }
    resolving.add(id)
    try {
      const action =
        choice ??
        (offer.state[part] === 'deleted' || offer.state[part] === 'replaced'
          ? 'save-as-new'
          : 'recover')
      const both = action === 'save-as-new' && !!offer.state.title
      const entry = writeEntry(
        id,
        'recovering',
        undefined,
        undefined,
        {
          ...source,
          body: part === 'body' ? source.body : undefined,
          title: part === 'title' || both ? source.title : undefined,
        },
        tabId,
        warn,
      )
      const seq = sessions.get(id)?.seq ?? 0
      if (part === 'body' && offer.state.body === 'conflict' && entry.body) {
        await useWorkspaceStore().openDocument(id)
        const stored = await loadDocument(id)
        if (!stored || unsaved(id)) return
        const current = sessions.get(id)!
        current.base = entry.body.base
        update(id, { content: entry.body.content })
        const local = get(id)!
        local.page = entry.body.page
        triggerRef(records)
        replaced.value = { id, at: Date.now() }
        compare(id, stored)
        // Keep both copies until the user decides, so a crash cannot lose either of them.
      } else {
        const result = await repository.apply(
          entry,
          action,
          part,
          action === 'save-as-new' || action === 'keep-mine' ? offer.title : undefined,
        )
        flushers.get(id)?.()
        if (result.outcome.newItemId) await openCopy(result.outcome.newItemId, id, seq, entry)
        else if (part === 'title') {
          await library.reloadItems([id])
          announce({ type: 'items-changed', ids: [id] })
        } else {
          const latest = await loadDocument(id)
          flushers.get(id)?.()
          if (latest && sessions.has(id)) {
            if (unsaved(id) && result.outcome.rev) commitOperation(id, seq, result.outcome.rev)
            else if (!busy.has(id)) adopt(latest)
          }
          if (result.outcome.rev) notifySaved(id, result.outcome.rev)
          await library.reloadItems([id])
          await useWorkspaceStore().openDocument(id)
        }
        const parts: Part[] = both ? ['body', 'title'] : [part]
        await finish(entry, parts)
        await finish(source, parts)
      }
    } catch (cause) {
      if (cause instanceof LibraryReplaced) reloadNeeded()
      else
        lastError.value = 'Could not recover these changes. Check the latest version and try again.'
    } finally {
      resolving.delete(id)
      await checkRecovery()
      interactions.revalidate()
    }
    if (unsaved(id) && !blocked(id)) await flush(id)
  }

  function journalPending() {
    for (const push of flushers.values()) push()
    for (const id of new Set([...pending.keys(), ...library.drafts.keys()]))
      journal(id, stopped.value ? 'reload-needed' : 'hidden')
    if (!stopped.value) void flushAll()
  }

  return {
    waitForWrites: () => queue,
    sessions,
    repository,
    resolve,
    discard,
    interact,
    defer,
    reloadNeeded,
    interactions,
    compare,
    announcement,
    persistence,
    present,
    busy,
    deferred,
    conflicts,
    resolving,
    stopped,
    journalWarning,
    blocked,
    unsaved,
    replaced,
    records,
    statuses,
    lastSavedAt,
    lastError,
    recoverable,
    get,
    statusOf,
    open,
    close,
    update,
    flush,
    flushAll,
    snapshotNow,
    replace,
    checkRecovery,
    recover,
    discardRecovery,
    hasPending,
    journalPending,
    markDirty,
    registerFlusher,
    unregisterFlusher,
  }
})

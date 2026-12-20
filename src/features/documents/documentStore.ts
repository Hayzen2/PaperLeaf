import { defineStore } from 'pinia'
import { ref, shallowRef, toRaw, triggerRef } from 'vue'
import type { JSONContent } from '@tiptap/core'
import type { DocumentRecord, SaveStatus } from './types'
import { addVersion, latestVersion, loadDocument, saveDocument } from './documentRepository'
import { countWords, excerptOf, plainText } from './text'
import { useLibraryStore } from '../library/libraryStore'
import { useSettingsStore } from '../settings/settingsStore'

const RECOVERY_KEY = 'paperleaf.recovery'

interface RecoveryEntry {
  id: string
  title: string
  content: JSONContent
  updatedAt: number
}

export interface DocumentPatch {
  content?: JSONContent
  title?: string
  page?: DocumentRecord['page']
}

/**
 * Open documents, autosave and recovery. Each document saves on its own
 * debounce; writes are serialised so a failed write never blocks later ones.
 */
export const useDocumentStore = defineStore('documents', () => {
  const records = shallowRef(new Map<string, DocumentRecord>())
  const statuses = shallowRef(new Map<string, SaveStatus>())
  const lastSavedAt = ref<number | null>(null)
  const lastError = ref<string | null>(null)
  const recoverable = ref<RecoveryEntry[]>([])
  /** The last record replaced wholesale (a restored version), for views that cache content. */
  const replaced = shallowRef<{ id: string; at: number } | null>(null)
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const pending = new Map<string, DocumentRecord>()
  /**
   * Documents whose editor holds edits it has not pushed yet. A save that
   * finishes meanwhile (a title change, say) must not report them as saved.
   */
  const dirty = new Set<string>()
  const lastVersionAt = new Map<string, number>()
  let queue: Promise<void> = Promise.resolve()
  /** Editors register a function that pushes their latest JSON into the store. */
  const flushers = new Map<string, () => void>()

  function setStatus(id: string, status: SaveStatus) {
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

  function close(id: string) {
    dirty.delete(id)
    void flush(id)
    records.value.delete(id)
    triggerRef(records)
  }

  function update(id: string, patch: DocumentPatch) {
    const current = records.value.get(id)
    if (!current) return
    if (patch.content !== undefined) dirty.delete(id)
    const next: DocumentRecord = {
      ...current,
      ...patch,
      page: patch.page ? { ...current.page, ...patch.page } : current.page,
      updatedAt: Date.now(),
    }
    records.value.set(id, next)
    // Content edits do not need a reactive Map trigger: the editor owns its state.
    if (patch.title !== undefined || patch.page) triggerRef(records)
    pending.set(id, next)
    setStatus(id, 'saving')
    const delay = useSettingsStore().settings.autosaveDelayMs
    clearTimeout(timers.get(id))
    timers.set(
      id,
      setTimeout(() => void flush(id), delay),
    )
  }

  function flush(id: string): Promise<void> {
    clearTimeout(timers.get(id))
    timers.delete(id)
    const snapshot = pending.get(id)
    if (!snapshot) return queue
    pending.delete(id)
    queue = queue
      .catch(() => undefined)
      .then(() => saveDocument(snapshot))
      .then(
        async () => {
          if (!pending.has(id) && !dirty.has(id)) {
            setStatus(id, 'saved')
            clearRecovery(id)
          }
          lastSavedAt.value = Date.now()
          lastError.value = null
          const text = plainText(snapshot.content, false)
          useLibraryStore().syncDocumentMeta(id, {
            excerpt: excerptOf(snapshot.content),
            words: countWords(text),
            updatedAt: snapshot.updatedAt,
          })
          await maybeSnapshot(snapshot, text)
        },
        (cause: unknown) => {
          if (!pending.has(id)) pending.set(id, snapshot)
          writeRecovery(pending.get(id)!)
          lastError.value =
            cause instanceof Error && cause.name === 'QuotaExceededError'
              ? 'Browser storage is full. Free space or export a backup.'
              : 'Could not save to browser storage.'
          setStatus(id, 'error')
        },
      )
    return queue
  }

  async function flushAll() {
    await Promise.all([...pending.keys()].map((id) => flush(id)))
  }

  async function maybeSnapshot(record: DocumentRecord, text: string) {
    const intervalMs = useSettingsStore().settings.versionIntervalMinutes * 60_000
    let last = lastVersionAt.get(record.id)
    if (last === undefined) {
      last = (await latestVersion(record.id).catch(() => undefined))?.createdAt ?? 0
      lastVersionAt.set(record.id, last)
    }
    if (record.updatedAt - last < intervalMs) return
    lastVersionAt.set(record.id, record.updatedAt)
    await addVersion({
      documentId: record.id,
      title: record.title,
      content: record.content,
      createdAt: record.updatedAt,
      reason: 'autosave',
      words: countWords(text),
    }).catch(() => undefined)
  }

  async function snapshotNow(id: string, reason: 'manual' | 'restore' | 'conversion' = 'manual') {
    const record = records.value.get(id)
    if (!record) return
    await flush(id)
    lastVersionAt.set(id, Date.now())
    await addVersion({
      documentId: id,
      title: record.title,
      content: record.content,
      createdAt: Date.now(),
      reason,
      words: countWords(plainText(record.content, false)),
    })
  }

  /** Replaces the cached record (after a restore) so open editors pick it up. */
  function replace(record: DocumentRecord) {
    records.value.set(record.id, record)
    triggerRef(records)
    pending.set(record.id, record)
    replaced.value = { id: record.id, at: Date.now() }
    void flush(record.id)
  }

  function readRecovery(): RecoveryEntry[] {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(RECOVERY_KEY) || '[]')
      return Array.isArray(parsed) ? (parsed as RecoveryEntry[]) : []
    } catch {
      return []
    }
  }

  function writeRecovery(record: DocumentRecord) {
    try {
      const entries = readRecovery().filter((entry) => entry.id !== record.id)
      entries.push({
        id: record.id,
        title: record.title,
        content: record.content,
        updatedAt: record.updatedAt,
      })
      localStorage.setItem(RECOVERY_KEY, JSON.stringify(entries.slice(-5)))
    } catch {
      /* Recovery journal is best effort; IndexedDB remains the source of truth. */
    }
  }

  function clearRecovery(id: string) {
    try {
      const entries = readRecovery().filter((entry) => entry.id !== id)
      if (entries.length) localStorage.setItem(RECOVERY_KEY, JSON.stringify(entries))
      else localStorage.removeItem(RECOVERY_KEY)
    } catch {
      /* ignore */
    }
  }

  /** Finds journal entries newer than what IndexedDB holds (an interrupted save). */
  async function checkRecovery() {
    const entries = readRecovery()
    const found: RecoveryEntry[] = []
    for (const entry of entries) {
      const stored = await loadDocument(entry.id).catch(() => undefined)
      if (stored && stored.updatedAt < entry.updatedAt) found.push(entry)
      else clearRecovery(entry.id)
    }
    recoverable.value = found
  }

  async function recover(id: string) {
    // Raw object: the content goes back into IndexedDB, which cannot clone Vue proxies.
    const found = recoverable.value.find((item) => item.id === id)
    if (!found) return
    const entry = toRaw(found)
    const stored = (await loadDocument(id)) ?? {
      id,
      title: entry.title,
      content: entry.content,
      updatedAt: entry.updatedAt,
    }
    if (stored) await snapshotNow(id).catch(() => undefined)
    replace({ ...stored, title: entry.title, content: entry.content, updatedAt: Date.now() })
    recoverable.value = recoverable.value.filter((item) => item.id !== id)
  }

  function discardRecovery(id: string) {
    clearRecovery(id)
    recoverable.value = recoverable.value.filter((item) => item.id !== id)
  }

  function hasPending(): boolean {
    return pending.size > 0 || dirty.size > 0 || [...statuses.value.values()].includes('saving')
  }

  /** Marks a document as having unsaved edits before its JSON is serialised. */
  function markDirty(id: string) {
    dirty.add(id)
    if (statuses.value.get(id) !== 'saving') setStatus(id, 'saving')
  }

  function registerFlusher(id: string, flushEditor: () => void) {
    flushers.set(id, flushEditor)
  }

  function unregisterFlusher(id: string) {
    flushers.delete(id)
  }

  /**
   * Called synchronously when the page is hidden or closing: journals edits
   * whose debounced save may not complete, then starts flushing them.
   */
  function journalPending() {
    for (const flushEditor of flushers.values()) flushEditor()
    for (const record of pending.values()) writeRecovery(record)
    void flushAll()
  }

  return {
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

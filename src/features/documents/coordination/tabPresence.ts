import type { useDocumentStore } from '../documentStore'
import { tabId, tabLock } from './tabIdentity'
import { tabStates } from '../recovery/recoveryOffers'
import { announce } from './messages'
import { db } from '@/storage/db'
import { guardedWrite } from '@/storage/guardedWrite'
import { pruneOperations } from '../recovery/recoveryOperations'
import { referencedSnapshots, scanJournal } from '../recovery/recoveryJournal'
const TAB_LOCK = 'paperleaf.tab.'
const OPEN_LOCK = 'paperleaf.open.'

/**
 * Uses Web Locks to know which tabs are open. The browser releases the locks of a
 * closed or crashed tab, so its unsaved work can then be offered for recovery.
 */
export function trackTabPresence(
  documents: ReturnType<typeof useDocumentStore>,
  locks = globalThis.navigator?.locks,
) {
  const controller = new AbortController()
  const signal = controller.signal
  const releases = new Map<string, () => void>()
  const watching = new Set<string>()
  let started = false,
    tabs: string[] = []

  /** Holds a lock until its entry in `releases` is called. */
  function hold(name: string, ready: () => void) {
    let release!: () => void
    const wait = new Promise<void>((resolve) => {
      release = resolve
    })
    releases.set(name, release)
    void locks
      .request(name, { signal }, async () => {
        if (!signal.aborted) ready()
        await wait
      })
      .catch(() => {
        if (!signal.aborted) void documents.checkRecovery()
      })
  }

  /** Waits for another tab's lock, which becomes free only when that tab closes. */
  function watchForClose(id: string) {
    if (watching.has(id) || tabStates.get(id) === 'closed' || id === tabId) return
    watching.add(id)
    void locks
      .request(TAB_LOCK + id, { signal }, () => {})
      .then(async () => {
        tabStates.set(id, 'closed')
        await refresh()
        await documents.checkRecovery()
      })
      .catch(() => {
        watching.delete(id)
      })
  }

  async function refresh() {
    if (!started || signal.aborted) return
    try {
      const held = (await locks.query()).held ?? []
      const active = new Set<string>()
      for (const { name } of held) {
        if (!name) continue
        if (name.startsWith(TAB_LOCK)) {
          const id = name.slice(TAB_LOCK.length)
          if (id !== tabId && tabStates.get(id) !== 'closed') {
            tabStates.set(id, 'live')
            watchForClose(id)
          }
        }
        if (name.startsWith(OPEN_LOCK) && !name.startsWith(OPEN_LOCK + tabId + '.'))
          active.add(name.slice(name.indexOf('.', OPEN_LOCK.length) + 1))
      }
      for (const id of documents.present) if (!active.has(id)) documents.present.delete(id)
      for (const id of active) documents.present.add(id)
    } catch {
      documents.present.clear()
    }
  }

  /** Holds one lock per open document, so other tabs can show that it is open here. */
  function sync(ids: string[]) {
    tabs = ids
    if (!started) return
    const prefix = OPEN_LOCK + tabId + '.'
    for (const [name, release] of releases) {
      if (!name.startsWith(prefix)) continue
      const id = name.slice(prefix.length)
      if (!ids.includes(id)) {
        release()
        releases.delete(name)
        announce({ type: 'doc-closed', id })
      }
    }
    for (const id of ids)
      if (!releases.has(prefix + id)) hold(prefix + id, () => announce({ type: 'doc-opened', id }))
    void refresh()
  }

  async function start() {
    if (!locks?.request || !locks.query) {
      await documents.checkRecovery()
      return
    }
    hold(TAB_LOCK + tabId, () => {
      started = true
      tabLock.held = true
      sync(tabs)
      void discover()
    })
  }

  /** Finds tabs that closed before this one started. */
  async function discover() {
    await refresh()
    try {
      const writers = new Set((await db.operations.toArray()).map((row) => row.by))
      for (const entry of scanJournal().entries)
        if (entry.liveness === 'locks') writers.add(entry.tabId)
      for (const id of writers) {
        if (id === tabId || tabStates.has(id)) continue
        await locks.request(TAB_LOCK + id, { ifAvailable: true }, (lock) => {
          tabStates.set(id, lock ? 'closed' : 'live')
        })
        watchForClose(id)
      }
      await documents.checkRecovery()
      const closed = new Set(
        [...tabStates].filter(([, state]) => state === 'closed').map(([id]) => id),
      )
      if (closed.size)
        await guardedWrite([db.operations], () =>
          pruneOperations(db, referencedSnapshots(), closed),
        )
    } catch {
      await documents.checkRecovery()
    }
  }
  return {
    start,
    sync,
    refresh,
    close() {
      controller.abort()
      for (const release of releases.values()) release()
      tabLock.held = false
    },
  }
}

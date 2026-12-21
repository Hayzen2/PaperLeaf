import type { useDocumentStore } from '../documentStore'
import { tabId, lifetime } from './tabIdentity'
import { owners } from './offers'
import { announce } from './messages'
import { db } from '../../../storage/db'
import { guardedWrite } from '../../../storage/guardedWrite'
import { pruneOperations } from '../operations'
import { references, scan } from './journal'
const tab = 'paperleaf.tab.'
const open = 'paperleaf.open.'
export function presence(
  documents: ReturnType<typeof useDocumentStore>,
  locks = globalThis.navigator?.locks,
) {
  const controller = new AbortController()
  const signal = controller.signal
  const releases = new Map<string, () => void>()
  const watching = new Set<string>()
  let started = false,
    tabs: string[] = []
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
  function watchDeath(id: string) {
    if (watching.has(id) || owners.get(id) === 'closed' || id === tabId) return
    watching.add(id)
    void locks
      .request(tab + id, { signal }, () => {})
      .then(async () => {
        owners.set(id, 'closed')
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
        if (name.startsWith(tab)) {
          const id = name.slice(tab.length)
          if (id !== tabId && owners.get(id) !== 'closed') {
            owners.set(id, 'live')
            watchDeath(id)
          }
        }
        if (name.startsWith(open) && !name.startsWith(open + tabId + '.'))
          active.add(name.slice(name.indexOf('.', open.length) + 1))
      }
      for (const id of documents.present) if (!active.has(id)) documents.present.delete(id)
      for (const id of active) documents.present.add(id)
    } catch {
      documents.present.clear()
    }
  }
  function sync(ids: string[]) {
    tabs = ids
    if (!started) return
    const prefix = open + tabId + '.'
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
    hold(tab + tabId, () => {
      started = true
      lifetime.held = true
      sync(tabs)
      void discover()
    })
  }
  async function discover() {
    await refresh()
    try {
      const writers = new Set((await db.operations.toArray()).map((row) => row.by))
      for (const entry of scan().entries) if (entry.liveness === 'locks') writers.add(entry.tabId)
      for (const id of writers) {
        if (id === tabId || owners.has(id)) continue
        await locks.request(tab + id, { ifAvailable: true }, (lock) => {
          owners.set(id, lock ? 'closed' : 'live')
        })
        watchDeath(id)
      }
      await documents.checkRecovery()
      const closed = new Set(
        [...owners].filter(([, state]) => state === 'closed').map(([id]) => id),
      )
      if (closed.size)
        await guardedWrite([db.operations], () => pruneOperations(db, references(), closed))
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
      lifetime.held = false
    },
  }
}

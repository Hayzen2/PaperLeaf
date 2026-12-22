import { watch } from 'vue'
import { db, session } from '@/storage/db'
import { checkGeneration } from '@/storage/guardedWrite'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import { useWorkspaceStore } from '@/features/workspace/workspaceStore'
import { useDocumentStore } from '../documentStore'
import { LibraryReplaced } from '../revision'
import { openMessageChannel } from './messageChannel'
import { transport, type Message } from './messages'
import { trackTabPresence } from './tabPresence'

/**
 * Keeps this tab up to date with other tabs. Messages only say what to check;
 * the stored data decides what changed.
 */
export function startCoordination() {
  const documents = useDocumentStore(),
    library = useLibraryStore(),
    workspace = useWorkspaceStore()
  const live = trackTabPresence(documents)
  let all = false,
    running = false
  const queued = new Set<string>()
  async function drain() {
    try {
      while (all || queued.size) {
        const full = all
        const ids = full ? [...documents.records.keys()] : [...queued]
        all = false
        queued.clear()
        await checkGeneration()
        if (documents.stopped) return
        await documents.waitForWrites()
        const affected = new Set(ids)
        // A change to a folder also affects the open documents inside it.
        const loaded = [...documents.records.keys()].filter(
          (id) =>
            !documents.resolving.has(id) &&
            (full ||
              affected.has(id) ||
              library.path(id).some((parent) => affected.has(parent.id))),
        )
        const bases = loaded.map((id) => documents.sessions.get(id)?.base)
        const records = loaded.length ? await db.documents.bulkGet(loaded) : []
        const itemIds = [
          ...new Set(loaded.flatMap((id) => [id, ...library.path(id).map((item) => item.id)])),
        ]
        const rows = await db.items.bulkGet(itemIds)
        const byId = new Map(rows.map((item) => [item?.id, item]))
        await checkGeneration()
        // Items with a decision still to make stay in the library until it is made.
        const preserve = new Set<string>()
        for (const [j, id] of loaded.entries()) {
          if (!documents.records.has(id) || documents.resolving.has(id)) continue
          // A save finished during the read, so check this document again.
          if (documents.sessions.get(id)?.base !== bases[j]) {
            queued.add(id)
            continue
          }
          const record = records[j]
          const item = byId.get(id)
          const trashed =
            item?.trashedAt || library.path(id).some((parent) => byId.get(parent.id)?.trashedAt)
          if (!record || !item || trashed) {
            const removal = record && item ? 'trashed' : 'deleted'
            if (documents.busy.has(id)) documents.defer(id, removal)
            else if (removal === 'deleted' && (documents.unsaved(id) || library.drafts.has(id)))
              documents.compare(id)
            else if (removal === 'trashed' && documents.unsaved(id)) await documents.flush(id)
            if (
              documents.busy.has(id) ||
              documents.unsaved(id) ||
              documents.conflicts.has(id) ||
              library.drafts.has(id)
            ) {
              preserve.add(id)
              for (const parent of library.path(id)) preserve.add(parent.id)
            } else
              documents.announcement =
                removal === 'deleted' ? 'Deleted in another tab' : 'Moved to Trash in another tab'
          } else documents.compare(id, record)
        }
        for (const id of documents.records.keys()) {
          if (documents.conflicts.has(id) || documents.deferred.has(id)) {
            for (const parent of library.path(id)) preserve.add(parent.id)
          }
        }
        await library.reloadItems(full ? undefined : ids, preserve)
        workspace.pruneTabs()
      }
    } catch (error) {
      if (error instanceof LibraryReplaced) documents.reloadNeeded()
      else documents.lastError = 'Could not check changes in other tabs.'
    } finally {
      running = false
    }
  }
  function enqueue(ids?: string[]) {
    if (!ids) all = true
    else for (const id of ids) queued.add(id)
    if (!running) {
      running = true
      queueMicrotask(() => void drain())
    }
  }
  function onMessage(message?: Message) {
    if (
      !message ||
      message.generation !== session.generation ||
      message.type === 'library-replaced'
    ) {
      enqueue()
      return
    }
    if (message.type === 'doc-saved') {
      const base = documents.sessions.get(message.id)?.base
      if (base?.kind !== 'verified' || base.token !== message.token) enqueue([message.id])
    } else if ('ids' in message) enqueue(message.ids)
    else {
      if (message.type === 'hello') transport.send?.({ type: 'here', open: [...workspace.tabs] })
      void live.refresh()
    }
  }
  const bus = openMessageChannel(onMessage)
  transport.send = bus.send
  documents.interactions.revalidate = () => enqueue()
  const stop = watch(
    () => [...workspace.tabs],
    (tabs) => live.sync(tabs),
    { immediate: true },
  )
  function resume() {
    if (document.visibilityState !== 'hidden') {
      enqueue()
      void live.refresh()
    }
  }
  window.addEventListener('focus', resume)
  window.addEventListener('pageshow', resume)
  document.addEventListener('visibilitychange', resume)
  bus.send({ type: 'hello' })
  enqueue()
  void live.start()
  return () => {
    stop()
    bus.send({ type: 'bye' })
    bus.close()
    live.close()
    delete transport.send
    window.removeEventListener('focus', resume)
    window.removeEventListener('pageshow', resume)
    document.removeEventListener('visibilitychange', resume)
  }
}

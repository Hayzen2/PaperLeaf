import { createId } from '@/lib/id'
import { session } from '@/storage/db'
import { hash, type Body, type Base } from '../revision'
import { tabId, tabLock } from '../coordination/tabIdentity'
export type Part = 'body' | 'title'

/**
 * Unsaved work of one document, kept in localStorage so it survives a crash. Each
 * `snap` id names exact content, so the same work is never recovered twice.
 */
export interface Entry {
  v: 2
  entryId: string
  seq: number
  documentId: string
  tabId: string
  generation: string
  liveness: 'locks' | 'none'
  body?: Body & { snap: string; base: Base }
  title?: { snap: string; draft: string; expected: string }
  reason: 'hidden' | 'failed' | 'conflict' | 'reload-needed' | 'stuck' | 'recovering'
  writtenAt: number
}

const journalPrefix = 'paperleaf.journal.v2.'
const resolvedPrefix = journalPrefix + 'resolved.'

export function journalKey(id: string, owner = tabId) {
  return journalPrefix + owner + '.' + id
}

function readEntry(name: string): Entry | undefined {
  const raw = localStorage.getItem(name)
  return raw ? JSON.parse(raw) : undefined
}

/** All entries, including ones an older app version wrote, and the ids already recovered. */
export function scanJournal() {
  const entries: Entry[] = []
  const markers = new Set<string>()
  for (let j = 0; j < localStorage.length; j++) {
    const name = localStorage.key(j)!
    if (name.startsWith(resolvedPrefix)) markers.add(name.slice(resolvedPrefix.length))
    else if (name.startsWith(journalPrefix)) {
      const entry = readEntry(name)
      if (entry?.v === 2 && name === journalKey(entry.documentId, entry.tabId)) entries.push(entry)
    }
  }
  const old = JSON.parse(localStorage.getItem('paperleaf.recovery') ?? '[]')
  if (Array.isArray(old))
    for (const row of old) {
      if (!row?.id || !row.content) continue
      const snap = 'legacy.' + hash([row.id, row.content])
      entries.push({
        v: 2,
        entryId: snap,
        seq: 0,
        tabId: 'legacy',
        documentId: row.id,
        generation: session.generation,
        liveness: 'none',
        reason: 'failed',
        writtenAt: row.updatedAt,
        body: { snap, content: row.content, base: { kind: 'unknown' } },
      })
    }
  return { entries, markers }
}

/** Snapshot ids still in the journal. Also removes markers that no entry needs any more. */
export function referencedSnapshots() {
  const { entries, markers } = scanJournal()
  const refs = new Set<string>()
  for (const row of entries) for (const part of [row.body, row.title]) if (part) refs.add(part.snap)
  for (const snap of markers) if (!refs.has(snap)) localStorage.removeItem(resolvedPrefix + snap)
  return refs
}

/** Keeps the previous snapshot id while the content is unchanged. */
function withSnapshotId<T extends object>(value: T, previous?: T & { snap: string }) {
  if (previous) {
    const { snap, ...rest } = previous
    if (JSON.stringify(rest) === JSON.stringify(value)) return { ...value, snap }
  }
  return { ...value, snap: createId('snap') }
}

export function writeEntry(
  id: string,
  reason: Entry['reason'],
  body?: Body & { base: Base },
  title?: { draft: string; expected: string },
  source?: Entry,
  owner = tabId,
  onError?: () => void,
) {
  const name = journalKey(id, owner)
  let previous: Entry | undefined
  try {
    previous = readEntry(name)
  } catch {
    onError?.()
  }
  const entry: Entry = {
    v: 2,
    entryId: previous?.entryId ?? createId('entry'),
    seq: (previous?.seq ?? 0) + 1,
    tabId: owner,
    documentId: id,
    generation: source?.generation ?? session.generation,
    liveness: tabLock.held ? 'locks' : 'none',
    writtenAt: Date.now(),
    reason,
    body: source?.body ?? (body ? withSnapshotId(body, previous?.body) : previous?.body),
    title:
      source?.title ??
      (title
        ? withSnapshotId({ draft: title.draft, expected: title.expected }, previous?.title)
        : previous?.title),
  }
  try {
    localStorage.setItem(name, JSON.stringify(entry))
  } catch {
    onError?.()
  }
  return entry
}

export function removePart(id: string, part: Part, snap?: string) {
  const name = journalKey(id)
  const entry = readEntry(name)
  if (!entry?.[part] || (snap && entry[part].snap !== snap)) return
  delete entry[part]
  if (entry.body || entry.title) localStorage.setItem(name, JSON.stringify(entry))
  else localStorage.removeItem(name)
}

/**
 * Marks parts as recovered. Another tab may still write its own entry, so that entry
 * only gets a marker and is deleted after its tab has closed.
 */
export async function completeEntry(
  entry: Entry,
  parts: Part[],
  closed: boolean,
  locks?: LockManager,
) {
  for (const part of parts) {
    const value = entry[part]
    if (!value) continue
    if (entry.tabId === tabId) removePart(entry.documentId, part, value.snap)
    else localStorage.setItem(resolvedPrefix + value.snap, '1')
  }
  if (!closed || entry.liveness !== 'locks' || !locks || entry.tabId === tabId) return
  await locks.request(
    'paperleaf.claim.' + entry.tabId + '.' + entry.documentId,
    { ifAvailable: true },
    (lock) => {
      if (!lock) return
      const name = journalKey(entry.documentId, entry.tabId)
      const latest = readEntry(name)
      if (
        latest?.entryId === entry.entryId &&
        [latest.body, latest.title].every(
          (value) => !value || localStorage.getItem(resolvedPrefix + value.snap),
        )
      )
        localStorage.removeItem(name)
    },
  )
}

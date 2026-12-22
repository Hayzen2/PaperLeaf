import { createId } from '../../../lib/id'
import { session } from '../../../storage/db'
import { hash, type Body, type Base } from '../revision'
import { tabId, lifetime } from './tabIdentity'
export type Part = 'body' | 'title'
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
const prefix = 'paperleaf.journal.v2.'
const marker = prefix + 'resolved.'
export function key(id: string, owner = tabId) {
  return prefix + owner + '.' + id
}
function read(name: string): Entry | undefined {
  const raw = localStorage.getItem(name)
  return raw ? JSON.parse(raw) : undefined
}
export function scan() {
  const entries: Entry[] = []
  const markers = new Set<string>()
  for (let j = 0; j < localStorage.length; j++) {
    const name = localStorage.key(j)!
    if (name.startsWith(marker)) markers.add(name.slice(marker.length))
    else if (name.startsWith(prefix)) {
      const entry = read(name)
      if (entry?.v === 2 && name === key(entry.documentId, entry.tabId)) entries.push(entry)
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
export function references() {
  const { entries, markers } = scan()
  const refs = new Set<string>()
  for (const row of entries) for (const part of [row.body, row.title]) if (part) refs.add(part.snap)
  for (const snap of markers) if (!refs.has(snap)) localStorage.removeItem(marker + snap)
  return refs
}
function snapshot<T extends object>(value: T, previous?: T & { snap: string }) {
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
  const name = key(id, owner)
  let previous: Entry | undefined
  try {
    previous = read(name)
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
    liveness: lifetime.held ? 'locks' : 'none',
    writtenAt: Date.now(),
    reason,
    body: source?.body ?? (body ? snapshot(body, previous?.body) : previous?.body),
    title:
      source?.title ??
      (title
        ? snapshot({ draft: title.draft, expected: title.expected }, previous?.title)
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
  const name = key(id)
  const entry = read(name)
  if (!entry?.[part] || (snap && entry[part].snap !== snap)) return
  delete entry[part]
  if (entry.body || entry.title) localStorage.setItem(name, JSON.stringify(entry))
  else localStorage.removeItem(name)
}
export async function complete(entry: Entry, parts: Part[], closed: boolean, locks?: LockManager) {
  for (const part of parts) {
    const value = entry[part]
    if (!value) continue
    if (entry.tabId === tabId) removePart(entry.documentId, part, value.snap)
    else localStorage.setItem(marker + value.snap, '1')
  }
  if (!closed || entry.liveness !== 'locks' || !locks || entry.tabId === tabId) return
  await locks.request(
    'paperleaf.claim.' + entry.tabId + '.' + entry.documentId,
    { ifAvailable: true },
    (lock) => {
      if (!lock) return
      const name = key(entry.documentId, entry.tabId)
      const latest = read(name)
      if (
        latest?.entryId === entry.entryId &&
        [latest.body, latest.title].every(
          (value) => !value || localStorage.getItem(marker + value.snap),
        )
      )
        localStorage.removeItem(name)
    },
  )
}

import { pruneVersions } from '../documents/documentRepository'
import { db } from '../../storage/db'
import { guardedWrite } from '../../storage/guardedWrite'
import { createId } from '../../lib/id'
import { fingerprint, nextRevision, withFreshRevision } from '../documents/revision'
import { countWords, plainText } from '../documents/text'
import type { DocumentRecord, DocumentVersion } from '../documents/types'
import type { BackupFile } from './exportService'
import { withoutLocalFields, type LibraryItem } from '../library/types'

export type CollisionMode = 'keep-both' | 'replace'
const signatures = new WeakMap<DocumentRecord, string>()
function signature(doc: DocumentRecord) {
  let value = signatures.get(doc)
  if (!value) {
    value = fingerprint(doc)
    signatures.set(doc, value)
  }
  return value
}
export async function countCollisions(backup: BackupFile) {
  let count = 0
  for (const doc of backup.documents) {
    const stored = await db.documents.get(doc.id)
    if (stored && fingerprint(stored) !== signature(doc)) count++
  }
  return count
}
function versionKey(version: DocumentVersion) {
  return JSON.stringify([
    version.documentId,
    version.createdAt,
    version.reason,
    fingerprint(version),
  ])
}
export async function mergeBackup(
  backup: BackupFile,
  mode: CollisionMode,
  progress: (done: number, total: number, detail: string) => void,
  signal?: AbortSignal,
) {
  // Added and copied rows are new to this database, so they carry no Undo
  // stamps; an old Undo record can then never match a re-added item. Merging
  // does not change any stamped field of an existing item; a future rule that
  // does must stamp it with a fresh id in this transaction.
  const incoming = new Map(
    backup.items.map((item) => [item.id, withoutLocalFields(item) as LibraryItem]),
  )
  const total = backup.items.length + backup.documents.length
  let done = 0
  return guardedWrite([db.items, db.documents, db.versions], async () => {
    const items: string[] = [],
      saved: DocumentRecord[] = []
    const copies = new Map<string, string>()
    const existing = await db.items.toArray()
    const byId = new Map(existing.map((item) => [item.id, item]))
    const imported = new Map(
      existing
        .filter((item) => item.importedFrom)
        .map((item) => [item.importedFrom!.id + ':' + item.importedFrom!.fingerprint, item.id]),
    )
    for (const item of incoming.values()) {
      signal?.throwIfAborted()
      if (!byId.has(item.id)) {
        await db.items.add(item)
        items.push(item.id)
      }
      progress(++done, total, 'Restoring library')
    }
    for (const doc of backup.documents) {
      signal?.throwIfAborted()
      progress(++done, total, 'Restoring documents')
      const stored = await db.documents.get(doc.id)
      const item = incoming.get(doc.id)
      const current = byId.get(doc.id) ?? item
      if (!item || !current) throw Error('Missing library item')
      if (!stored) {
        const fresh = withFreshRevision({ ...doc, title: current.title })
        await db.documents.add(fresh)
        saved.push(fresh)
        continue
      }
      const fp = signature(doc)
      if (fingerprint(stored) === fp) continue
      if (mode === 'keep-both') {
        const key = doc.id + ':' + fp
        let id = imported.get(key)
        if (!id) {
          id = createId(item.kind)
          const title = item.title + ' (from backup)'
          await db.items.add({
            ...item,
            parentId: current.parentId,
            id,
            title,
            importedFrom: { id: doc.id, fingerprint: fp },
          })
          await db.documents.add(withFreshRevision({ ...doc, id, title }))
          items.push(id)
          imported.set(key, id)
        }
        copies.set(doc.id, id)
      } else {
        await db.versions.add({
          documentId: doc.id,
          title: current.title,
          content: stored.content,
          page: stored.page,
          createdAt: Date.now(),
          reason: 'restore',
          words: countWords(plainText(stored.content)),
        })
        await pruneVersions(doc.id)
        const fresh = { ...doc, title: item.title, rev: nextRevision(doc.updatedAt, stored.rev) }
        await db.documents.put(fresh)
        await db.items.update(doc.id, {
          title: item.title,
          excerpt: item.excerpt,
          words: item.words,
          updatedAt: doc.updatedAt,
        })
        saved.push(fresh)
        items.push(doc.id)
      }
    }
    const seen = new Set<string>()
    const loaded = new Set<string>()
    for (const row of backup.versions) {
      signal?.throwIfAborted()
      const documentId = copies.get(row.documentId) ?? row.documentId
      if (!loaded.has(documentId)) {
        await db.versions
          .where('documentId')
          .equals(documentId)
          .each((version) => {
            seen.add(versionKey(version))
          })
        loaded.add(documentId)
      }
      const version = { ...row, documentId }
      delete version.id
      const key = versionKey(version)
      if (!seen.has(key)) {
        await db.versions.add(version)
        seen.add(key)
      }
    }
    return { items, saved, generation: undefined }
  })
}

import { guardedWrite } from '@/storage/guardedWrite'
import { db, newDatabaseMeta } from '@/storage/db'
import { withFreshRevision } from '@/features/documents/revision'
import type { DocumentRecord, DocumentVersion } from '@/features/documents/types'
import { type LibraryItem, withoutLocalFields } from '@/features/library/types'
import type { Progress } from '../progress'
import { type CollisionMode, mergeBackup } from './mergeBackup'
import type { BackupFile } from './backupFile'

export function restoreBackup(
  backup: BackupFile,
  mode: 'replace' | 'merge',
  progress: Progress,
  signal?: AbortSignal,
  collisions: CollisionMode = 'keep-both',
) {
  return mode === 'replace'
    ? replaceLibrary(backup, progress, signal)
    : mergeBackup(backup, collisions, progress, signal)
}

async function replaceLibrary(backup: BackupFile, progress: Progress, signal?: AbortSignal) {
  const total = backup.items.length + backup.documents.length
  const titles = new Map(backup.items.map((item) => [item.id, item.title]))
  let done = 0
  return guardedWrite([db.items, db.documents, db.versions, db.operations], async () => {
    await Promise.all([
      db.items.clear(),
      db.documents.clear(),
      db.versions.clear(),
      db.operations.clear(),
    ])
    const meta = newDatabaseMeta()
    await db.meta.put(meta)
    for (let i = 0; i < backup.items.length; i += 100) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
      const batch = backup.items.slice(i, i + 100).map(withoutLocalFields) as LibraryItem[]
      await db.items.bulkPut(batch)
      done += batch.length
      progress(done, total, 'Restoring library')
    }
    for (let i = 0; i < backup.documents.length; i += 20) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
      const batch = backup.documents.slice(i, i + 20)
      await db.documents.bulkAdd(
        batch.map((doc) => withFreshRevision({ ...doc, title: titles.get(doc.id) ?? doc.title })),
      )
      done += batch.length
      progress(done, total, 'Restoring documents')
    }
    const versions = backup.versions.map((version) => {
      // Let the database number the versions, so they cannot clash with existing ones.
      const copy: Partial<DocumentVersion> = { ...version }
      delete copy.id
      return copy
    })
    if (versions.length) await db.versions.bulkAdd(versions as DocumentVersion[])
    signal?.throwIfAborted()
    return { generation: meta.generation, items: [] as string[], saved: [] as DocumentRecord[] }
  })
}

import { db } from '@/storage/db'
import type { DocumentRecord, DocumentVersion } from '@/features/documents/types'
import {
  type LegacyLibraryItem,
  type LibraryItem,
  withoutLocalFields,
} from '@/features/library/types'
import { upgradeLegacyItems } from '@/features/library/persistence/legacyItems'
import { repairOrders } from '@/features/library/libraryTree'
import { type Progress, yieldToUi } from '../progress'

export interface BackupFile {
  format: 'paperleaf-backup'
  version: 1
  createdAt: number
  items: LibraryItem[]
  documents: DocumentRecord[]
  versions: DocumentVersion[]
}

export async function createBackup(progress: Progress, signal?: AbortSignal): Promise<Blob> {
  const items = await db.items.toArray()
  const keys = await db.documents.toCollection().primaryKeys()
  const documents: DocumentRecord[] = []
  const total = keys.length + 1
  for (let i = 0; i < keys.length; i += 20) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const batch = await db.documents.bulkGet(keys.slice(i, i + 20))
    documents.push(...batch.filter((d): d is DocumentRecord => Boolean(d)))
    progress(Math.min(i + 20, keys.length), total, 'Reading documents')
    await yieldToUi()
  }
  const versions = await db.versions.toArray()
  progress(total, total, 'Writing file')
  const backup: BackupFile = {
    format: 'paperleaf-backup',
    version: 1,
    createdAt: Date.now(),
    // Undo stamps and the root index field only mean something in this database.
    items: items.map(withoutLocalFields) as LibraryItem[],
    documents,
    versions,
  }
  return new Blob([JSON.stringify(backup)], { type: 'application/json' })
}

export function parseBackup(text: string): BackupFile {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('This file is not a Paperleaf backup (invalid JSON).')
  }
  const backup = data as Partial<BackupFile>
  if (backup?.format !== 'paperleaf-backup' || backup.version !== 1) {
    throw new Error('This file is not a Paperleaf backup.')
  }
  if (!Array.isArray(backup.items) || !Array.isArray(backup.documents)) {
    throw new Error('The backup is incomplete or damaged.')
  }
  // Older backups can hold `book` items. Undo stamps and root positions belong to the
  // database that wrote them, so they are dropped here.
  const items = upgradeLegacyItems(backup.items as LegacyLibraryItem[]).items.map(
    withoutLocalFields,
  ) as LibraryItem[]
  const repaired = new Map(repairOrders(items).map((item) => [item.id, item]))
  return {
    ...backup,
    items: items.map((item) => repaired.get(item.id) ?? item),
    versions: Array.isArray(backup.versions) ? backup.versions : [],
  } as BackupFile
}

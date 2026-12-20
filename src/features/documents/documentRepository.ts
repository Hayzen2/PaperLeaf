import { db } from '../../storage/db'
import type { DocumentRecord, DocumentVersion } from './types'
import { emptyDocument } from './text'

export const starterDocumentId = 'starter-note'
const MAX_VERSIONS_PER_DOCUMENT = 50

/** Kept for compatibility with starter data: the original single note. */
export async function loadStarterDocument(): Promise<DocumentRecord> {
  const existing = await db.documents.get(starterDocumentId)
  if (existing) return existing
  const record: DocumentRecord = {
    id: starterDocumentId,
    title: 'Untitled note',
    content: emptyDocument(),
    updatedAt: Date.now(),
  }
  await db.documents.put(record)
  return record
}

export async function loadDocument(id: string): Promise<DocumentRecord | undefined> {
  return db.documents.get(id)
}

export async function saveDocument(record: DocumentRecord): Promise<void> {
  await db.documents.put(record)
}

export async function addVersion(version: Omit<DocumentVersion, 'id'>): Promise<void> {
  await db.transaction('rw', db.versions, async () => {
    await db.versions.add(version)
    const ids = await db.versions.where('documentId').equals(version.documentId).primaryKeys()
    if (ids.length > MAX_VERSIONS_PER_DOCUMENT) {
      await db.versions.bulkDelete(ids.slice(0, ids.length - MAX_VERSIONS_PER_DOCUMENT))
    }
  })
}

export async function listVersions(documentId: string): Promise<DocumentVersion[]> {
  const versions = await db.versions.where('documentId').equals(documentId).toArray()
  return versions.sort((a, b) => b.createdAt - a.createdAt)
}

export async function latestVersion(documentId: string): Promise<DocumentVersion | undefined> {
  const versions = await listVersions(documentId)
  return versions[0]
}

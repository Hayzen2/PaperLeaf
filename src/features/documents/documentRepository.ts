import { db } from '../../storage/db'
import type { DocumentRecord } from './types'

export const starterDocumentId = 'starter-note'

export async function loadStarterDocument(): Promise<DocumentRecord> {
  const existing = await db.documents.get(starterDocumentId)
  if (existing) return existing
  const record: DocumentRecord = {
    id: starterDocumentId,
    title: 'Untitled note',
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
    updatedAt: Date.now(),
  }
  await db.documents.put(record)
  return record
}

export async function saveDocument(record: DocumentRecord): Promise<void> {
  await db.documents.put(record)
}

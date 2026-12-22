import { guardedWrite } from '@/storage/guardedWrite'
import {
  matchesBase,
  nextRevision,
  RevisionConflict,
  withFreshRevision,
  type Base,
} from './revision'
import { db, session } from '@/storage/db'
import type { DocumentRecord, DocumentVersion } from './types'
import { emptyDocument } from './documentText'

export const starterDocumentId = 'starter-note'
const MAX_VERSIONS_PER_DOCUMENT = 50

/** The first version of the app stored a single note under this fixed id. */
export async function loadStarterDocument(): Promise<DocumentRecord> {
  return guardedWrite([db.documents], async () => {
    const existing = await db.documents.get(starterDocumentId)
    if (existing) return existing
    const record: DocumentRecord = {
      id: starterDocumentId,
      title: 'Untitled note',
      content: emptyDocument(),
      updatedAt: Date.now(),
    }
    const fresh = withFreshRevision(record)
    await db.documents.add(fresh)
    return fresh
  })
}

export async function loadDocument(id: string): Promise<DocumentRecord | undefined> {
  return db.documents.get(id)
}

/** Saves a document only if the stored one is still the version this tab started from. */
export async function saveBodyChecked(
  body: Omit<DocumentRecord, 'title'>,
  base: Base,
  expected = session,
  database = db,
) {
  return guardedWrite(
    [database.documents],
    async () => {
      const stored = await database.documents.get(body.id)
      if (!stored) throw new RevisionConflict('deleted')
      if (!matchesBase(stored, base)) throw new RevisionConflict('changed', stored)
      const { content, page, updatedAt } = body
      const rev = nextRevision(updatedAt, stored.rev)
      await database.documents.put({ ...stored, content, page, updatedAt, rev })
      return rev
    },
    expected,
    database,
  )
}

export async function addVersion(version: Omit<DocumentVersion, 'id'>): Promise<void> {
  await guardedWrite([db.documents, db.items, db.versions], async () => {
    if (!(await db.documents.where('id').equals(version.documentId).count()))
      throw new RevisionConflict('deleted')
    version = {
      ...version,
      title: (await db.items.get(version.documentId))?.title ?? version.title,
    }
    await db.versions.add(version)
    await pruneVersions(version.documentId)
  })
}

/** Call it in the transaction that adds the version. */
export async function pruneVersions(id: string, database = db) {
  const ids = await database.versions.where('documentId').equals(id).primaryKeys()
  if (ids.length > MAX_VERSIONS_PER_DOCUMENT)
    await database.versions.bulkDelete(ids.slice(0, -MAX_VERSIONS_PER_DOCUMENT))
}

export async function listVersions(documentId: string): Promise<DocumentVersion[]> {
  const versions = await db.versions.where('documentId').equals(documentId).toArray()
  return versions.sort((a, b) => b.createdAt - a.createdAt)
}

export async function latestVersion(documentId: string): Promise<DocumentVersion | undefined> {
  const versions = await listVersions(documentId)
  return versions[0]
}

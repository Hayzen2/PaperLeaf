import Dexie, { type EntityTable } from 'dexie'
import type { DocumentRecord } from '../features/documents/types'

export const db = new Dexie('paperleaf') as Dexie & {
  documents: EntityTable<DocumentRecord, 'id'>
}

db.version(1).stores({ documents: 'id, updatedAt' })

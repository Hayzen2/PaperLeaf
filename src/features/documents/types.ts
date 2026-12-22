import type { JSONContent } from '@tiptap/core'
import type { PageSettings } from '../paper/paper'

export interface DocumentRevision {
  n: number
  token: string
  at: number
}
export interface DocumentRecord {
  rev?: DocumentRevision
  id: string
  title: string
  content: JSONContent
  updatedAt: number
  /** Optional per-document page setup; missing values fall back to defaults. */
  page?: Partial<PageSettings>
}

export interface DocumentVersion {
  id?: number
  documentId: string
  title: string
  content: JSONContent
  createdAt: number
  /** Why the snapshot was taken. */
  page?: DocumentRecord['page']
  reason: 'conflict' | 'autosave' | 'manual' | 'restore' | 'conversion'
  words: number
}

export type SaveStatus =
  'idle' | 'loading' | 'saving' | 'saved' | 'error' | 'conflict' | 'deleted' | 'reload-needed'

import type { JSONContent } from '@tiptap/core'
import type { PageSettings } from '@/features/paper/paper'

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
  page?: DocumentRecord['page']
  /** Why the version was saved. */
  reason: 'conflict' | 'autosave' | 'manual' | 'restore' | 'conversion'
  words: number
}

export type SaveStatus =
  'idle' | 'loading' | 'saving' | 'saved' | 'error' | 'conflict' | 'deleted' | 'reload-needed'

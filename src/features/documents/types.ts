import type { JSONContent } from '@tiptap/core'
import type { PageSettings } from '../paper/paper'

export interface DocumentRecord {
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
  reason: 'autosave' | 'manual' | 'restore' | 'conversion'
  words: number
}

export type SaveStatus = 'idle' | 'loading' | 'saving' | 'saved' | 'error'

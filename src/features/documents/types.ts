import type { JSONContent } from '@tiptap/core'

export interface DocumentRecord {
  id: string
  title: string
  content: JSONContent
  updatedAt: number
}

import type { Entry } from './recoveryJournal'
import type { DocumentRecord } from '../types'
import { matchesBase } from '../revision'

/** Compares unsaved work with the stored document. An undefined part needs no recovery. */
export function classifyRecovery(
  entry: Entry,
  generation: string,
  record?: DocumentRecord,
  title?: string,
) {
  const replaced = entry.generation !== generation
  const body = entry.body,
    draft = entry.title
  return {
    body: !body
      ? undefined
      : replaced
        ? 'replaced'
        : !record
          ? 'deleted'
          : JSON.stringify([body.content, body.page]) ===
              JSON.stringify([record.content, record.page])
            ? undefined
            : matchesBase(record, body.base)
              ? 'clean'
              : 'conflict',
    title: !draft
      ? undefined
      : replaced
        ? 'replaced'
        : title === undefined
          ? 'deleted'
          : title === draft.draft
            ? undefined
            : title === draft.expected
              ? 'clean'
              : 'conflict',
  } as const
}

export interface Offer {
  entry: Entry
  id: string
  title: string
  updatedAt: number
  closed: boolean
  state: ReturnType<typeof classifyRecovery>
}

import type { LibraryItem, StampedField } from '../types'
import { sameList } from './tagChanges'

export interface Place {
  parentId: string | null
  order: number
}

export type FieldValue = boolean | string[] | number | null | Place

export interface UndoEntry {
  id: string
  before: FieldValue
  after: FieldValue
}

export function readField(row: LibraryItem, field: StampedField): FieldValue {
  switch (field) {
    case 'favorite':
      return row.favorite
    case 'tags':
      return [...row.tags]
    case 'trash':
      return row.trashedAt
    case 'place':
      return { parentId: row.parentId, order: row.order }
  }
}

export function writeField(field: StampedField, value: FieldValue): Partial<LibraryItem> {
  switch (field) {
    case 'favorite':
      return { favorite: value as boolean }
    case 'tags':
      return { tags: [...(value as string[])] }
    case 'trash':
      return { trashedAt: value as number | null }
    case 'place': {
      const place = value as Place
      return { parentId: place.parentId, order: place.order }
    }
  }
}

export function equalValue(field: StampedField, a: FieldValue, b: FieldValue): boolean {
  if (field === 'tags') return sameList(a as string[], b as string[])
  if (field === 'place') {
    const x = a as Place
    const y = b as Place
    return x.parentId === y.parentId && x.order === y.order
  }
  return a === b
}

/** A copy of the row with one field's stamp set and the other stamps kept. */
export function stamped(row: LibraryItem, field: StampedField, opId: string): LibraryItem {
  return { ...row, stamps: { ...row.stamps, [field]: opId } }
}

/**
 * Adds a new stamp for each changed field, so an older Undo knows the field changed since.
 * Dexie updates one stamp by path and keeps the others.
 */
export function stampChanges(
  changes: Partial<LibraryItem>,
  opId: string,
): Partial<LibraryItem> & Record<string, unknown> {
  const out: Partial<LibraryItem> & Record<string, unknown> = { ...changes }
  if ('favorite' in changes) out['stamps.favorite'] = opId
  if ('tags' in changes) out['stamps.tags'] = opId
  if ('parentId' in changes || 'order' in changes) out['stamps.place'] = opId
  if ('trashedAt' in changes) out['stamps.trash'] = opId
  return out
}

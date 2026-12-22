import { pluralize } from '../../lib/format'
import type { BulkOutcome } from './bulkRepository'

/**
 * Wording of bulk results. Messages state exactly what changed: counts come
 * from the committed outcome, a partial Undo is never called a full one, and
 * a committed operation is never described as having changed nothing.
 */

export type BulkAction =
  | { kind: 'move'; destinationTitle: string }
  | { kind: 'tags' }
  | { kind: 'favourite'; value: boolean }
  | { kind: 'trash' }

const verbs: Record<BulkAction['kind'], string> = {
  move: 'move',
  tags: 'update tags',
  favourite: 'update favourites',
  trash: 'move to Trash',
}

/** Status shown while an operation still runs after a moment, e.g. "Moving 120 items…". */
export function runningLabel(action: BulkAction, count: number): string {
  const items = pluralize(count, 'item')
  switch (action.kind) {
    case 'move':
      return `Moving ${items}…`
    case 'tags':
      return `Updating tags on ${items}…`
    case 'favourite':
      return `Updating favourites on ${items}…`
    case 'trash':
      return `Moving ${items} to Trash…`
  }
}

/** Main line of a success toast. `single` is the title when exactly one item changed. */
export function doneTitle(action: BulkAction, changed: number, single?: string): string {
  const what = single !== undefined && changed === 1 ? `“${single}”` : pluralize(changed, 'item')
  switch (action.kind) {
    case 'move':
      return `Moved ${what} to “${action.destinationTitle}”`
    case 'tags':
      return `Updated tags on ${what}`
    case 'favourite':
      return action.value ? `Added ${what} to favourites` : `Removed ${what} from favourites`
    case 'trash':
      return `Moved ${what} to Trash`
  }
}

/** Second line: everything selected that was not written, by reason. */
export function outcomeDetails(action: BulkAction, outcome: BulkOutcome): string[] {
  const parts: string[] = []
  const { carried, unchanged, skipped } = outcome
  if (carried.length)
    parts.push(
      `${pluralize(carried.length, 'item')} inside ${action.kind === 'trash' ? 'them went' : 'them came'} along`,
    )
  if (unchanged.length) {
    const reason =
      action.kind === 'move'
        ? 'already there'
        : action.kind === 'tags'
          ? 'already had those tags'
          : 'already set'
    parts.push(`${pluralize(unchanged.length, 'item')} ${reason}`)
  }
  if (skipped.deleted.length) parts.push(`${pluralize(skipped.deleted.length, 'item')} deleted`)
  if (skipped.inTrash.length) parts.push(`${pluralize(skipped.inTrash.length, 'item')} in Trash`)
  if (skipped.detached.length)
    parts.push(`${pluralize(skipped.detached.length, 'item')} no longer in the library`)
  if (outcome.note === 'insertion-target-moved')
    parts.push('Placed at the end because the item next to it moved')
  return parts
}

export function nothingTitle(action: BulkAction): string {
  return action.kind === 'move' ? 'Nothing to move' : 'Nothing to change'
}

/** A failure before or during commit: the transaction wrote nothing. */
export function failedTitle(action: BulkAction): string {
  return `Couldn't ${verbs[action.kind]}`
}

export function failedDescription(cause: unknown): string {
  const reason =
    cause instanceof Error && cause.name === 'QuotaExceededError'
      ? 'Browser storage is full.'
      : cause instanceof Error && cause.message
        ? cause.message.replace(/\.?$/, '.')
        : 'Storage error.'
  return `${reason} Nothing was changed.`
}

/** Result of an Undo. */
export function undoTitle(reverted: number, total: number): string {
  if (reverted === total)
    return reverted === 1 ? 'Undone' : `Undid changes to ${pluralize(reverted, 'item')}`
  return `Undid ${reverted} of ${pluralize(total, 'item')}`
}

/** First Undo attempt found later changes and wrote nothing. */
export function conflictTitle(conflicts: number, total: number): string {
  return `${conflicts} of ${pluralize(total, 'item')} changed since`
}

export function conflictDescription(safe: number): string {
  return safe
    ? `Nothing was undone yet. Undo the other ${safe}?`
    : 'Nothing was undone, so the newer changes are kept.'
}

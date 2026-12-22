import { normalizeTag } from '../libraryTree'
import type { LibraryItem } from '../types'

export interface TagSummaryRow {
  tag: string
  /** Selected items holding it, in any spelling. */
  on: number
  of: number
}

export function tagSummary(items: readonly LibraryItem[]): TagSummaryRow[] {
  const counts = new Map<string, number>()
  for (const item of items) {
    const seen = new Set<string>()
    for (const raw of item.tags) {
      const tag = normalizeTag(raw)
      if (!tag || seen.has(tag)) continue
      seen.add(tag)
      counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .map(([tag, on]) => ({ tag, on, of: items.length }))
    .sort((a, b) => b.on - a.on || a.tag.localeCompare(b.tag, 'en'))
}

export type TagChoice = 'leave' | 'add' | 'remove'

export interface TagRow extends TagSummaryRow {
  choice: TagChoice
}

/**
 * Rows for the tag dialog. Tags the user chose stay listed even when another tab removes
 * them from every item.
 */
export function tagRows(
  summary: readonly TagSummaryRow[],
  choices: ReadonlyMap<string, TagChoice>,
  of: number,
): TagRow[] {
  const rows: TagRow[] = summary.map((row) => ({ ...row, choice: choices.get(row.tag) ?? 'leave' }))
  const listed = new Set(summary.map((row) => row.tag))
  for (const [tag, choice] of choices) {
    if (!listed.has(tag) && choice !== 'leave') rows.push({ tag, on: 0, of, choice })
  }
  return rows
}

export interface TagChange {
  add: ReadonlySet<string>
  remove: ReadonlySet<string>
}

export function tagChangeFrom(choices: ReadonlyMap<string, TagChoice>): TagChange {
  const add = new Set<string>()
  const remove = new Set<string>()
  for (const [tag, choice] of choices) {
    if (choice === 'add') add.add(tag)
    else if (choice === 'remove') remove.add(tag)
  }
  return { add, remove }
}

/**
 * Applies a change to stored tags. Spellings of the same tag count as one, and tags the
 * change does not name are kept.
 */
export function applyTagChange(stored: readonly string[], change: TagChange): string[] {
  const seen = new Set<string>()
  const next: string[] = []
  for (const tag of stored) {
    const key = normalizeTag(tag)
    if (!key || change.remove.has(key) || seen.has(key)) continue
    seen.add(key)
    next.push(tag)
  }
  for (const tag of change.add) {
    if (seen.has(tag)) continue
    seen.add(tag)
    next.push(tag)
  }
  return next
}

export function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i])
}

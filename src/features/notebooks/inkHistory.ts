import type { InkPageData } from './notebooks'

/** One undoable change to a handwritten page. */
export interface InkHistoryEntry {
  pageId: string
  before: InkPageData
  after: InkPageData
}

/**
 * Undo and redo for a stack of handwritten pages. Pages are separate
 * documents without an editor, so the view keeps its own bounded history.
 * Pure; unit tested.
 */
export class InkHistory {
  private done: InkHistoryEntry[] = []
  private undone: InkHistoryEntry[] = []

  constructor(private readonly limit = 200) {}

  get canUndo(): boolean {
    return this.done.length > 0
  }

  get canRedo(): boolean {
    return this.undone.length > 0
  }

  push(entry: InkHistoryEntry) {
    this.done.push(entry)
    if (this.done.length > this.limit) this.done.shift()
    this.undone = []
  }

  /** The change to revert: apply its `before` to its page. */
  undo(): InkHistoryEntry | null {
    const entry = this.done.pop()
    if (!entry) return null
    this.undone.push(entry)
    return entry
  }

  /** The change to reapply: apply its `after` to its page. */
  redo(): InkHistoryEntry | null {
    const entry = this.undone.pop()
    if (!entry) return null
    this.done.push(entry)
    return entry
  }

  /** Drops entries for pages that no longer exist (deleted or moved away). */
  forget(pageIds: ReadonlySet<string>) {
    this.done = this.done.filter((entry) => pageIds.has(entry.pageId))
    this.undone = this.undone.filter((entry) => pageIds.has(entry.pageId))
  }
}

/** Default page titles ("Page 3", "Page 3 (copy)") that follow the page's position. */
export function isDefaultPageTitle(title: string): boolean {
  return /^Page \d+(?: \(copy(?: \d+)?\))?$/.test(title)
}

import { canContain } from '../libraryTree'
import type { StoredView } from './storedHierarchy'
import type { Place, UndoEntry } from './undoFields'

const originalParent = (entry: UndoEntry) => (entry.before as Place).parentId

type MoveProblem = 'unsafe-alone' | 'unsafe-with-others'

function findProblem(
  view: StoredView,
  entry: UndoEntry,
  parentAfterUndo: ReadonlyMap<string, string | null>,
  undoneIds: ReadonlySet<string>,
): MoveProblem | null {
  const item = view.rows.get(entry.id)
  const parentId = originalParent(entry)
  const parent = parentId === null ? null : view.rows.get(parentId)
  if (!item || parent === undefined || !canContain(parent?.kind ?? null, item.kind))
    return 'unsafe-alone'

  const visited = new Set([entry.id])
  let passedOtherMove = false
  let ancestorId = parentAfterUndo.get(entry.id) ?? null
  while (ancestorId !== null) {
    const ancestor = view.rows.get(ancestorId)
    if (visited.has(ancestorId) || ancestor?.trashedAt)
      return passedOtherMove ? 'unsafe-with-others' : 'unsafe-alone'
    if (!ancestor) return null
    visited.add(ancestorId)
    if (undoneIds.has(ancestorId)) passedOtherMove = true
    ancestorId = parentAfterUndo.get(ancestorId) ?? null
  }
  return null
}

/** Check all undo moves together to prevent folder cycles. Returns the safe moves. */
export function validateCombinedUndoMoves(
  view: StoredView,
  candidates: readonly UndoEntry[],
): UndoEntry[] {
  let kept = [...candidates]
  for (;;) {
    const parentAfterUndo = new Map<string, string | null>()
    for (const row of view.rows.values()) parentAfterUndo.set(row.id, row.parentId)
    for (const entry of kept) parentAfterUndo.set(entry.id, originalParent(entry))
    const undoneIds = new Set(kept.map((entry) => entry.id))

    const problems = new Map<string, MoveProblem>()
    for (const entry of kept) {
      const problem = findProblem(view, entry, parentAfterUndo, undoneIds)
      if (problem) problems.set(entry.id, problem)
    }
    if (!problems.size) return kept

    // Remove unsafe moves before checking the remaining ones again. A move that only
    // fails because of another move may be safe once the other one is gone.
    const someUnsafeAlone = [...problems.values()].includes('unsafe-alone')
    kept = kept.filter((entry) => {
      const problem = problems.get(entry.id)
      return someUnsafeAlone ? problem !== 'unsafe-alone' : !problem
    })
  }
}

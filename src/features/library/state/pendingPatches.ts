import type { LibraryItem } from '../types'

export interface ItemPatch {
  id: string
  changes: Partial<LibraryItem>
}

type PatchesByItem = Map<string, Map<number, Partial<LibraryItem>>>

/**
 * Tracks patches shown in memory before they are saved. Each patch has its own
 * token, so finishing one never drops another patch of the same item.
 */
export function createPendingPatches() {
  const pending: PatchesByItem = new Map()
  let lastToken = 0

  /** Registers patches and returns a function that forgets them. */
  function hold(patches: ItemPatch[]): () => void {
    const held = patches.map(({ id, changes }) => {
      const token = ++lastToken
      let forItem = pending.get(id)
      if (!forItem) pending.set(id, (forItem = new Map()))
      forItem.set(token, changes)
      return { id, token }
    })
    return () => {
      for (const { id, token } of held) {
        const forItem = pending.get(id)
        forItem?.delete(token)
        if (forItem && !forItem.size) pending.delete(id)
      }
    }
  }

  function snapshot(ids?: readonly string[]): PatchesByItem {
    const copy: PatchesByItem = new Map()
    for (const id of ids ?? pending.keys()) {
      const forItem = pending.get(id)
      if (forItem) copy.set(id, new Map(forItem))
    }
    return copy
  }

  /**
   * Applies patches that were pending at the read or still are. Including the
   * earlier ones stops a row from briefly showing its old value.
   */
  function applyTo(row: LibraryItem, atRead: PatchesByItem): LibraryItem {
    const merged = new Map([...(atRead.get(row.id) ?? []), ...(pending.get(row.id) ?? [])])
    if (!merged.size) return row
    let next = row
    for (const token of [...merged.keys()].sort((a, b) => a - b))
      next = { ...next, ...merged.get(token) }
    return next
  }

  return { hold, snapshot, applyTo }
}

export type PendingPatches = ReturnType<typeof createPendingPatches>

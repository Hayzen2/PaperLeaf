import type Dexie from 'dexie'
import type { EntityTable } from 'dexie'
import { validOrder } from '@/features/library/ordering/positions'
import type { LibraryItem } from '@/features/library/types'

/**
 * IndexedDB cannot index items without a parent. `rootOrder` copies `order` for visible
 * root items, so their positions can be searched too.
 */
export function rootOrderOf(
  row: Pick<LibraryItem, 'order' | 'trashedAt'> & { parentId?: string | null },
): number | undefined {
  const atRoot = (row.parentId ?? null) === null && !row.trashedAt
  return atRoot && validOrder(row.order) ? row.order : undefined
}

export function hasStaleRootOrder(row: LibraryItem): boolean {
  return row.rootOrder !== rootOrderOf(row)
}

function withRootOrder(row: LibraryItem): LibraryItem {
  if (!hasStaleRootOrder(row)) return row
  const copy = { ...row }
  const rootOrder = rootOrderOf(row)
  if (rootOrder === undefined) delete copy.rootOrder
  else copy.rootOrder = rootOrder
  return copy
}

/**
 * Sets `rootOrder` in the same transaction as every write, so no other code has to
 * remember it.
 */
export function maintainRootOrder(database: Dexie) {
  database.use({
    stack: 'dbcore',
    name: 'rootOrder',
    create: (core) => ({
      ...core,
      table(name) {
        const table = core.table(name)
        if (name !== 'items') return table
        return {
          ...table,
          mutate: (request) =>
            table.mutate(
              request.type === 'add' || request.type === 'put'
                ? { ...request, values: request.values.map(withRootOrder) }
                : request,
            ),
        }
      },
    }),
  })
}

/**
 * Corrects `rootOrder` in rows that an older app version wrote. Call it inside a
 * read/write transaction. Returns how many rows changed.
 */
export async function repairRootOrder(items: EntityTable<LibraryItem, 'id'>): Promise<number> {
  const stale = (await items.toArray()).filter(hasStaleRootOrder)
  if (stale.length) await items.bulkPut(stale)
  return stale.length
}

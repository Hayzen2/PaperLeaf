import type Dexie from 'dexie'
import type { EntityTable } from 'dexie'
import { validOrder } from '../features/library/order'
import type { LibraryItem } from '../features/library/types'

/**
 * `rootOrder` makes the library root searchable. IndexedDB leaves items with
 * no parent out of the `parentId` index, so without it the last position at
 * the root could only be found by reading every root item.
 *
 * It is a copy of `order` that exists only on items at the root and outside
 * the Trash. Rows without the field are left out of its index.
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
 * Works out `rootOrder` for every item this connection writes, in the same
 * transaction as the write. Dexie sends all writes through `mutate` with
 * complete rows, including partial updates, so no writer has to remember the
 * field and a value passed in by mistake is corrected.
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
 * Corrects rows whose `rootOrder` is missing or out of date and returns how
 * many there were. Running it again changes nothing. Older builds can write
 * to an upgraded database without knowing the field. Call it inside a
 * read/write transaction on a connection that maintains the field.
 */
export async function repairRootOrder(items: EntityTable<LibraryItem, 'id'>): Promise<number> {
  const stale = (await items.toArray()).filter(hasStaleRootOrder)
  if (stale.length) await items.bulkPut(stale)
  return stale.length
}

import { db } from '@/storage/db'
import { hasStaleRootOrder } from '@/storage/rootOrder'
import { createId } from '@/lib/id'
import { stamped } from '../bulk/undoFields'
import { repairOrders } from '../libraryTree'

/**
 * Repairs unusable positions and the root index. Call it inside a read/write transaction.
 * The new positions are stamped so an older Undo does not overwrite them.
 */
export async function repairPositions(items = db.items): Promise<void> {
  const rows = await items.toArray()
  const opId = createId('op')
  const moved = repairOrders(rows).map((row) => stamped(row, 'place', opId))
  const ids = new Set(moved.map((row) => row.id))
  const stale = rows.filter((row) => !ids.has(row.id) && hasStaleRootOrder(row))
  if (moved.length || stale.length) await items.bulkPut([...moved, ...stale])
}

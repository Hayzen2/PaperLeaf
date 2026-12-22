/**
 * Positions of items among their siblings. A position is any number, so an
 * item can be placed between two others by writing only that item. Doubles run
 * out of values between two neighbours after some insertions there; a few
 * items around the spot are then spread out again.
 */

/** Distance between items that have free space around them. */
export const STEP = 1024

/** Room for about this many halvings is left when items are spread out again. */
const SPARE_HALVINGS = 10

/**
 * True for a position that can be sorted, indexed and still has room after it.
 * Damaged files may hold anything, and adding to a huge number changes nothing.
 */
export function validOrder(order: unknown): order is number {
  return typeof order === 'number' && Math.abs(order) <= Number.MAX_SAFE_INTEGER
}

/** Items without a valid position sort last, in the same way everywhere. */
export function compareOrders(a: unknown, b: unknown): number {
  const x = validOrder(a) ? a : Infinity
  const y = validOrder(b) ? b : Infinity
  return x === y ? 0 : x < y ? -1 : 1
}

/**
 * `count` increasing positions between `low` and `high`, or null when there
 * are not that many different numbers. `null` for a bound means no item there.
 */
export function positionsBetween(
  low: number | null,
  high: number | null,
  count: number,
): number[] | null {
  let at: (i: number) => number
  if (low === null && high === null) at = (i) => i * STEP
  else if (low === null) at = (i) => high! - STEP * (count + 1 - i)
  else if (high === null) at = (i) => low + STEP * i
  else {
    const gap = (high - low) / (count + 1)
    const whole = gap >= 1 && Number.isInteger(low) && Number.isInteger(high)
    at = (i) => (whole ? Math.floor(low + gap * i) : low + gap * i)
  }
  const result: number[] = []
  let previous = low ?? -Infinity
  for (let i = 1; i <= count; i++) {
    const order = at(i)
    if (!validOrder(order) || order <= previous) return null
    result.push(order)
    previous = order
  }
  return high !== null && previous >= high ? null : result
}

/** True when `count` items between the bounds would leave room for later insertions. */
export function hasSpareRoom(low: number | null, high: number | null, count: number): boolean {
  if (low === null || high === null) return true
  const size = Math.max(Math.abs(low), Math.abs(high), Number.MIN_VALUE)
  const smallest = 2 ** (Math.floor(Math.log2(size)) - 52)
  return (high - low) / (count + 1) >= smallest * 2 ** SPARE_HALVINGS
}

import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, type PaperleafDb, session } from '@/storage/db'
import { rootOrderOf } from '@/storage/rootOrder'
import { storageNotice } from '@/storage/storageStatus'
import { createBackup, parseBackup } from '@/features/export/backup/backupFile'
import { restoreBackup } from '@/features/export/backup/restoreBackup'
import { loadLibrary } from '@/features/library/persistence/libraryRepository'
import {
  type CheckedResult,
  moveChecked,
  undoChecked,
  UndoConflict,
  type UndoRecord,
} from '@/features/library/bulk/bulkRepository'
import type { Placement } from '@/features/library/ordering/placement'
import { hasSpareRoom, positionsBetween, validOrder } from '@/features/library/ordering/positions'
import { compareSiblings } from '@/features/library/libraryTree'
import type { LibraryItem } from '@/features/library/types'
import { item } from '../../support/items'
import { secondConnection, seedItems } from '../../support/connections'
import { barrier } from '../../support/sync'
import { memoryStorage } from '../../support/storage'

let other: PaperleafDb
beforeAll(async () => {
  other = await secondConnection()
})
afterAll(() => other.close())
beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()))
afterEach(() => {
  vi.unstubAllGlobals()
  storageNotice.value = null
})

const row = async (id: string) => (await db.items.get(id))!
const before = (id: string): Placement => ({ kind: 'before', id })
const undoOf = (opId: string, result: CheckedResult) =>
  ({ opId, field: 'place', entries: result.entries }) as unknown as UndoRecord

/** Ids as the library shows them. Also checks the positions and the root index. */
async function shown(parentId: string | null): Promise<string[]> {
  const rows = await db.items.toArray()
  for (const r of rows) {
    expect(validOrder(r.order), r.id).toBe(true)
    expect(r.rootOrder, r.id).toBe(rootOrderOf(r))
  }
  return rows
    .filter((r) => r.parentId === parentId && !r.trashedAt)
    .sort(compareSiblings)
    .map((r) => r.id)
}

/** The same list at the root and inside a folder: they use different indexes. */
const PLACES = [
  ['the root', null],
  ['a folder', 'P'],
] as const
/** Holds the notes to move, and `P`, away from the list under test. */
const outside = [
  item('Q', null, 'folder', { order: -1e6 }),
  item('P', null, 'folder', { order: -1e6 + 1 }),
  ...Array.from({ length: 60 }, (_, i) => item('m' + i, 'Q', 'note', { order: i })),
]
const list = async (parentId: string | null) =>
  (await shown(parentId)).filter((id) => id !== 'P' && id !== 'Q')

describe('positions', () => {
  it('keeps whole numbers while they fit and uses fractions after that', () => {
    expect(positionsBetween(null, null, 2)).toEqual([1024, 2048])
    expect(positionsBetween(10, null, 2)).toEqual([1034, 2058])
    expect(positionsBetween(null, 10, 2)).toEqual([-2038, -1014])
    expect(positionsBetween(10, 20, 1)).toEqual([15])
    expect(positionsBetween(10, 11, 1)).toEqual([10.5])
    expect(positionsBetween(10, 11, 3)).toEqual([10.25, 10.5, 10.75])
  })

  it('refuses when there is no number left', () => {
    expect(positionsBetween(5, 5, 1)).toBeNull()
    expect(positionsBetween(6, 5, 1)).toBeNull()
    const big = 1_766_000_000_000
    expect(positionsBetween(big, big + 2 ** -12, 1)).toBeNull()
    expect(positionsBetween(Number.MAX_SAFE_INTEGER, null, 1)).toBeNull()
    expect(hasSpareRoom(big, big + 0.01, 1)).toBe(false)
    expect(hasSpareRoom(big, big + 4, 1)).toBe(true)
  })

  it('accepts only numbers that sort and leave room after them', () => {
    for (const order of [0, -5, 1.5, 1e12]) expect(validOrder(order)).toBe(true)
    for (const order of [NaN, Infinity, -Infinity, 1e300, '5', null, undefined])
      expect(validOrder(order)).toBe(false)
  })
})

describe.each(PLACES)('reordering in %s', (_, parentId) => {
  const note = (id: string, order: number, extra: Partial<LibraryItem> = {}) =>
    item(id, parentId, 'note', { order, ...extra })

  it('writes only the moved item between consecutive positions', async () => {
    const notes = Array.from({ length: 50 }, (_, i) => note('n' + i, 3000 + i))
    await seedItems([...outside, ...notes])
    const result = await moveChecked('op', ['n40'], parentId, before('n7'))
    expect(result.entries.map((e) => e.id)).toEqual(['n40'])
    expect(await row('n40')).toMatchObject({ order: 3006.5, stamps: { place: 'op' } })
    expect((await list(parentId)).slice(5, 9)).toEqual(['n5', 'n6', 'n40', 'n7'])
  })

  it.each([3000, 1_766_000_000_000])(
    'survives many insertions between the same two items at %i',
    async (start) => {
      const notes = Array.from({ length: 200 }, (_, i) => note('n' + i, start + i))
      await seedItems([...outside, ...notes])
      const expected = notes.map((n) => n.id)
      let rebalances = 0
      for (let i = 0; i < 60; i++) {
        const { outcome } = await moveChecked('op' + i, ['m' + i], parentId, before('n100'))
        expected.splice(expected.indexOf('n100'), 0, 'm' + i)
        if (outcome.reordered.length) rebalances++
        // Only a small part of the list may ever move over.
        expect(outcome.reordered.length).toBeLessThanOrEqual(64)
      }
      expect(await list(parentId)).toEqual(expected)
      expect(rebalances).toBeGreaterThan(0)
      expect(rebalances).toBeLessThan(12)
    },
  )

  it('separates identical positions without touching the rest', async () => {
    const notes = [
      ...Array.from({ length: 30 }, (_, i) => note('a' + i, i)),
      ...['w', 'x', 'y', 'z'].map((id) => note(id, 100)),
      ...Array.from({ length: 30 }, (_, i) => note('b' + i, 200 + i)),
    ]
    await seedItems([...outside, ...notes])
    const result = await moveChecked('op', ['m0'], parentId, before('y'))
    expect(result.outcome.reordered.length).toBeLessThanOrEqual(2)
    const ids = await list(parentId)
    expect(ids.slice(29, 36)).toEqual(['a29', 'w', 'x', 'm0', 'y', 'z', 'b0'])
    for (const id of result.outcome.reordered) expect(['w', 'x', 'y', 'z']).toContain(id)
  })

  it('undoes a drop and every neighbour that moved over for it', async () => {
    const notes = ['a', 'b', 'c', 'd', 'e'].map((id) => note(id, 5))
    await seedItems([...outside, ...notes])
    const original = await db.items.toArray()
    const result = await moveChecked('op', ['e'], parentId, before('c'))
    expect(await list(parentId)).toEqual(['a', 'b', 'e', 'c', 'd'])
    expect(result.outcome.reordered.length).toBeGreaterThan(0)
    await undoChecked(undoOf('op', result), 'undo', 'all')
    expect(await list(parentId)).toEqual(['a', 'b', 'c', 'd', 'e'])
    const place = (r: LibraryItem) => [r.id, r.parentId, r.order, r.rootOrder]
    expect((await db.items.toArray()).map(place)).toEqual(original.map(place))
  })

  it('does not undo a neighbour that another tab moved after the drop', async () => {
    await seedItems([...outside, ...['a', 'b', 'c', 'd', 'e'].map((id) => note(id, 5))])
    const result = await moveChecked('op', ['e'], parentId, before('c'))
    const neighbour = result.outcome.reordered[0]!
    await moveChecked('later', [neighbour], 'Q', undefined, other)
    const record = undoOf('op', result)
    await expect(undoChecked(record, 'undo', 'all')).rejects.toBeInstanceOf(UndoConflict)
    const { reverted, conflicts } = await undoChecked(record, 'undo', 'others')
    expect(conflicts).toEqual([neighbour])
    expect(reverted).toContain('e')
    expect((await row(neighbour)).parentId).toBe('Q')
    await shown(parentId)
  })

  it('serializes drops into the same gap from two tabs', async () => {
    const notes = Array.from({ length: 20 }, (_, i) => note('n' + i, 1_766_000_000_000 + i))
    await seedItems([...outside, ...notes])
    const start = barrier(24)
    await Promise.all(
      Array.from({ length: 24 }, (_, i) =>
        start().then(() =>
          moveChecked('op' + i, ['m' + i], parentId, before('n10'), i % 2 ? db : other),
        ),
      ),
    )
    const ids = await list(parentId)
    expect(ids.filter((id) => id.startsWith('n'))).toEqual(notes.map((n) => n.id))
    expect(ids.slice(10, 34).every((id) => id.startsWith('m'))).toBe(true)
    expect(ids[34]).toBe('n10')
    const orders = (await db.items.toArray()).filter((r) => r.parentId === parentId)
    expect(new Set(orders.map((r) => r.order)).size).toBe(orders.length)
  })

  it('always gives the requested order and leaves other items alone', async () => {
    // Fixed pseudo-random sequence, so a failure can be repeated.
    let seed = 11
    const next = (n: number) => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n)
    for (let round = 0; round < 150; round++) {
      const spread = [1, 3, 40, 5000][next(4)]!
      const scale = [1, 2 ** -40, 1e9][next(3)]!
      const notes = Array.from({ length: 1 + next(30) }, (_, i) =>
        note('n' + i, next(spread) * scale, { trashedAt: next(6) ? null : 1 }),
      )
      await seedItems([...outside.slice(0, 5), ...notes])
      const live = notes.filter((n) => !n.trashedAt).sort(compareSiblings)
      const target = live.length && next(2) ? live[next(live.length)]!.id : 'm0'
      const anchor = notes[next(notes.length)]!
      const placement = ([{ kind: 'append' }, { kind: 'end' }, before(anchor.id)] as const)[
        next(3)
      ]!
      const inPlace = target !== 'm0'
      const ids = live.map((n) => n.id)
      if (!(inPlace && placement.kind === 'append')) {
        const rest = ids.filter((id) => id !== target)
        const at = placement.kind === 'before' ? rest.indexOf(placement.id) : -1
        // Dropping an item before itself names no sibling, so it goes to the end.
        rest.splice(at < 0 ? rest.length : at, 0, target)
        ids.splice(0, ids.length, ...rest)
      }
      const result = await moveChecked('op' + round, [target], parentId, placement)
      expect(await list(parentId), `round ${round}`).toEqual(ids)
      const written = new Set(result.entries.map((e) => e.id))
      for (const n of notes) if (!written.has(n.id)) expect((await row(n.id)).order).toBe(n.order)
    }
    // 150 rounds can pass the default 5 seconds when other test files run at the same time.
  }, 20_000)
})

describe('unusable positions', () => {
  const broken = () => [
    ...outside.slice(0, 2),
    item('a', 'P', 'note', { order: 10 }),
    item('c', 'P', 'note', { order: NaN }),
    item('b', 'P', 'note', { order: 'x' as unknown as number }),
    item('r', null, 'note', { order: 1e300 }),
  ]

  it('are repaired when the library loads, with a stamp, and stay as shown', async () => {
    await seedItems(broken())
    const loaded = await loadLibrary()
    expect(loaded.find((r) => r.id === 'b')!.order).toBe(1034)
    expect(await shown('P')).toEqual(['a', 'b', 'c'])
    expect((await row('r')).rootOrder).toBe((await row('r')).order)
    expect((await row('b')).stamps?.place).toBeTruthy()
    expect(await row('a')).not.toHaveProperty('stamps')
    const put = vi.spyOn(db.items, 'bulkPut')
    await loadLibrary()
    expect(put).not.toHaveBeenCalled()
    put.mockRestore()
  })

  it('do not stop a drop next to them', async () => {
    await seedItems(broken())
    await moveChecked('op', ['a'], 'P', before('c'))
    expect(await shown('P')).toEqual(['b', 'a', 'c'])
  })
})

describe('backups', () => {
  it('keep fractions, accept older whole positions and repair damaged ones', async () => {
    await db.documents.clear()
    await seedItems([
      item('P', null, 'folder', { order: 1024 }),
      item('a', 'P', 'note', { order: 3000 }),
      item('m', 'P', 'note', { order: 3000.5 }),
      item('b', 'P', 'note', { order: 3001 }),
    ])
    const text = await (await createBackup(() => {})).text()
    const file = JSON.parse(text)
    // JSON has no way to write NaN, so a damaged position arrives as null.
    file.items.push({ ...item('z', 'P'), order: null }, { ...item('y', 'P'), order: undefined })
    const generation = async () => {
      session.generation = (await db.meta.get('database'))!.generation
    }
    await generation()
    await restoreBackup(parseBackup(JSON.stringify(file)), 'replace', () => {})
    await generation()
    expect(await shown('P')).toEqual(['a', 'm', 'b', 'y', 'z'])
    expect((await row('m')).order).toBe(3000.5)
    await db.items.bulkDelete(['m', 'z'])
    await restoreBackup(parseBackup(JSON.stringify(file)), 'merge', () => {})
    expect(await shown('P')).toEqual(['a', 'm', 'b', 'y', 'z'])
  })
})

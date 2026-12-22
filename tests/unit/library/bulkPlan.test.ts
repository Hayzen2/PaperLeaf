import { describe, expect, it } from 'vitest'
import {
  applyTagChange,
  tagChangeFrom,
  type TagChoice,
  tagRows,
  tagSummary,
} from '@/features/library/bulk/tagChanges'
import {
  classify,
  stillHidden,
  storedView,
  topLevelStored,
} from '@/features/library/bulk/storedHierarchy'
import { validateCombinedUndoMoves } from '@/features/library/bulk/undoMoves'
import { destinations, kindConflict, topLevel } from '@/features/library/bulk/destinations'
import { equalValue, stampChanges, type UndoEntry } from '@/features/library/bulk/undoFields'
import { orderByPositions, treeOrder, treePositions } from '@/features/library/ordering/treeOrder'
import { placeOrders } from '@/features/library/ordering/placement'
import { indexItems } from '@/features/library/libraryTree'
import { item, rowsOf } from '../../support/items'

/** root: folder F (notes n1, n2, folder G (note g1)), notebook B (chapter c1 (page p1)), note r */
function library() {
  return [
    item('F', null, 'folder', { order: 1024 }),
    item('n1', 'F', 'note', { order: 1024 }),
    item('n2', 'F', 'note', { order: 2048 }),
    item('G', 'F', 'folder', { order: 3072 }),
    item('g1', 'G', 'note'),
    item('B', null, 'notebook', { order: 2048 }),
    item('c1', 'B', 'chapter'),
    item('p1', 'c1', 'page'),
    item('r', null, 'note', { order: 3072 }),
  ]
}

describe('stored view', () => {
  it('classifies missing, trashed, detached and visible items', () => {
    const rows = rowsOf([
      ...library(),
      item('T', null, 'folder', { trashedAt: 5 }),
      item('t1', 'T'),
      item('x', 'y', 'folder'),
      item('y', 'x', 'folder'),
      item('a', 'b', 'folder'),
      item('b', 'c', 'folder'),
      item('c', 'a', 'folder'),
      item('orphan', 'gone'),
    ])
    const view = storedView(rows)
    expect(view.status('nope')).toBe('missing')
    expect(view.status('T')).toBe('in-trash')
    expect(view.status('t1')).toBe('in-trash')
    expect(view.status('x')).toBe('detached')
    expect(view.status('c')).toBe('detached')
    expect(view.status('orphan')).toBe('visible')
    expect(view.status('p1')).toBe('visible')
    expect(view.chain('p1')).toEqual(['c1', 'B'])
    expect(view.chain('a')).toEqual(['b', 'c'])
    expect(view.chain('orphan')).toEqual([])
    expect(classify(view, ['p1', 'nope', 't1', 'x', 'p1'])).toEqual({
      visible: ['p1'],
      deleted: ['nope'],
      inTrash: ['t1'],
      detached: ['x'],
    })
  })

  it('splits top-level items from carried descendants, at any depth and branch', () => {
    const view = storedView(rowsOf(library()))
    expect(topLevelStored(view, ['g1', 'F', 'n2', 'p1', 'r'])).toEqual({
      tops: ['F', 'p1', 'r'],
      carried: ['g1', 'n2'],
    })
    expect(topLevel(indexItems(library()), ['G', 'g1'])).toEqual(['G'])
  })
})

describe('in-memory planning', () => {
  it('orders ids by the library tree and equals folder order within a folder', () => {
    const index = indexItems(library())
    expect(treeOrder(index, ['r', 'p1', 'n2', 'F'])).toEqual(['F', 'n2', 'p1', 'r'])
    expect(treeOrder(index, ['G', 'n1', 'n2'])).toEqual(['n1', 'n2', 'G'])
    expect(treeOrder(index, ['zz', 'n1'])).toEqual(['n1', 'zz'])
  })

  it('offers only valid destinations and names incompatible kinds', () => {
    const rows = [
      ...library(),
      item('T', null, 'folder', { trashedAt: 5 }),
      item('x', 'y', 'folder'),
      item('y', 'x', 'folder'),
    ]
    const index = indexItems(rows)
    const pick = (...ids: string[]) => ids.map((id) => index.byId.get(id)!)
    const plan = destinations(index, pick('F', 'r'))
    const ids = plan.items.map((target) => target.id).sort()
    // Not F (selected), not G (inside F), not T (trashed), not x/y (detached), not c1 (no notes).
    expect(ids).toEqual(['B'])
    expect(plan.root).toBe(false)
    const notes = destinations(index, pick('n1'))
    expect(notes.root).toBe(true)
    expect(notes.items.map((target) => target.id).sort()).toEqual(['B', 'G'])
    expect(kindConflict(['page', 'notebook'])).toBe(
      'Pages and notebooks cannot be moved to the same place.',
    )
    expect(kindConflict(['note', 'folder'])).toBeNull()
  })
})

describe('ordering', () => {
  it('appends after the largest stored order', () => {
    const siblings = [
      item('a', 'P', 'note', { order: 5000 }),
      item('b', 'P', 'note', { order: 10 }),
    ]
    const result = placeOrders(siblings, [item('m', 'Q'), item('n', 'Q')], { kind: 'append' }, 'P')
    expect([...result.orders]).toEqual([
      ['m', 6024],
      ['n', 7048],
    ])
    expect(result.fallback).toBe(false)
    expect(placeOrders([], [item('m', 'Q')], { kind: 'append' }, 'P').orders.get('m')).toBe(1024)
  })

  it('leaves items already in place for an ordinary move but not for an explicit drop at the end', () => {
    const siblings = [
      item('a', 'P', 'note', { order: 1024 }),
      item('m', 'P', 'note', { order: 2048 }),
    ]
    const moving = [siblings[0]!]
    expect(placeOrders(siblings, moving, { kind: 'append' }, 'P').orders.size).toBe(0)
    expect([...placeOrders(siblings, moving, { kind: 'end' }, 'P').orders]).toEqual([['a', 3072]])
    // Already last: an explicit drop at the end changes nothing.
    expect(placeOrders(siblings, [siblings[1]!], { kind: 'end' }, 'P').orders.size).toBe(0)
  })

  it('inserts into a gap, and moves over as few siblings as possible when there is none', () => {
    const siblings = [
      item('a', 'P', 'note', { order: 1024 }),
      item('b', 'P', 'note', { order: 2048 }),
      item('c', 'P', 'note', { order: 3072 }),
    ]
    const gap = placeOrders(siblings, [item('m', 'Q')], { kind: 'before', id: 'b' }, 'P')
    expect([...gap.orders]).toEqual([['m', 1536]])
    // Consecutive positions still have room for a fraction between them.
    const close = siblings.map((row, i) => ({ ...row, order: 7 + i }))
    const between = placeOrders(close, [item('m', 'Q')], { kind: 'before', id: 'b' }, 'P')
    expect([...between.orders]).toEqual([['m', 7.5]])
    // Equal positions leave no room. They sort by title, so only `a` is before `b`.
    const tied = [
      item('b', 'P', 'note', { order: 5 }),
      item('a', 'P', 'note', { order: 5 }),
      item('c', 'P', 'note', { order: 5 }),
    ]
    const moved = placeOrders(tied, [item('m', 'Q')], { kind: 'before', id: 'b' }, 'P')
    expect([...moved.orders]).toEqual([
      ['a', -2043],
      ['m', -1019],
    ])
  })

  it('asks for more siblings instead of guessing beyond the ones it knows', () => {
    const tied = [1, 2, 3].map((i) => item('t' + i, 'P', 'note', { order: 5 }))
    const part = { start: false, end: false }
    const place = { kind: 'before', id: 't2' } as const
    const result = placeOrders(tied, [item('m', 'Q')], place, 'P', part)
    expect(result.incomplete).toBe(true)
    expect(result.orders.size).toBe(0)
  })

  it('appends and reports a fallback when the insertion sibling is gone', () => {
    const siblings = [item('a', 'P', 'note', { order: 1024 })]
    const result = placeOrders(siblings, [item('m', 'Q')], { kind: 'before', id: 'gone' }, 'P')
    expect([...result.orders]).toEqual([['m', 2048]])
    expect(result.fallback).toBe(true)
  })
})

describe('tags', () => {
  it('summarizes by normalized form and counts each item once', () => {
    const rows = [
      item('a', null, 'note', { tags: ['Draft', 'draft', 'x'] }),
      item('b', null, 'note', { tags: ['draft'] }),
    ]
    expect(tagSummary(rows)).toEqual([
      { tag: 'draft', on: 2, of: 2 },
      { tag: 'x', on: 1, of: 2 },
    ])
  })

  it('applies additions and removals, keeps unrelated tags and collapses duplicates', () => {
    const change = { add: new Set(['new', 'keep']), remove: new Set(['draft']) }
    expect(applyTagChange(['keep', 'Draft', 'other', 'draft', 'Keep'], change)).toEqual([
      'keep',
      'other',
      'new',
    ])
    expect(applyTagChange(['A', 'a', 'b'], { add: new Set(), remove: new Set() })).toEqual([
      'A',
      'b',
    ])
    // Already holding the tag: the result equals the stored list.
    expect(applyTagChange(['x'], { add: new Set(['x']), remove: new Set() })).toEqual(['x'])
  })

  it('keeps dialog choices when the summary changes', () => {
    const choices = new Map<string, TagChoice>([
      ['old', 'remove'],
      ['gone', 'add'],
      ['idle', 'leave'],
    ])
    const rows = tagRows(
      [
        { tag: 'old', on: 2, of: 3 },
        { tag: 'draft', on: 1, of: 3 },
      ],
      choices,
      3,
    )
    expect(rows).toEqual([
      { tag: 'old', on: 2, of: 3, choice: 'remove' },
      { tag: 'draft', on: 1, of: 3, choice: 'leave' },
      { tag: 'gone', on: 0, of: 3, choice: 'add' },
    ])
    const change = tagChangeFrom(choices)
    expect([...change.add]).toEqual(['gone'])
    expect([...change.remove]).toEqual(['old'])
  })
})

describe('undo validation', () => {
  const place = (parentId: string | null, order = 1024) => ({ parentId, order })
  const entry = (id: string, beforeParent: string | null, afterParent: string | null) =>
    ({ id, before: place(beforeParent), after: place(afterParent) }) as UndoEntry

  it('removes reversions that form a cycle only together', () => {
    // X was moved out of A, Y out of B. Now A is inside Y and B is inside X.
    const rows = rowsOf([
      item('D', null, 'folder'),
      item('X', 'D', 'folder'),
      item('Y', 'D', 'folder'),
      item('A', 'Y', 'folder'),
      item('B', 'X', 'folder'),
    ])
    const view = storedView(rows)
    const entries = [entry('X', 'A', 'D'), entry('Y', 'B', 'D')]
    expect(validateCombinedUndoMoves(view, [entries[0]!])).toHaveLength(1)
    expect(validateCombinedUndoMoves(view, [entries[1]!])).toHaveLength(1)
    expect(validateCombinedUndoMoves(view, entries)).toEqual([])
  })

  it('removes entries that become unsafe after another is removed, and keeps safe ones', () => {
    const rows = rowsOf([
      item('R', null, 'folder'),
      item('P', null, 'folder', { trashedAt: 9 }),
      item('a', 'R', 'folder'),
      item('b', 'R', 'folder'),
      item('c', 'R', 'note'),
      item('d', 'R', 'note'),
      item('x', 'y', 'folder'),
      item('y', 'x', 'folder'),
    ])
    const view = storedView(rows)
    // a goes back into trashed P (unsafe); b goes back into a, which then stays in R.
    const kept = validateCombinedUndoMoves(view, [
      entry('a', 'P', 'R'),
      entry('b', 'a', 'R'),
      entry('c', 'gone', 'R'),
      entry('d', 'x', 'R'),
      entry('e', null, 'R'),
    ])
    expect(kept.map((e) => e.id)).toEqual(['b'])
    // A chain where the first entry is unsafe and the next depends on it.
    const chain = validateCombinedUndoMoves(view, [entry('a', 'P', 'R'), entry('b', 'P', 'R')])
    expect(chain).toEqual([])
  })

  it('ends for many entries', () => {
    const items = [item('R', null, 'folder')]
    const entries: UndoEntry[] = []
    for (let i = 0; i < 200; i++) {
      items.push(item('f' + i, 'R', 'folder'))
      entries.push(entry('f' + i, i ? 'f' + (i - 1) : 'f199', 'R'))
    }
    expect(validateCombinedUndoMoves(storedView(rowsOf(items)), entries)).toEqual([])
  })

  it('stamps exactly the stamped fields a patch changes and compares values', () => {
    expect(stampChanges({ parentId: null, lastOpenedAt: 1 }, 'op')).toEqual({
      parentId: null,
      lastOpenedAt: 1,
      'stamps.place': 'op',
    })
    expect(stampChanges({ trashedAt: null, favorite: true, tags: [] }, 'op')).toMatchObject({
      'stamps.trash': 'op',
      'stamps.favorite': 'op',
      'stamps.tags': 'op',
    })
    expect(Object.keys(stampChanges({ excerpt: 'x', updatedAt: 2 }, 'op'))).toEqual([
      'excerpt',
      'updatedAt',
    ])
    expect(equalValue('tags', ['a', 'b'], ['a', 'b'])).toBe(true)
    expect(equalValue('tags', ['a', 'b'], ['b', 'a'])).toBe(false)
    expect(equalValue('place', place('a', 1), place('a', 1))).toBe(true)
    expect(equalValue('place', place('a', 1), place('a', 2))).toBe(false)
    expect(equalValue('favorite', true, true)).toBe(true)
    expect(equalValue('trash', 5, null)).toBe(false)
  })

  it('reports restored items that stay hidden under a trashed ancestor', () => {
    const view = storedView(
      rowsOf([item('P', null, 'folder', { trashedAt: 3 }), item('c', 'P'), item('d', null)]),
    )
    expect(stillHidden(view, ['c', 'd'])).toEqual(['c'])
  })
})

describe('ordering by cached positions', () => {
  it('matches tree order, with unreachable ids last in their given order', () => {
    const index = indexItems([
      item('A', null, 'folder', { order: 1 }),
      item('a2', 'A', 'note', { order: 2 }),
      item('a1', 'A', 'note', { order: 1 }),
      item('B', null, 'folder', { order: 2 }),
      item('b1', 'B', 'note'),
      item('orphan', 'gone', 'note'),
    ])
    const ids = ['b1', 'orphan', 'a2', 'missing', 'A', 'a1']
    const ordered = orderByPositions(treePositions(index), ids)
    expect(ordered).toEqual(['A', 'a1', 'a2', 'b1', 'orphan', 'missing'])
    expect(ordered).toEqual(treeOrder(index, ids))
  })
})

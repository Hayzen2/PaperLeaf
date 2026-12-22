import { describe, expect, it } from 'vitest'
import {
  deselectShown,
  emptySelection,
  notShownCount,
  prune,
  range,
  selectAll,
  toggle,
  type SelectionState,
} from '@/features/library/selection/selectionModel'

const state = (ids: string[], anchor: string | null = null): SelectionState => ({
  ids: new Set(ids),
  anchor,
})
const shown = ['a', 'b', 'c', 'd', 'e']

describe('selection model', () => {
  it('toggles an item on and off and moves the anchor', () => {
    const one = toggle(emptySelection, 'b')
    expect([...one.ids]).toEqual(['b'])
    expect(one.anchor).toBe('b')
    const two = toggle(one, 'b')
    expect(two.ids.size).toBe(0)
    expect(two.anchor).toBe('b')
  })

  it('adds a range in surface order in both directions and never removes', () => {
    const down = range(state(['e'], 'b'), 'd', shown)
    expect([...down.ids].sort()).toEqual(['b', 'c', 'd', 'e'])
    expect(down.anchor).toBe('b')
    const up = range(state([], 'd'), 'a', shown)
    expect([...up.ids].sort()).toEqual(['a', 'b', 'c', 'd'])
    // Items inside the range that were already selected stay selected.
    const again = range(state(['c'], 'b'), 'c', shown)
    expect(again.ids.has('c')).toBe(true)
  })

  it('toggles and moves the anchor when the anchor is not shown in the surface', () => {
    const next = range(state(['x'], 'x'), 'c', shown)
    expect([...next.ids].sort()).toEqual(['c', 'x'])
    expect(next.anchor).toBe('c')
    const none = range(emptySelection, 'a', shown)
    expect([...none.ids]).toEqual(['a'])
  })

  it('selects all selectable ids only and keeps others', () => {
    const next = selectAll(state(['x']), ['a', 'c'])
    expect([...next.ids].sort()).toEqual(['a', 'c', 'x'])
    const same = state(['a', 'c'])
    expect(selectAll(same, ['a', 'c'])).toBe(same)
  })

  it('deselects shown ids and keeps ids that are not shown', () => {
    const next = deselectShown(state(['a', 'b', 'x'], 'a'), ['a', 'b', 'c'])
    expect([...next.ids]).toEqual(['x'])
    expect(next.anchor).toBeNull()
    expect(deselectShown(state(['a', 'x'], 'x'), ['a']).anchor).toBe('x')
  })

  it('prunes ids that stop being visible and clears a dropped anchor', () => {
    const start = state(['a', 'b', 'c'], 'b')
    const next = prune(start, (id) => id !== 'b')
    expect([...next.ids]).toEqual(['a', 'c'])
    expect(next.anchor).toBeNull()
    expect(prune(start, () => true)).toBe(start)
    // The anchor can be an unselected visible item; it stays while it is visible.
    expect(prune(state(['a'], 'z'), () => true).anchor).toBe('z')
  })

  it('counts selected items that a surface does not show', () => {
    expect(notShownCount(state(['a', 'x', 'y']), new Set(shown))).toBe(2)
    expect(notShownCount(emptySelection, new Set(shown))).toBe(0)
  })

  it('never changes its input', () => {
    const start = state(['a'], 'a')
    const frozen = new Set(start.ids)
    toggle(start, 'b')
    range(start, 'c', shown)
    selectAll(start, shown)
    deselectShown(start, shown)
    prune(start, () => false)
    expect(start.ids).toEqual(frozen)
    expect(start.anchor).toBe('a')
  })
})

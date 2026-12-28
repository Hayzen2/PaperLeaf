import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pixelArea } from '@/features/ink/drawing/changedAreas'
import {
  createRegionStore,
  MAX_STORED_PIXELS,
  storedPixels,
} from '@/features/ink/drawing/regionStore'
import type { InkStroke } from '@/features/ink/types'
import { recordedContext } from '../../support/canvasContext'

const stroke = (x: number, y: number): InkStroke => ({
  id: `${x}-${y}`,
  color: 'ink',
  width: 2,
  points: [
    { x, y, pressure: 0.5, timestamp: 0 },
    { x: x + 4, y: y + 4, pressure: 0.5, timestamp: 8 },
  ],
})
const canvas = { width: 2000, height: 2000 } as HTMLCanvasElement
const view = { width: 2000, height: 2000, zoom: 1, pan: { x: 0, y: 0 } }
const area = (x: number, y: number, right: number, bottom: number) =>
  pixelArea(canvas, view, x, y, right, bottom)

const pictures: { width: number; height: number }[] = []
class FakeOffscreenCanvas {
  constructor(
    public width: number,
    public height: number,
  ) {
    pictures.push(this)
  }
  getContext = () => recordedContext().ctx
}

const stores: ReturnType<typeof createRegionStore>[] = []
const newStore = () => {
  const store = createRegionStore()
  stores.push(store)
  return store
}
/** Where pictures were copied to, and what was only cleared. */
function show(found: ReturnType<ReturnType<typeof createRegionStore>['find']>) {
  const { ctx, log } = recordedContext()
  found!.show(ctx)
  return {
    cleared: log.filter(([call]) => call === 'clearRect').map(([, ...box]) => box),
    copied: log.filter(([call]) => call === 'drawImage').map((call) => call.slice(6)),
  }
}

beforeEach(() => vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas))
afterEach(() => {
  for (const store of stores.splice(0)) store.clear()
  pictures.length = 0
  vi.unstubAllGlobals()
})

const [a, b] = [stroke(10, 10), stroke(100, 10)]

describe('stored regions', () => {
  it('cover only tiles that change and have ink', () => {
    const store = newStore()
    const same = stroke(170, 10)
    // Ink in two corners, nothing in the others, and one stroke that stays.
    store.save(canvas, view, area(0, 0, 200, 200), [a, stroke(135, 135), same], [same])
    expect(pictures).toMatchObject([
      { width: 32, height: 32 },
      { width: 32, height: 32 },
    ])
    expect(storedPixels()).toBe(2 * 32 * 32)
  })

  it('give their memory back as soon as the canvas shows the same', () => {
    const store = newStore()
    store.save(canvas, view, area(5, 5, 120, 20), [a, b], [])
    const stored = storedPixels()
    // One of two strokes is back, so the picture is still needed for the other one.
    const result = show(store.find(canvas, view, area(5, 5, 20, 20), [], [a]))
    expect(result).toEqual({ cleared: [[0, 0, 32, 32]], copied: [[0, 0, 32, 32]] })
    expect(storedPixels()).toBe(stored)
    show(store.find(canvas, view, area(90, 0, 120, 20), [a], [a, b]))
    expect(storedPixels()).toBe(0)
    expect(pictures[0]).toMatchObject({ width: 0, height: 0 })
  })

  it('are found only for the same strokes in the same order', () => {
    const store = newStore()
    const over = stroke(12, 12)
    const box = area(0, 0, 32, 32)
    store.save(canvas, view, box, [a, over], [])
    expect(store.find(canvas, view, box, [], [over, a])).toBeNull()
    expect(store.find(canvas, view, box, [], [a])).toBeNull()
    expect(store.find(canvas, view, box, [], [{ ...a }, over])).toBeNull()
    expect(store.find(canvas, view, box, [], [a, over])).not.toBeNull()
  })

  it('leave out what stays the same and only clear what becomes empty', () => {
    const store = newStore()
    const box = area(0, 0, 128, 32)
    const middle = stroke(42, 10)
    store.save(canvas, view, area(0, 0, 32, 32), [a], [])
    const result = show(store.find(canvas, view, box, [middle, b], [a, b]))
    expect(result.copied).toEqual([[0, 0, 32, 32]])
    expect(result.cleared).toEqual([
      [0, 0, 32, 32],
      [32, 0, 32, 32],
    ])
  })

  it('must cover every part that needs ink', () => {
    const store = newStore()
    store.save(canvas, view, area(0, 0, 32, 32), [a], [])
    expect(store.find(canvas, view, area(0, 0, 128, 32), [], [a, b])).toBeNull()
  })

  it('are not stored twice', () => {
    const store = newStore()
    const box = area(0, 0, 32, 32)
    store.save(canvas, view, box, [a], [])
    store.save(canvas, view, box, [a], [])
    expect(pictures).toHaveLength(1)
  })

  it('stay below one limit for all surfaces, and the oldest go first', () => {
    const [first, second] = [newStore(), newStore()]
    const box = area(0, 0, 1024, 1024)
    const a = { ...stroke(0, 0), width: 3000 }
    first.save(canvas, view, box, [a], [])
    second.save(canvas, view, box, [a], [])
    expect(storedPixels()).toBeLessThanOrEqual(MAX_STORED_PIXELS)
    expect(first.find(canvas, view, box, [], [a])).toBeNull()
    expect(second.find(canvas, view, box, [], [a])).not.toBeNull()
    expect(pictures[0]).toMatchObject({ width: 0, height: 0 })
  })

  it('never exceed the limit, not even while one is replaced', () => {
    const store = newStore()
    const wideStroke = (x: number) => ({ ...stroke(x, 0), width: 3000 })
    const box = area(0, 0, 1024, 1024)
    const [one, two] = [wideStroke(0), wideStroke(1)]
    let most = 0
    class Counted extends FakeOffscreenCanvas {
      constructor(width: number, height: number) {
        super(width, height)
        most = Math.max(
          most,
          pictures.reduce((sum, p) => sum + p.width * p.height, 0),
        )
      }
    }
    vi.stubGlobal('OffscreenCanvas', Counted)
    store.save(canvas, view, box, [one], [two])
    // The picture of `one` is about to be shown, so there is no room to keep `two`.
    const found = store.find(canvas, view, box, [two], [one])
    store.save(canvas, view, box, [two], [one], found)
    show(found)
    for (let n = 0; n < 5; n++) store.save(canvas, view, box, [wideStroke(n)], [])
    expect(most).toBeLessThanOrEqual(MAX_STORED_PIXELS)
  })

  it('are not stored when they are too large or the browser cannot', () => {
    const store = newStore()
    store.save(canvas, view, area(0, 0, 2000, 2000), [{ ...a, width: 9000 }], [])
    expect(storedPixels()).toBe(0)
    vi.stubGlobal('OffscreenCanvas', undefined)
    store.save(canvas, view, area(0, 0, 32, 32), [a], [])
    expect(storedPixels()).toBe(0)
  })
})

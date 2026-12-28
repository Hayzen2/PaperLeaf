import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AreaPainter } from '@/features/ink/drawing/areaPainter'
import { createBasePainter } from '@/features/ink/drawing/basePainter'
import { storedPixels } from '@/features/ink/drawing/regionStore'
import type { InkStroke } from '@/features/ink/types'
import { recordedContext } from '../../support/canvasContext'

/** A short line from (x, y). Strokes at the default place cover each other. */
const stroke = (id: string, x = 0, y = 0, width = 2): InkStroke => ({
  id,
  color: `#${id}`,
  width,
  points: [
    { x, y, pressure: 0.5, timestamp: 0 },
    { x: x + 10, y: y + 10, pressure: 0.5, timestamp: 8 },
  ],
})
const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => stroke(id)) as [
  InkStroke,
  InkStroke,
  InkStroke,
  InkStroke,
]
const view = { width: 100, height: 200, zoom: 1, pan: { x: 0, y: 0 } }

function fakeCanvas() {
  const { ctx, log } = recordedContext()
  const canvas = { width: 0, height: 0, getContext: () => ctx }
  return { canvas: canvas as unknown as HTMLCanvasElement, log }
}

function setup() {
  const painter = createBasePainter()
  const { canvas, log } = fakeCanvas()
  /** What one paint did: whether it cleared the canvas, and the strokes it drew. */
  const result = (record = log) => {
    const drawn = record
      .filter(([call, name]) => call === 'set' && name === 'strokeStyle')
      .map(([, , color]) => (color as string).slice(1))
    const cleared = record.some(([call]) => call === 'clearRect')
    record.length = 0
    return { cleared, drawn: drawn.join('') }
  }
  painter.paint(canvas, view, [a, b, c], false)
  expect(result()).toEqual({ cleared: true, drawn: 'abc' })
  return { painter, canvas, result }
}

beforeEach(() => vi.stubGlobal('window', { devicePixelRatio: 1 }))
afterEach(() => vi.unstubAllGlobals())

describe('finished strokes', () => {
  it('draws only a stroke that was added', () => {
    const { painter, canvas, result } = setup()
    painter.paint(canvas, view, [a, b, c, d], false)
    expect(result()).toEqual({ cleared: false, drawn: 'd' })
  })

  it('draws nothing when nothing changed', () => {
    const { painter, canvas, result } = setup()
    painter.paint(canvas, { ...view, pan: { x: 0, y: 0 } }, [a, b, c], false)
    expect(result()).toEqual({ cleared: false, drawn: '' })
  })

  it.each([
    ['erased', [a, c], 'ac'],
    ['erased at the end', [a, b], 'ab'],
    ['replaced', [a, stroke('b'), c], 'abc'],
    ['added in the middle', [a, d, b, c], 'adbc'],
    ['all erased', [], ''],
  ])('draws what lies on the changed area again when strokes are %s', (_, strokes, drawn) => {
    const { painter, canvas, result } = setup()
    painter.paint(canvas, view, strokes, false)
    expect(result()).toEqual({ cleared: true, drawn })
  })

  it('draws everything again when strokes are reordered', () => {
    const { painter, canvas, result } = setup()
    painter.paint(canvas, view, [b, a, c], false)
    expect(result()).toEqual({ cleared: true, drawn: 'bac' })
  })

  it.each([
    ['an empty list', []],
    ['the same strokes', [a, b, c]],
  ])('does nothing for %s painted twice', (_, strokes) => {
    const { painter, canvas, result } = setup()
    painter.paint(canvas, view, strokes, false)
    result()
    painter.paint(canvas, view, strokes, false)
    expect(result()).toEqual({ cleared: false, drawn: '' })
  })

  it('leaves out hidden strokes until they are shown again', () => {
    const { painter, canvas, result } = setup()
    painter.paint(canvas, view, [a, b, c], false, new Set(['b']))
    expect(result()).toEqual({ cleared: true, drawn: 'ac' })
    // The hidden stroke is now erased, so the canvas is already right.
    painter.paint(canvas, view, [a, c], false)
    expect(result()).toEqual({ cleared: false, drawn: '' })
    painter.paint(canvas, view, [a, b, c], false)
    expect(result()).toEqual({ cleared: true, drawn: 'abc' })
  })

  it.each([
    ['width', { ...view, width: 101 }, false],
    ['height', { ...view, height: 201 }, false],
    ['zoom', { ...view, zoom: 1.1 }, false],
    ['pan offset', { ...view, pan: { x: 0, y: 1 } }, false],
    ['theme', view, true],
  ])('draws everything again after a change of %s', (_, changed, dark) => {
    const { painter, canvas, result } = setup()
    painter.paint(canvas, changed, [a, b, c, d], dark)
    expect(result()).toEqual({ cleared: true, drawn: 'abcd' })
  })

  it('draws everything again after a change of the pixel ratio', () => {
    const { painter, canvas, result } = setup()
    vi.stubGlobal('window', { devicePixelRatio: 2 })
    painter.paint(canvas, view, [a, b, c], false)
    expect(canvas.width).toBe(200)
    expect(result()).toEqual({ cleared: true, drawn: 'abc' })
  })

  it('draws everything on another canvas, and after its content is lost', () => {
    const { painter, canvas, result } = setup()
    const other = fakeCanvas()
    painter.paint(other.canvas, view, [a, b, c], false)
    expect(result(other.log)).toEqual({ cleared: true, drawn: 'abc' })
    painter.paint(canvas, view, [a, b, c], false)
    expect(result()).toEqual({ cleared: true, drawn: 'abc' })
    painter.forget()
    painter.paint(canvas, view, [a, b, c], false)
    expect(result()).toEqual({ cleared: true, drawn: 'abc' })
  })

  it('knows the view it has painted', () => {
    const { painter } = setup()
    expect(painter.painted).toMatchObject(view)
    painter.forget()
    expect(painter.painted).toBeNull()
  })
})

describe('the changed area', () => {
  const wide = { width: 400, height: 400, zoom: 1, pan: { x: 0, y: 0 } }
  const left = stroke('1', 20, 100)
  const over = stroke('2', 26, 104)
  const near = stroke('3', 60, 100)
  const far = stroke('4', 300, 300)

  function start(strokes: InkStroke[], painted = wide) {
    const painter = createBasePainter()
    const { canvas, log } = fakeCanvas()
    painter.paint(canvas, painted, strokes, false)
    log.length = 0
    return (next: InkStroke[], view = painted) => {
      painter.paint(canvas, view, next, false)
      const names = (call: string) => log.filter(([name]) => name === call)
      const drawn = log
        .filter(([call, name]) => call === 'set' && name === 'strokeStyle')
        .map(([, , color]) => (color as string).slice(1))
        .join('')
      return {
        drawn,
        clips: names('clip').length,
        rects: names('rect').map(([, ...args]) => args as number[]),
        saves: names('save').length - names('restore').length,
      }
    }
  }

  it('is cleared, and only strokes on it are drawn again, in their order', () => {
    const paint = start([left, over, near, far])
    expect(paint([over, near, far])).toMatchObject({ drawn: '2', clips: 1, saves: 0 })
  })

  it('ends on whole pixels and covers the widest pressure and the edges of the ink', () => {
    const paint = start([left, far], { ...wide, zoom: 1.37, pan: { x: 0.3, y: 0.7 } })
    const [rect] = paint([far]).rects
    expect(rect!.every(Number.isInteger)).toBe(true)
    const [x, y, width, height] = rect as [number, number, number, number]
    // Full pressure is 1.5 times the width of 2.
    expect(x).toBeLessThanOrEqual((20 - 1.5) * 1.37 + 0.3 - 1)
    expect(y).toBeLessThanOrEqual((100 - 1.5) * 1.37 + 0.7 - 1)
    expect(x + width).toBeGreaterThanOrEqual((30 + 1.5) * 1.37 + 0.3 + 1)
    expect(y + height).toBeGreaterThanOrEqual((110 + 1.5) * 1.37 + 0.7 + 1)
    expect(width).toBeLessThan(30)
  })

  it('is two areas when a stroke moves far, without what lies between', () => {
    const paint = start([left, near, far])
    const result = paint([stroke('1', 300, 296), near, far])
    expect(result).toMatchObject({ drawn: '14', clips: 2, saves: 0 })
  })

  it('is one area when a stroke moves a little', () => {
    const paint = start([left, near, far])
    expect(paint([stroke('1', 24, 100), near, far])).toMatchObject({ drawn: '1', clips: 1 })
  })

  it('needs no drawing outside the canvas', () => {
    const outside = stroke('5', 900, 900)
    const paint = start([left, outside])
    expect(paint([left])).toMatchObject({ drawn: '', clips: 0 })
  })

  it('is the whole canvas after a change of the view', () => {
    const paint = start([left, near, far])
    expect(paint([near, far], { ...wide, zoom: 1.1 })).toMatchObject({ drawn: '34', clips: 0 })
  })
})

describe('pictures of ink with many points', () => {
  const wide = { width: 400, height: 400, zoom: 1, pan: { x: 0, y: 0 } }
  /** Enough points that copying is worth it. */
  const long = (id: string, x: number, y = 100, more: Partial<InkStroke> = {}): InkStroke => ({
    ...stroke(id, x, y),
    points: Array.from({ length: 500 }, (_, n) => ({
      x: x + n / 50,
      y: y + n / 50,
      pressure: 0.5,
      timestamp: n,
    })),
    ...more,
  })
  const [moving, other] = [long('1', 20), long('2', 24)]

  beforeEach(() =>
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        constructor(
          public width: number,
          public height: number,
        ) {}
        getContext = () => recordedContext().ctx
      },
    ),
  )

  function start(strokes: InkStroke[]) {
    const painter = createBasePainter()
    const { canvas, log } = fakeCanvas()
    const result = () => {
      const drawn = log
        .filter(([call, name]) => call === 'set' && name === 'strokeStyle')
        .map(([, , color]) => (color as string).slice(1))
      const pictures = log.filter(([call]) => call === 'drawImage').length
      log.length = 0
      return { drawn: drawn.join(''), copied: pictures > 0 }
    }
    painter.paint(canvas, wide, strokes, false)
    result()
    return { painter, canvas, result }
  }

  it('are copied back when the same strokes must show again', () => {
    const { painter, canvas, result } = start([moving, other])
    painter.paint(canvas, wide, [other], false)
    expect(result()).toEqual({ drawn: '2', copied: false })
    painter.paint(canvas, wide, [moving, other], false)
    expect(result()).toEqual({ drawn: '', copied: true })
    painter.paint(canvas, wide, [other], false)
    expect(result()).toEqual({ drawn: '', copied: true })
  })

  it('are not used when other ink there has changed', () => {
    const { painter, canvas, result } = start([moving, other])
    painter.paint(canvas, wide, [other], false)
    const third = long('3', 22)
    painter.paint(canvas, wide, [other, third], false)
    result()
    painter.paint(canvas, wide, [moving, other, third], false)
    expect(result()).toEqual({ drawn: '123', copied: false })
  })

  it.each([
    ['zoom', { ...wide, zoom: 1.1 }, false],
    ['theme', wide, true],
  ])('are dropped after a change of %s', (_, view, dark) => {
    const { painter, canvas, result } = start([moving, other])
    painter.paint(canvas, wide, [other], false)
    painter.paint(canvas, view, [other], dark)
    painter.paint(canvas, wide, [other], false)
    result()
    painter.paint(canvas, wide, [moving, other], false)
    expect(result()).toEqual({ drawn: '12', copied: false })
  })

  it('are not needed: without them everything is drawn', () => {
    vi.stubGlobal('OffscreenCanvas', undefined)
    const { painter, canvas, result } = start([moving, other])
    painter.paint(canvas, wide, [other], false)
    result()
    painter.paint(canvas, wide, [moving, other], false)
    expect(result()).toEqual({ drawn: '12', copied: false })
  })

  it('are not needed for a stroke that comes down on top of the others', () => {
    const { painter, canvas, result } = start([other, moving])
    painter.paint(canvas, wide, [other, moving], false, new Set(['1']))
    result()
    painter.paint(canvas, wide, [other, long('1', 28)], false)
    expect(result()).toEqual({ drawn: '1', copied: false })
  })

  it('are not needed for a stroke that comes down where later ones do not reach', () => {
    const far = long('2', 200)
    const { painter, canvas, result } = start([moving, far])
    painter.paint(canvas, wide, [moving, far], false, new Set(['1']))
    result()
    painter.paint(canvas, wide, [long('1', 60), far], false)
    expect(result()).toEqual({ drawn: '1', copied: false })
  })

  it('draw a stroke below later ones that it touches', () => {
    const { painter, canvas, result } = start([moving, other])
    painter.paint(canvas, wide, [moving, other], false, new Set(['1']))
    result()
    painter.paint(canvas, wide, [long('1', 28), other], false)
    expect(result()).toEqual({ drawn: '12', copied: false })
  })
})

describe('with an area painter', () => {
  const wide = { width: 400, height: 400, zoom: 1, pan: { x: 0, y: 0 } }
  const [left, right] = [stroke('1', 20, 100), stroke('2', 300, 300)]

  /** `works` tells whether the area painter can draw at the moment. */
  function start(works = () => true) {
    const { canvas, log } = fakeCanvas()
    const areas: { x: number; width: number; drawn: string }[] = []
    const fast: AreaPainter = {
      paint(_ctx, _canvas, _view, { x, width }, strokes) {
        areas.push({ x, width, drawn: strokes.map(({ id }) => id).join('') })
        return works()
      },
    }
    let current: AreaPainter | null = fast
    const painter = createBasePainter(() => current)
    const paint = (strokes: InkStroke[], view = wide) => {
      painter.paint(canvas, view, strokes, false)
      const byCanvas = log
        .filter(([call, name]) => call === 'set' && name === 'strokeStyle')
        .map(([, , color]) => (color as string).slice(1))
        .join('')
      log.length = 0
      return { byCanvas, areas: areas.splice(0) }
    }
    return { paint, use: (next: AreaPainter | null) => (current = next), fast }
  }

  it('draws nothing itself: first everything, then only changed areas', () => {
    const { paint } = start()
    expect(paint([left, right])).toEqual({
      byCanvas: '',
      areas: [{ x: 0, width: 400, drawn: '12' }],
    })
    const { byCanvas, areas } = paint([left, right, stroke('3', 60, 100)])
    expect(byCanvas).toBe('')
    expect(areas).toHaveLength(1)
    expect(areas[0]!.width).toBeLessThan(30)
    expect(paint([left, right, ...[]]).areas).toHaveLength(1)
  })

  it('draws the whole page with Canvas 2D when an area cannot be painted', () => {
    let works = true
    const { paint } = start(() => works)
    paint([left, right])
    works = false
    expect(paint([right]).byCanvas).toBe('2')
    expect(paint([left, right]).byCanvas).toBe('12')
  })

  it('never leaves parts from two renderers on one page', () => {
    const { paint, use, fast } = start()
    paint([left, right])
    use(null)
    // The same strokes, but every one of them is drawn again.
    expect(paint([left, right])).toEqual({ byCanvas: '12', areas: [] })
    use(fast)
    expect(paint([left, right])).toEqual({
      byCanvas: '',
      areas: [{ x: 0, width: 400, drawn: '12' }],
    })
  })

  it('keeps no pictures for Undo, which would only take memory', () => {
    const picture = vi.fn()
    vi.stubGlobal('OffscreenCanvas', picture)
    const long: InkStroke = {
      ...left,
      points: Array.from({ length: 900 }, (_, n) => ({
        x: 20 + n / 50,
        y: 100,
        pressure: 0.5,
        timestamp: n,
      })),
    }
    const { paint } = start()
    const before = storedPixels()
    paint([long, right])
    paint([right])
    paint([long, right])
    expect(picture).not.toHaveBeenCalled()
    expect(storedPixels()).toBe(before)
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBasePainter } from '@/features/ink/drawing/basePainter'
import type { InkStroke } from '@/features/ink/types'
import { recordedContext } from '../../support/canvasContext'

const stroke = (id: string): InkStroke => ({
  id,
  color: `#${id}`,
  width: 2,
  points: [
    { x: 0, y: 0, pressure: 0.5, timestamp: 0 },
    { x: 10, y: 10, pressure: 0.5, timestamp: 8 },
  ],
})
const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(stroke) as [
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
    ['reordered', [b, a, c], 'bac'],
    ['replaced', [a, stroke('b'), c], 'abc'],
    ['added in the middle', [a, d, b, c], 'adbc'],
    ['all erased', [], ''],
  ])('draws everything again when strokes are %s', (_, strokes, drawn) => {
    const { painter, canvas, result } = setup()
    painter.paint(canvas, view, strokes, false)
    expect(result()).toEqual({ cleared: true, drawn })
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

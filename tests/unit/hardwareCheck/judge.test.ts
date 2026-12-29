import { describe, expect, it } from 'vitest'
import {
  judgeErasing,
  judgeGesture,
  judgeMoving,
  judgePressure,
  judgeStrayInput,
  judgeWriting,
  type Contact,
  type DeviceKind,
  type StepRecord,
} from '../../../scripts/hardware-check/judge'
import type { EncodedStroke } from '@/features/ink/types'

const contact = (x: number, change: Partial<Contact> = {}): Contact => ({
  pointerType: 'pen',
  button: 0,
  buttons: 1,
  page: 'p1',
  left: 100,
  top: 50,
  zoom: 2,
  start: [100 + x * 2, 70],
  lastMove: [140 + x * 2, 70],
  end: [140 + x * 2, 70],
  pressures: [0.3, 0.3],
  travel: 40,
  cancelled: false,
  durationMs: 100,
  positions: 10,
  ...change,
})

/** The stroke that the app stores for `contact(x)`. */
const stroke = (x: number, pressure = 30): EncodedStroke => ({
  i: `s${x}`,
  c: 'ink',
  w: 2,
  p: [x, 10, pressure, 0, x + 20, 10, pressure, 100],
})

const step = (change: Partial<StepRecord>): StepRecord => ({
  device: 'pen',
  contacts: [],
  before: { p1: [] },
  after: { p1: [] },
  hoverMoves: 0,
  mostFingers: 1,
  scrolled: 0,
  zoomChange: 0,
  turned: false,
  ...change,
})

describe('writing', () => {
  it('passes when every press left one stroke under the pointer', () => {
    const verdict = judgeWriting(
      step({ contacts: [contact(0), contact(30)], after: { p1: [stroke(0), stroke(30)] } }),
      2,
    )
    expect(verdict).toMatchObject({ status: 'pass', reasons: [] })
    expect(verdict.measured.largestOffsetPx).toBe(0)
  })

  it.each([
    ['a stroke is missing', [stroke(0)]],
    ['a stroke is beside the pointer', [stroke(0), stroke(32)]],
    ['a pressure was never reported', [stroke(0), stroke(30, 60)]],
  ])('fails when %s', (_, strokes) => {
    const contacts = [contact(0), contact(30)]
    expect(judgeWriting(step({ contacts, after: { p1: strokes } }), 2).status).toBe('fail')
  })

  it('compares the outline of a shape, because it ends where it starts', () => {
    const corners = [0, 10, 0, 20, 20, 20, 20, 10, 0, 10]
    const p = corners.flatMap((value, i) => (i % 2 ? [value, 30, 0] : [value]))
    const rectangle = (by: number): EncodedStroke => ({
      ...stroke(0),
      t: 'shape',
      s: 'rect',
      p: p.map((value, i) => (i % 4 === 0 ? value + by : value)),
    })
    const contacts = [contact(0, { lastMove: [140, 90], end: [140, 90] })]
    const judge = (by: number) =>
      judgeWriting(step({ contacts, after: { p1: [rectangle(by)] } }), 1).status
    expect(judge(0)).toBe('pass')
    expect(judge(3)).toBe('fail')
  })

  it('fails when an older stroke changed', () => {
    const record = step({
      contacts: [contact(30)],
      before: { p1: [stroke(0)] },
      after: { p1: [stroke(1), stroke(30)] },
    })
    expect(judgeWriting(record, 1).status).toBe('fail')
  })

  it('does not accept another kind of device', () => {
    for (const device of ['mouse', 'touch'] as DeviceKind[]) {
      const record = step({ device, contacts: [contact(0)], after: { p1: [stroke(0, 50)] } })
      expect(judgeWriting(record, 1).status).toBe('fail')
    }
  })
})

describe('pressure', () => {
  const lines = (levels: number[][]) =>
    step({
      contacts: levels.map((pressures, n) => contact(n * 30, { pressures })),
      after: { p1: levels.map((pressures, n) => stroke(n * 30, pressures[0]! * 100)) },
    })

  it('needs clearly heavier lines in the second half', () => {
    const light = [
      [0.1, 0.11],
      [0.12, 0.13],
      [0.14, 0.15],
    ]
    const firm = [
      [0.6, 0.61],
      [0.7, 0.71],
      [0.8, 0.81],
    ]
    expect(judgePressure(lines([...light, ...firm])).status).toBe('pass')
    expect(judgePressure(lines([...firm, ...light])).status).toBe('fail')
  })

  it('fails when the pen always reports the same value', () => {
    expect(judgePressure(lines(Array.from({ length: 6 }, () => [0.5, 0.5]))).status).toBe('fail')
  })
})

it('finds a mark that another button left', () => {
  const side = contact(30, { button: 2, buttons: 2 })
  const record = { contacts: [contact(0), side], hoverMoves: 20 }
  expect(judgeStrayInput(step({ ...record, after: { p1: [stroke(0)] } })).status).toBe('pass')
  const marked = step({ ...record, after: { p1: [stroke(0), stroke(30)] } })
  expect(judgeStrayInput(marked).status).toBe('fail')
})

it('accepts erasing only when the other strokes stay the same', () => {
  const before = { p1: [stroke(0), stroke(30), stroke(60)] }
  const erase = (p1: EncodedStroke[]) =>
    judgeErasing(step({ contacts: [contact(0)], before, after: { p1 } })).status
  expect(erase([stroke(30), stroke(60)])).toBe('pass')
  expect(erase(before.p1)).toBe('fail')
  expect(erase([stroke(30), { ...stroke(60), w: 9 }, stroke(90)])).toBe('fail')
})

it('accepts moving only when the strokes move together and none is lost', () => {
  const before = { p1: [stroke(0), stroke(30), stroke(60)] }
  const shifted = (from: EncodedStroke, by: number) => ({
    ...from,
    p: from.p.map((value, i) => (i % 4 === 0 ? value + by : value)),
  })
  const move = (p1: EncodedStroke[]) =>
    judgeMoving(step({ contacts: [contact(0)], before, after: { p1 } })).status
  expect(move([shifted(stroke(0), 5), shifted(stroke(30), 5), stroke(60)])).toBe('pass')
  expect(move([shifted(stroke(0), 5), shifted(stroke(30), 9), stroke(60)])).toBe('fail')
  expect(move([shifted(stroke(0), 5), stroke(30)])).toBe('fail')
  expect(move(before.p1)).toBe('fail')
})

it('accepts a gesture only when it moved the page and left no ink', () => {
  const record = step({
    device: 'touch',
    contacts: [contact(0, { pointerType: 'touch' })],
    scrolled: 200,
    zoomChange: 40,
    mostFingers: 2,
  })
  expect(judgeGesture(record, 'pinch').status).toBe('pass')
  expect(judgeGesture({ ...record, mostFingers: 1 }, 'pinch').status).toBe('fail')
  expect(judgeGesture({ ...record, after: { p1: [stroke(0)] } }, 'pinch').status).toBe('fail')
})

import type { EncodedStroke } from '../../src/features/ink/types'

export type DeviceKind = 'mouse' | 'pen' | 'touch'

/** One press on a page, from touching it to lifting. Positions are window pixels. */
export interface Contact {
  pointerType: string
  button: number
  buttons: number
  /** The page it started on, with its place and size on the screen at that moment. */
  page: string
  left: number
  top: number
  zoom: number
  start: [number, number]
  /** The last reported movement, and where the pointer lifted. Browsers may report only one of them. */
  lastMove: [number, number]
  end: [number, number]
  pressures: number[]
  /** How far it went from its start at most. */
  travel: number
  cancelled: boolean
  durationMs: number
  positions: number
}

export type StoredPages = Record<string, EncodedStroke[]>

export interface StepRecord {
  device: DeviceKind
  contacts: Contact[]
  before: StoredPages
  after: StoredPages
  /** Movements over a page with nothing pressed. */
  hoverMoves: number
  mostFingers: number
  scrolled: number
  zoomChange: number
  turned: boolean
}

export interface Verdict {
  status: 'pass' | 'fail'
  reasons: string[]
  measured: Record<string, number>
}

/** Stored positions are rounded and curves are simplified, but the ends of a stroke are kept. */
const MAX_OFFSET = 1.5
const ERASER_BUTTON = 32
const SIDE_BUTTON = 2
const MEDIUM = 50

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const distance = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)
const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0

export const draws = ({ button, buttons, pointerType }: Contact) =>
  pointerType === 'touch' || (button === 0 && !(buttons & (SIDE_BUTTON | ERASER_BUTTON)))

export const allStrokes = (pages: StoredPages) => Object.values(pages).flat()

/** New strokes by page, or null if an older stroke changed or went missing. */
function addedStrokes({ before, after }: StepRecord): StoredPages | null {
  const added: StoredPages = {}
  for (const [page, strokes] of Object.entries(after)) {
    const old = before[page] ?? []
    if (!same(strokes.slice(0, old.length), old)) return null
    added[page] = strokes.slice(old.length)
  }
  return added
}

/** The distance between the ends of a stroke and its contact, in window pixels. */
export function offsetOf(contact: Contact, { p, s: shape }: EncodedStroke) {
  const onScreen = (x: number, y: number) => [
    contact.left + x * contact.zoom,
    contact.top + y * contact.zoom,
  ]
  if (shape === 'rect' || shape === 'ellipse') {
    // These end where they start, so their outline is compared with the way of the pointer.
    const outlineOf = (points: number[][]) =>
      [0, 1].flatMap((axis) => {
        const values = points.map((point) => point[axis]!)
        return [Math.min(...values), Math.max(...values)]
      })
    const points = p.flatMap((x, i) => (i % 4 ? [] : [onScreen(x, p[i + 1]!)]))
    const drawn = outlineOf(points)
    const wanted = outlineOf([contact.start, contact.lastMove])
    return Math.max(...drawn.map((value, i) => Math.abs(value - wanted[i]!)))
  }
  const from = onScreen(p[0]!, p[1]!)
  const to = onScreen(p.at(-4)!, p.at(-3)!)
  return Math.max(
    distance(from, contact.start),
    Math.min(distance(to, contact.lastMove), distance(to, contact.end)),
  )
}

/** Checks that every press left exactly one stroke, under the pointer and with the right pressure. */
export function judgeWriting(step: StepRecord, minimum: number): Verdict {
  const reasons: string[] = []
  const wrong = step.contacts.find((contact) => contact.pointerType !== step.device)
  if (wrong) {
    const hint = step.device === 'pen' ? ' Turn on Windows Ink in the tablet settings.' : ''
    reasons.push(`The browser reported a ${wrong.pointerType}, not a ${step.device}.${hint}`)
  }
  const drawn = step.contacts.filter(draws)
  if (drawn.length < minimum)
    reasons.push(`At least ${minimum} strokes are needed, but there were ${drawn.length}.`)
  const added = addedStrokes(step)
  if (!added) return { status: 'fail', reasons: ['Older strokes changed.'], measured: {} }

  let offset = 0
  let pressureError = 0
  for (const [page, strokes] of Object.entries(added)) {
    const contacts = drawn.filter((contact) => contact.page === page)
    if (contacts.length !== strokes.length) {
      reasons.push(`${page}: ${contacts.length} presses, but ${strokes.length} strokes were saved.`)
      continue
    }
    strokes.forEach((stroke, n) => {
      const contact = contacts[n]!
      offset = Math.max(offset, offsetOf(contact, stroke))
      const stored = stroke.p.filter((_, i) => i % 4 === 2)
      if (step.device !== 'pen' && stored.some((value) => value !== MEDIUM))
        reasons.push(`A ${step.device} stroke does not have even width.`)
      const reported = contact.pressures.map((value) => value * 100)
      if (step.device === 'pen' && reported.some((value) => value > 0))
        for (const value of stored)
          pressureError = Math.max(
            pressureError,
            Math.min(...reported.map((r) => Math.abs(Math.max(1, Math.min(100, r)) - value))),
          )
    })
  }
  if (offset > MAX_OFFSET) reasons.push(`Ink is ${offset.toFixed(1)} px beside the pointer.`)
  if (pressureError > 1) reasons.push('A saved pressure was never reported by the pen.')
  const seconds = drawn.reduce((sum, contact) => sum + contact.durationMs, 0) / 1000
  const positions = drawn.reduce((sum, contact) => sum + contact.positions, 0)
  return {
    status: reasons.length ? 'fail' : 'pass',
    reasons,
    measured: {
      strokes: drawn.length,
      dots: drawn.filter((contact) => contact.travel < 3).length,
      largestOffsetPx: offset,
      positionsPerSecond: seconds ? positions / seconds : 0,
    },
  }
}

/** The first half of the strokes is pressed lightly and the second half firmly. */
export function judgePressure(step: StepRecord): Verdict {
  const verdict = judgeWriting(step, 6)
  const added = allStrokes(addedStrokes(step) ?? {})
  const levels = added.map(({ p }) => median(p.filter((_, i) => i % 4 === 2)))
  const half = levels.length >> 1
  const light = median(levels.slice(0, half))
  const firm = median(levels.slice(half))
  const reported = step.contacts.flatMap((contact) => contact.pressures)
  if (new Set(reported.filter((value) => value > 0)).size < 5)
    verdict.reasons.push('The browser received no changing pressure from this pen.')
  else if (firm < light * 1.5)
    verdict.reasons.push('The firm lines are not clearly heavier than the light ones.')
  verdict.status = verdict.reasons.length ? 'fail' : 'pass'
  Object.assign(verdict.measured, {
    lightPercent: light,
    firmPercent: firm,
    lowestReported: reported.length ? Math.min(...reported) : 0,
    highestReported: reported.length ? Math.max(...reported) : 0,
    differentValues: new Set(reported).size,
  })
  return verdict
}

/** Hovering and other buttons must leave no mark. A stroke that leaves the page must survive. */
export function judgeStrayInput(step: StepRecord): Verdict {
  const verdict = judgeWriting(step, 1)
  if (step.hoverMoves < 10)
    verdict.reasons.push('Move over the page without pressing, for about two seconds.')
  const others = step.contacts.filter((contact) => !draws(contact)).length
  if (!others && step.device === 'mouse')
    verdict.reasons.push('Drag once with the right mouse button.')
  verdict.status = verdict.reasons.length ? 'fail' : 'pass'
  verdict.measured.hoverMoves = step.hoverMoves
  // Zero with a pen means that it has no side button, or that its driver keeps it.
  verdict.measured.otherButtonPresses = others
  return verdict
}

export function judgeTools(step: StepRecord): Verdict {
  const verdict = judgeWriting(step, 4)
  const used = new Set(allStrokes(addedStrokes(step) ?? {}).map((stroke) => stroke.t ?? 'pen'))
  for (const tool of ['pen', 'pencil', 'highlighter', 'shape'] as const)
    if (!used.has(tool)) verdict.reasons.push(`Nothing was drawn with the ${tool} tool.`)
  verdict.status = verdict.reasons.length ? 'fail' : 'pass'
  return verdict
}

const usedDevice = (step: StepRecord) =>
  step.contacts.length > 0 && step.contacts.every((c) => c.pointerType === step.device)

export function judgeErasing(step: StepRecord): Verdict {
  const reasons: string[] = []
  if (!usedDevice(step)) reasons.push(`Use only the ${step.device}.`)
  const kept = new Set(allStrokes(step.after).map((stroke) => JSON.stringify(stroke)))
  const old = allStrokes(step.before)
  const removed = old.filter((stroke) => !kept.has(JSON.stringify(stroke))).length
  if (!removed) reasons.push('No stroke was erased.')
  if (kept.size !== old.length - removed) reasons.push('Erasing changed other strokes.')
  return { status: reasons.length ? 'fail' : 'pass', reasons, measured: { removed } }
}

export function judgeMoving(step: StepRecord): Verdict {
  const reasons: string[] = []
  if (!usedDevice(step)) reasons.push(`Use only the ${step.device}.`)
  const after = new Map(allStrokes(step.after).map((stroke) => [stroke.i, stroke]))
  const old = allStrokes(step.before)
  if (after.size !== old.length || old.some((stroke) => !after.has(stroke.i)))
    reasons.push('A stroke was added or lost.')
  const moved = old.filter((stroke) => after.has(stroke.i) && !same(after.get(stroke.i), stroke))
  if (!moved.length) reasons.push('Nothing was moved.')
  const shifts = moved.map((stroke) => {
    const next = after.get(stroke.i)!
    return [next.p[0]! - stroke.p[0]!, next.p[1]! - stroke.p[1]!]
  })
  if (shifts.some((shift) => distance(shift, shifts[0]!) > 0.3))
    reasons.push('The strokes did not move together.')
  return { status: reasons.length ? 'fail' : 'pass', reasons, measured: { moved: moved.length } }
}

/** Gestures with fingers must move the page and leave the ink alone. */
export function judgeGesture(step: StepRecord, needs: 'scroll' | 'pinch'): Verdict {
  const reasons: string[] = []
  if (!usedDevice(step)) reasons.push('Use only your fingers.')
  if (!same(step.before, step.after)) reasons.push('The gesture changed the ink.')
  if (step.scrolled < 50) reasons.push('The page did not scroll.')
  if (needs === 'pinch' && step.mostFingers < 2) reasons.push('Use two fingers at the same time.')
  if (needs === 'pinch' && step.zoomChange < 10) reasons.push('The page did not zoom.')
  return {
    status: reasons.length ? 'fail' : 'pass',
    reasons,
    measured: {
      scrolledPx: step.scrolled,
      zoomChangePercent: step.zoomChange,
      mostFingers: step.mostFingers,
    },
  }
}

export function judgeTurning(step: StepRecord): Verdict {
  const verdict = judgeWriting(step, 3)
  if (!step.turned) verdict.reasons.push('Turn the device first. Unlock rotation if needed.')
  verdict.status = verdict.reasons.length ? 'fail' : 'pass'
  return verdict
}

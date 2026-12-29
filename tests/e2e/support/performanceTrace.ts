import type { Page } from '@playwright/test'

/** One event of a Chromium trace. Times are in microseconds. */
interface TraceEvent {
  name: string
  ph: string
  pid: number
  tid: number
  ts: number
  dur?: number
  args: { id?: string; data?: { type?: string; frameId?: number }; frameId?: number }
}

export interface Summary {
  median: number
  p95: number
  max: number
  samples: number
}

export interface Intervals extends Summary {
  /** Share of the time with a pen or finger down that was spent in pauses over 50 ms. */
  frozenPercent: number
}

export interface LongTask {
  ms: number
  kind: 'saving' | 'input' | 'frame' | 'timer' | 'other'
  /** The longest pieces of work inside the task. */
  mostly: string
}

const CATEGORIES = [
  'blink.user_timing',
  'devtools.timeline',
  'devtools.timeline.frame',
  'disabled-by-default-devtools.timeline',
  'disabled-by-default-devtools.timeline.frame',
]
const START = 'measure-start'
const END = 'measure-end'
/** Marks the task that writes to browser storage, so that saving can be reported separately. */
const STORAGE_WRITE = 'storage-write'

export function summarize(values: number[]): Summary {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (share: number) =>
    round(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1)] ?? NaN)
  return { median: at(0.5), p95: at(0.95), max: at(1), samples: sorted.length }
}

const round = (value: number) => Math.round(value * 100) / 100
const end = (event: TraceEvent) => event.ts + (event.dur ?? 0)

/** Must run before the page loads. */
export async function markStorageWrites(page: Page) {
  await page.addInitScript((mark) => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      performance.mark(mark)
      return put.apply(this, args)
    }
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (...args) {
      performance.mark(mark)
      return setItem.apply(this, args)
    }
  }, STORAGE_WRITE)
}

/** Records a Chromium performance trace while `act` runs. */
export async function record(page: Page, act: () => Promise<unknown>) {
  const browser = page.context().browser()!
  await browser.startTracing(page, { categories: CATEGORIES })
  await page.evaluate((mark) => performance.mark(mark), START)
  await act()
  await page.evaluate((mark) => performance.mark(mark), END)
  const trace = await browser.stopTracing()
  return readTrace((JSON.parse(trace.toString()) as { traceEvents: TraceEvent[] }).traceEvents)
}

function readTrace(all: TraceEvent[]) {
  const from = all.find((event) => event.name === START)
  const to = all.find((event) => event.name === END)
  if (!from || !to) throw new Error('The trace has no start or end mark.')
  const page = all
    .filter((event) => event.pid === from.pid && event.ts >= from.ts && event.ts <= to.ts)
    .sort((a, b) => a.ts - b.ts)
  const main = page.filter((event) => event.tid === from.tid)
  const named = (name: string, list = page) => list.filter((event) => event.name === name)
  const pointer = (type: RegExp) =>
    named('EventDispatch', main).filter((event) => type.test(event.args.data?.type ?? ''))

  const script = outermost(
    main.filter(
      (event) =>
        event.name === 'FireAnimationFrame' ||
        (event.name === 'EventDispatch' && /pointer/.test(event.args.data?.type ?? '')),
    ),
  )
  const drawn = named('DrawFrame').map((event) => event.ts)
  const callbacks = named('FireAnimationFrame', main).map((event) => event.ts)
  const presentations = named('AnimationFrame::Presentation', main)
  const presented = [...new Set(presentations.map((event) => event.ts))]
  const begins = named('BeginMainThreadFrame', main)
  const commits = named('Commit', main).filter((event) => event.ph === 'X')
  const activations = named('ActivateLayerTree')
  const animationFrames = named('AnimationFrame', main).filter((event) => event.ph === 'b')
  const ups = pointer(/^pointerup$/)
  /** Events of a page script by type, or performance marks by name. */
  const eventsOf = (type: string) =>
    main.filter(
      (event) =>
        event.name === type || (event.name === 'EventDispatch' && event.args.data?.type === type),
    )

  /** Times from the first to the last event of each stroke or finger gesture. */
  const gestures: { start: number; stop: number }[] = []
  for (const { ts } of pointer(/^pointerdown$/)) {
    const up = ups.find((event) => event.ts > ts)
    if (up && ts > (gestures.at(-1)?.stop ?? 0)) gestures.push({ start: ts, stop: up.ts })
  }
  /**
   * Pauses between strokes are not slow frames, so only times inside a gesture count. The ends
   * of the gesture count too, because a frozen screen can show no frame at all during a stroke.
   */
  const between = (times: number[]): Intervals => {
    const intervals = gestures.flatMap(({ start, stop }) => {
      const marks = [start, ...times.filter((ts) => ts > start && ts < stop), stop]
      return marks.slice(1).map((ts, i) => (ts - marks[i]!) / 1000)
    })
    const sum = (list: number[]) => list.reduce((total, ms) => total + ms, 0)
    const frozen = sum(intervals.filter((ms) => ms > 50)) / sum(intervals)
    return { ...summarize(intervals), frozenPercent: Math.round(frozen * 100) }
  }

  return {
    /** Pointer handlers and animation frame callbacks, added up per rendered page frame. */
    scriptPerFrame() {
      const totals: number[] = []
      let next = 0
      for (const commit of commits) {
        let total = 0
        while (next < script.length && script[next]!.ts < commit.ts)
          total += (script[next++]!.dur ?? 0) / 1000
        // Frames without any handwriting work would hide the slow ones.
        if (total) totals.push(total)
      }
      return summarize(totals)
    },
    /**
     * Time between frames. `drawn` is when the browser produced a frame, `presented` when the
     * system reported it as shown. Animation frame callbacks are a check.
     */
    frameIntervals: () => ({
      drawn: between(drawn),
      presented: between(presented),
      callbacks: between(callbacks),
    }),
    /**
     * From each event, by default a pointer up, to the frame with its result, as drawn and as
     * presented. This is the first frame committed after the event. It can have begun before the
     * event, and the next one may show nothing new, so that its presentation is reported much
     * later. An event without a matching frame has no time, so the number of those is part of
     * the result.
     */
    eventToFrame(type = 'pointerup') {
      const events = eventsOf(type)
      const toDrawn: number[] = []
      const toPresented: number[] = []
      for (const source of events) {
        const commit = commits.find((event) => event.ts >= end(source))
        const begin = commit && begins.findLast((event) => event.ts <= commit.ts)
        const frame = begin?.args.data?.frameId
        if (!begin || frame === undefined) continue
        const active = activations.find(
          (event) => event.ts > begin.ts && (event.args.frameId ?? -1) >= frame,
        )
        const shown = active && drawn.find((ts) => ts >= active.ts)
        if (shown) toDrawn.push((shown - source.ts) / 1000)
        const id = animationFrames.findLast((event) => event.ts <= begin.ts)?.args.id
        const presentation = presentations.find((event) => event.args.id === id)
        if (id && presentation) toPresented.push((presentation.ts - source.ts) / 1000)
      }
      return {
        drawn: { ...summarize(toDrawn), unmatched: events.length - toDrawn.length },
        presented: { ...summarize(toPresented), unmatched: events.length - toPresented.length },
        /** Every presented time in ms, to add up several recordings. */
        times: toPresented.map(round),
      }
    },
    /** Seconds from the start at which the app wrote to browser storage. */
    storageWrites: () => [
      ...new Set(named(STORAGE_WRITE, main).map(({ ts }) => Math.round((ts - from.ts) / 1e6))),
    ],
    longTasks(limit = 50): LongTask[] {
      return outermost(named('RunTask', main))
        .filter((task) => (task.dur ?? 0) > limit * 1000)
        .map((task) => {
          const inside = main.filter(
            (event) => event !== task && event.ts >= task.ts && end(event) <= end(task),
          )
          const has = (name: string) => inside.some((event) => event.name === name)
          return {
            ms: round((task.dur ?? 0) / 1000),
            kind: has(STORAGE_WRITE)
              ? 'saving'
              : inside.some((event) => /pointer/.test(event.args.data?.type ?? ''))
                ? 'input'
                : has('FireAnimationFrame')
                  ? 'frame'
                  : has('TimerFire')
                    ? 'timer'
                    : 'other',
            mostly: inside
              .filter((event) => event.dur && event.name !== 'RunTask')
              .sort((a, b) => b.dur! - a.dur!)
              .slice(0, 3)
              .map((event) => `${event.name} ${Math.round(event.dur! / 1000)}`)
              .join(', '),
          }
        })
    },
  }
}

/** Drops events that run inside another one, so that no time is counted twice. */
function outermost(events: TraceEvent[]): TraceEvent[] {
  let covered = 0
  return events.filter((event) => {
    if (event.ts < covered) return false
    covered = end(event)
    return true
  })
}

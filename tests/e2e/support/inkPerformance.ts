import { cpus, freemem } from 'node:os'
import { expect, test, type Page } from '@playwright/test'
import type { EncodedStroke } from '../../../src/features/ink/types'
import { saved } from './documentTabs'
import { openInk } from './ink'

export const FULL_PAGE = 500
export const MOVE_EVERY_MS = 8

/** 500 strokes of 40 points unless told otherwise, the same every time. The top 200 px stay free. */
export function fullPage(count = FULL_PAGE): EncodedStroke[] {
  // More strokes fill the same part of the page, so they lie closer together.
  const rowHeight = (42 * FULL_PAGE) / count
  return Array.from({ length: count }, (_, n) => ({
    i: `full${n}`,
    c: 'ink',
    w: 2.4,
    pr: 1,
    p: Array.from({ length: 40 }, (_, k) => [
      Math.round((40 + (n % 25) * 28 + k * 0.6) * 10) / 10,
      Math.round((220 + Math.floor(n / 25) * rowHeight + 12 * Math.sin(k / 3 + n)) * 10) / 10,
      40 + ((k * 7 + n) % 40),
      k * 8,
    ]).flat(),
    t0: 1000 + n,
  }))
}

/** Opens a note and lets loading and the first save settle. */
export async function openFilled(page: Page, pages: number, strokes: EncodedStroke[]) {
  const surface = await openInk(page, { pages, strokes })
  // Playwright uses any program that already answers on its port.
  await expect(page).toHaveTitle(/Paperleaf/)
  await page.waitForTimeout(1500)
  return surface
}

/** Reports a result with the conditions it was measured in. */
export async function report(page: Page, name: string, result: object) {
  const busy = () =>
    cpus().reduce(
      ([idle, all], { times }) => [
        idle! + times.idle,
        all! + Object.values(times).reduce((a, b) => a + b, 0),
      ],
      [0, 0],
    )
  const before = busy()
  await page.waitForTimeout(500)
  const after = busy()
  const conditions = {
    browser: page.context().browser()!.version(),
    cpuPercent: Math.round(100 - (100 * (after[0]! - before[0]!)) / (after[1]! - before[1]!)),
    freeMb: Math.round(freemem() / 1024 ** 2),
  }
  const description = JSON.stringify({ name, ...result, conditions })
  console.log(`Ink measurement: ${description}`)
  test.info().annotations.push({ type: 'measurement', description })
}

/**
 * Calls `act` every 8 ms without waiting for the browser, as a real device would. Otherwise a
 * slow build would get slower input. Returns when the browser has handled all of it.
 */
export async function steadily(count: number, act: (index: number) => Promise<void>) {
  const sent: Promise<void>[] = []
  let next = performance.now()
  for (let i = 0; i < count; i++) {
    // Timers on Windows are too coarse for 8 ms.
    while (performance.now() < next) await new Promise((resolve) => setImmediate(resolve))
    sent.push(act(i))
    next += MOVE_EVERY_MS
  }
  return () => Promise.all(sent)
}

export type Session = Awaited<ReturnType<ReturnType<Page['context']>['newCDPSession']>>

/** The second pass frees what the first one made unreachable. */
export async function collectGarbage(session: Session) {
  await session.send('HeapProfiler.collectGarbage')
  await session.send('HeapProfiler.collectGarbage')
}

/** JavaScript memory in MB and other resources, after garbage collection. */
export async function memory(page: Page) {
  await saved(page)
  // The saved copy is released shortly after the message appears.
  await page.waitForTimeout(500)
  const session = await page.context().newCDPSession(page)
  await collectGarbage(session)
  const { usedSize } = await session.send('Runtime.getHeapUsage')
  const { documents, nodes, jsEventListeners } = await session.send('Memory.getDOMCounters')
  await session.detach()
  return { heapMb: usedSize / 1024 ** 2, documents, nodes, listeners: jsEventListeners }
}
export type Memory = Awaited<ReturnType<typeof memory>>
export const growth = (before: Memory, after: Memory) => ({
  beforeMb: Math.round(before.heapMb * 10) / 10,
  addedMb: Math.round((after.heapMb - before.heapMb) * 10) / 10,
  addedDocuments: after.documents - before.documents,
  addedNodes: after.nodes - before.nodes,
  addedListeners: after.listeners - before.listeners,
})

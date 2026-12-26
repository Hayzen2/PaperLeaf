import { cpus, freemem } from 'node:os'
import { expect, test, type Page } from '@playwright/test'
import type { EncodedStroke } from '../../../src/features/ink/types'
import { canvas, saved } from '../support/documentTabs'
import { expectStrokes, openInk } from '../support/ink'
import { treeRow } from '../support/library'
import { markStorageWrites, record } from '../support/performanceTrace'
import { pointerInput, type PointerInput } from '../support/pointer'

// Measures handwriting speed and memory against their limits. Run it alone, headed and against a
// production build, because the development server gives other numbers. The limits do not stop a
// test, so that all values of a slow build can still be compared.

// The trace recorder runs on the page's own thread, which would be measured too.
test.use({ trace: 'off', viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 })
test.describe.configure({ mode: 'default', timeout: 360_000 })

const FULL_PAGE = 500
const MOVE_EVERY_MS = 8

/** 500 strokes of 40 points, the same every time. The top 200 px stay free. */
function fullPage(): EncodedStroke[] {
  return Array.from({ length: FULL_PAGE }, (_, n) => ({
    i: `full${n}`,
    c: 'ink',
    w: 2.4,
    pr: 1,
    p: Array.from({ length: 40 }, (_, k) => [
      Math.round((40 + (n % 25) * 28 + k * 0.6) * 10) / 10,
      Math.round((220 + Math.floor(n / 25) * 42 + 12 * Math.sin(k / 3 + n)) * 10) / 10,
      40 + ((k * 7 + n) % 40),
      k * 8,
    ]).flat(),
    t0: 1000 + n,
  }))
}

/** Opens a note and lets loading and the first save settle. */
async function openFilled(page: Page, pages: number, strokes: EncodedStroke[]) {
  const surface = await openInk(page, { pages, strokes })
  // Playwright uses any program that already answers on its port.
  await expect(page).toHaveTitle(/Paperleaf/)
  await page.waitForTimeout(1500)
  return surface
}

/** Reports a result with the conditions it was measured in. */
async function report(page: Page, name: string, result: object) {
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
async function steadily(count: number, act: (index: number) => Promise<void>) {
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

interface Origin {
  x: number
  y: number
}

/** Writes wavy pen lines over the visible part of the page. */
async function writeStrokes(
  input: PointerInput,
  { x, y }: Origin,
  { moves, pause, until }: { moves: number; pause: number; until: (written: number) => boolean },
) {
  let written = 0
  const handled: (() => Promise<unknown>)[] = []
  while (!until(written)) {
    const top = y + 80 + (written % 12) * 45
    handled.push(
      await steadily(moves + 2, (i) => {
        const type = i === 0 ? 'down' : i > moves ? 'up' : 'move'
        const step = Math.min(i, moves)
        return input.pen(type, x + 60 + step * (600 / moves), top + 14 * Math.sin(step / 3), {
          pressure: 0.4 + 0.3 * Math.sin(step / 9),
        })
      }),
    )
    written++
    await new Promise((resolve) => setTimeout(resolve, pause))
  }
  for (const all of handled) await all()
  return written
}

const forMs = (ms: number) => {
  const stop = performance.now() + ms
  return () => performance.now() >= stop
}

test('writing on a full page', async ({ page }) => {
  const surface = await openFilled(page, 3, fullPage())
  const input = await pointerInput(page)
  const origin = (await surface.boundingBox())!
  let written = 0
  const trace = await record(page, async () => {
    written = await writeStrokes(input, origin, {
      moves: 60,
      pause: 50,
      until: forMs(10_000),
    })
  })
  await expectStrokes(surface, FULL_PAGE + written)
  const scriptPerFrame = trace.scriptPerFrame()
  await report(page, 'writing', {
    strokes: written,
    scriptPerFrame,
    frameIntervals: trace.frameIntervals(),
    pointerUpToFrame: trace.pointerUpToFrame(),
  })
  expect.soft(scriptPerFrame.median).toBeLessThanOrEqual(8)
  expect.soft(scriptPerFrame.p95).toBeLessThanOrEqual(16)
})

// Long pauses, so that one finished stroke cannot delay the next. The writing test includes that.
test('finishing strokes on a full page', async ({ page }) => {
  const surface = await openFilled(page, 3, fullPage())
  const input = await pointerInput(page)
  const origin = (await surface.boundingBox())!
  const trace = await record(page, () =>
    writeStrokes(input, origin, { moves: 20, pause: 800, until: (n) => n === 50 }),
  )
  await expectStrokes(surface, FULL_PAGE + 50)
  const pointerUpToFrame = trace.pointerUpToFrame()
  expect(pointerUpToFrame.drawn.samples).toBeGreaterThanOrEqual(50)
  await report(page, 'finishing', { pointerUpToFrame })
  const { drawn, presented } = pointerUpToFrame
  expect.soft(drawn.p95, 'drawn').toBeLessThanOrEqual(50)
  // Too few matched strokes would say nothing about the others.
  expect.soft(presented.samples, 'strokes with a known presentation').toBeGreaterThanOrEqual(48)
  expect.soft(presented.p95, 'presented').toBeLessThanOrEqual(50)
})

test('long tasks during a minute of writing', async ({ page }) => {
  await markStorageWrites(page)
  await page.addInitScript(() => {
    const tasks: number[] = []
    Object.assign(window, { longTasks: tasks })
    new PerformanceObserver((list) =>
      tasks.push(...list.getEntries().map((entry) => Math.round(entry.duration))),
    ).observe({ type: 'longtask' })
  })
  const surface = await openFilled(page, 3, fullPage())
  const input = await pointerInput(page)
  const origin = (await surface.boundingBox())!
  const observed = () =>
    page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks.splice(0))
  await observed()
  let written = 0
  const trace = await record(page, async () => {
    written = await writeStrokes(input, origin, {
      moves: 60,
      pause: 50,
      until: forMs(60_000),
    })
    // Autosave waits for a pause in the writing, so the save comes after the last stroke.
    await saved(page)
  })
  await expectStrokes(surface, FULL_PAGE + written)
  const tasks = trace.longTasks()
  const count = (kind: string) => tasks.filter((task) => task.kind === kind).length
  await report(page, 'long tasks', {
    strokes: written,
    observed: (await observed()).length,
    storageWrites: trace.storageWrites(),
    saving: count('saving'),
    input: count('input'),
    frame: count('frame'),
    timer: count('timer'),
    other: count('other'),
    longest: tasks.sort((a, b) => b.ms - a.ms).slice(0, 5),
  })
  expect.soft(tasks.length - count('saving')).toBe(0)
})

test('panning with a finger on a full page', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('paperleaf.settings', JSON.stringify({ stylusOnly: true })),
  )
  const surface = await openFilled(page, 3, fullPage())
  const input = await pointerInput(page)
  const { x, y } = (await surface.boundingBox())!
  const desk = page.locator('[data-scroll-root]')
  // 5 px every 8 ms, up and down over 450 px, across the edge between two pages.
  const finger = (step: number) => {
    const phase = (step * 5) % 900
    return [{ id: 1, x: x + 300, y: y + 600 - (phase < 450 ? phase : 900 - phase) }]
  }
  const trace = await record(page, async () => {
    await input.touch('start', finger(0))
    const handled = await steadily(10_000 / MOVE_EVERY_MS, (i) =>
      input.touch('move', finger(i + 1)),
    )
    await handled()
    await input.touch('end', [])
  })
  expect(await desk.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await expectStrokes(surface, FULL_PAGE)
  const scriptPerFrame = trace.scriptPerFrame()
  await report(page, 'panning', { scriptPerFrame, frameIntervals: trace.frameIntervals() })
  expect.soft(scriptPerFrame.p95).toBeLessThanOrEqual(16)
})

test('pinching on a full page', async ({ page }) => {
  const surface = await openFilled(page, 3, fullPage())
  const input = await pointerInput(page)
  const { x, y, width } = (await surface.boundingBox())!
  // Between about 60% and 180%, one full cycle every two seconds.
  const fingers = (step: number) => {
    const half = 100 * (1.2 + 0.6 * Math.sin((step * MOVE_EVERY_MS * Math.PI) / 1000))
    return [
      { id: 1, x: x + width / 2 - half, y: y + 300 },
      { id: 2, x: x + width / 2 + half, y: y + 300 },
    ]
  }
  const widths = new Set<number>()
  const trace = await record(page, async () => {
    const [first, second] = fingers(0)
    await input.touch('start', [{ ...first!, x: first!.x + 20 }])
    await input.touch('start', [
      { ...first!, x: first!.x + 20 },
      { ...second!, x: second!.x - 20 },
    ])
    const handled = await steadily(10_000 / MOVE_EVERY_MS, async (i) => {
      await input.touch('move', fingers(i + 1))
      if (i % 125 === 62) widths.add((await surface.boundingBox())!.width)
    })
    await handled()
    await input.touch('end', [])
  })
  expect(widths.size, 'the page is zoomed').toBeGreaterThan(1)
  await expectStrokes(surface, FULL_PAGE)
  const scriptPerFrame = trace.scriptPerFrame()
  await report(page, 'pinching', { scriptPerFrame, frameIntervals: trace.frameIntervals() })
  expect.soft(scriptPerFrame.p95).toBeLessThanOrEqual(33)
})

for (const ratio of [1, 2])
  test.describe(`at pixel ratio ${ratio}`, () => {
    test.use({ deviceScaleFactor: ratio })
    test('canvas memory with eight pages', async ({ page }) => {
      const surface = await openFilled(page, 8, fullPage())
      const input = await pointerInput(page)
      const origin = (await surface.boundingBox())!
      await writeStrokes(input, origin, { moves: 10, pause: 50, until: (n) => n === 1 })
      const atStart = await canvases(page)
      for (let i = 0; i < 10; i++) await page.keyboard.press('Control+Equal')
      await page.waitForTimeout(500)
      const zoomed = await canvases(page)
      await page
        .locator('section.ink-page')
        .nth(4)
        .evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await page.waitForTimeout(1000)
      const scrolled = await canvases(page)
      await report(page, `canvas memory, pixel ratio ${ratio}`, { atStart, zoomed, scrolled })
      for (const { largestMegapixels, live, detached } of [atStart, zoomed, scrolled]) {
        expect.soft(largestMegapixels).toBeLessThanOrEqual(8)
        expect.soft(live).toBeLessThanOrEqual(1)
        expect.soft(detached).toBe(0)
      }
    })
  })

/** Adds up all canvases, including those that left the page but are still in memory. */
async function canvases(page: Page) {
  const session = await page.context().newCDPSession(page)
  await collectGarbage(session)
  const { result } = await session.send('Runtime.evaluate', {
    expression: 'HTMLCanvasElement.prototype',
  })
  const { objects } = await session.send('Runtime.queryObjects', {
    prototypeObjectId: result.objectId!,
  })
  const { result: sizes } = await session.send('Runtime.callFunctionOn', {
    objectId: objects.objectId,
    functionDeclaration: `function () {
      return this.map((c) => [c.width * c.height, c.classList.contains('ink-live'), c.isConnected])
    }`,
    returnByValue: true,
  })
  await session.detach()
  const list = (sizes.value as [number, boolean, boolean][]).filter(([pixels]) => pixels > 0)
  return {
    megabytes: Math.round((list.reduce((sum, [pixels]) => sum + pixels, 0) * 4) / 1024 ** 2),
    largestMegapixels: Math.round(Math.max(0, ...list.map(([pixels]) => pixels)) / 1e4) / 100,
    finished: list.filter(([, live]) => !live).length,
    live: list.filter(([, live]) => live).length,
    detached: list.filter(([, , connected]) => !connected).length,
  }
}

type Session = Awaited<ReturnType<ReturnType<Page['context']>['newCDPSession']>>

/** The second pass frees what the first one made unreachable. */
async function collectGarbage(session: Session) {
  await session.send('HeapProfiler.collectGarbage')
  await session.send('HeapProfiler.collectGarbage')
}

/** JavaScript memory in MB and other resources, after garbage collection. */
async function memory(page: Page) {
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
type Memory = Awaited<ReturnType<typeof memory>>
const growth = (before: Memory, after: Memory) => ({
  beforeMb: Math.round(before.heapMb * 10) / 10,
  addedMb: Math.round((after.heapMb - before.heapMb) * 10) / 10,
  addedDocuments: after.documents - before.documents,
  addedNodes: after.nodes - before.nodes,
  addedListeners: after.listeners - before.listeners,
})

for (const place of ['page', 'typed note'] as const)
  test(`undo memory of 100 short strokes in a full ${place}`, async ({ page }) => {
    const surface = await openFilled(page, place === 'page' ? 1 : 0, fullPage())
    const input = await pointerInput(page)
    const { x, y } = (await surface.boundingBox())!
    const before = await memory(page)
    for (let n = 0; n < 100; n++) {
      const left = x + 40 + (n % 20) * 30
      const top = y + 60 + Math.floor(n / 20) * 26
      await input.pen('down', left, top)
      for (let i = 1; i <= 4; i++) await input.pen('move', left + i * 4, top + (i % 2) * 6)
      await input.pen('up', left + 16, top)
      // The editor joins changes less than 500 ms apart into one undo step.
      if (place === 'typed note') await page.waitForTimeout(510)
    }
    await expectStrokes(surface, FULL_PAGE + 100)
    const added = growth(before, await memory(page))
    await report(page, `undo memory, ${place}`, added)
    expect.soft(added.addedMb).toBeLessThanOrEqual(10)
  })

// The blank page shows what remains without copies of a full page in the undo history.
for (const [name, strokes] of [
  ['full', fullPage()],
  ['blank', []],
] as const)
  test(`memory after repeated work on a ${name} page`, async ({ page }) => {
    const surface = await openFilled(page, 3, [...strokes])
    const input = await pointerInput(page)
    const desk = page.locator('[data-scroll-root]')
    const tab = (id: string) => page.locator(`[role="tab"][data-tab-id="${id}"]`)
    const line = async (x: number, y: number) => {
      await input.pen('down', x, y)
      for (let i = 1; i <= 6; i++) await input.pen('move', x + i * 20, y)
      await input.pen('up', x + 120, y)
    }
    const round = async () => {
      const box = (await surface.boundingBox())!
      await page.keyboard.press('p')
      await line(box.x + 200, box.y + 120)
      await expectStrokes(surface, strokes.length + 1)
      await page.keyboard.press('e')
      await line(box.x + 200, box.y + 120)
      await expectStrokes(surface, strokes.length)
      await desk.evaluate((el) => (el.scrollTop = el.scrollHeight))
      await expect(canvas(page, 3)).toBeInViewport()
      await desk.evaluate((el) => (el.scrollTop = 0))
      await tab('other').click()
      await expect(page.getByRole('textbox', { name: 'Document content' })).toBeVisible()
      await tab('note').click()
      await expect(surface).toBeInViewport()
    }
    // A tab restored by a reload stays empty until its document is opened from the library.
    await treeRow(page, 'Other').click()
    await expect(page.getByRole('textbox', { name: 'Document content' })).toBeVisible()
    await tab('note').click()
    for (let i = 0; i < 5; i++) await round()
    const before = await memory(page)
    for (let i = 0; i < 50; i++) await round()
    const added = growth(before, await memory(page))
    await report(page, `repeated work, ${name} page`, added)
    expect.soft(added.addedMb).toBeLessThanOrEqual(5)
  })

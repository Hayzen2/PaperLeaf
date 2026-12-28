import { expect, test, type Page } from '@playwright/test'
import { flush, openTab } from '../support/documentTabs'
import { expectStrokes, penLine, penMove } from '../support/ink'
import { blockedByStart, RUNS_WITH_WEBGL, waitForWebgl } from '../support/inkRenderer'
import { FULL_PAGE, fullPage, growth, memory, openFilled, report } from '../support/inkPerformance'
import { record, summarize, type Summary } from '../support/performanceTrace'
import { pointerInput } from '../support/pointer'

// Measures how long a change to a full page takes until the screen shows it. Run it alone, headed
// and against a production build. See ink.spec.ts for writing, panning and pinching.
// The limits are for a page of 500 strokes on a computer that is otherwise quiet, because other
// programs slow down the painting. Larger pages are only reported.
test.use({ trace: 'off', viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 })
test.describe.configure({ mode: 'default', timeout: 360_000 })

/** Longest time in ms (p95) until the screen shows the result. Moving paints about 50 strokes again. */
const LIMITS = {
  'erase, one stroke': 50,
  'erase, end': 50,
  'undo erase': 50,
  'redo erase': 50,
  'lasso, end': 75,
  'undo move': 75,
  'redo move': 75,
}

/** How far the selection is moved. */
const PLACES = { down: [0, 61], diagonal: [151, 103], far: [307, 251], free: [0, -190] } as const
type Place = keyof typeof PLACES

const PAINT = 'finished-strokes-paint'

/** Marks each time the canvas of finished strokes is drawn on. Setting its scale comes first. */
const markPaints = (page: Page) =>
  page.addInitScript((mark) => {
    const original = CanvasRenderingContext2D.prototype.setTransform
    let last = -1
    CanvasRenderingContext2D.prototype.setTransform = function (
      this: CanvasRenderingContext2D,
      ...args: unknown[]
    ) {
      // One drawing sets it more than once, in the same moment.
      if (this.canvas.classList.contains('ink-base') && performance.now() - last > 4) {
        last = performance.now()
        performance.mark(mark)
      }
      return (original as (...args: unknown[]) => void).apply(this, args)
    } as typeof original
  }, PAINT)

/** Stroke `n` of a full page starts here, on the paper. */
const place = (n: number, count: number) =>
  [40 + (n % 25) * 28 + 10, 220 + Math.floor(n / 25) * ((42 * FULL_PAGE) / count)] as const

for (const count of [FULL_PAGE, 1000, 2000]) {
  // The screen must catch up before the next change, or one change would delay the other.
  const pause = count * 1.4 + 100
  const times = count === FULL_PAGE ? 20 : 8

  test(`editing a page of ${count} strokes`, async ({ page }) => {
    await markPaints(page)
    const surface = await openFilled(page, 1, fullPage(count))
    const input = await pointerInput(page)
    const { x, y } = (await surface.boundingBox())!
    const rest = () => page.waitForTimeout(pause)
    const at = (dx: number, dy: number) => [x + dx, y + dy] as const
    const results: Record<string, { presented: Summary; [other: string]: unknown }> = {}
    const measure = async (name: string, event: string, act: () => Promise<unknown>) => {
      const trace = await record(page, act)
      const { drawn, presented } = trace.eventToFrame(event)
      const paints = trace.eventToFrame(PAINT).presented
      results[name] = {
        presented,
        drawn,
        fromPaint: paints,
        longTasks: trace.longTasks().map((task) => task.ms),
        ...(event === 'pointermove' ? { shown: trace.frameIntervals().presented } : {}),
      }
      await rest()
    }

    // Every gesture must erase something. Otherwise there is no result to wait for.
    let label = await surface.getAttribute('aria-label')
    const erase = async (n: number) => {
      const [px, py] = place(n, count)
      await penLine(input, at(px - 1, py - 14), at(px, py + 14), 2)
      await rest()
      const before = label
      label = await surface.getAttribute('aria-label')
      expect(label, `strokes were erased at ${n}`).not.toBe(before)
    }
    await page.keyboard.press('e')
    await measure('erase, one stroke', 'pointerdown', async () => {
      for (let n = 0; n < times; n++) await erase(n * 7)
    })
    // Four rows further down, because crowded pages lose neighbours of the strokes above as well.
    await measure('erase, end', 'pointerup', async () => {
      for (let n = 0; n < times; n++) await erase(100 + n * 7)
    })
    // Held during a measurement, so that every key press recorded changes the page.
    await page.keyboard.down('Control')
    await measure('undo erase', 'keydown', async () => {
      for (let n = 0; n < times; n++) {
        await page.keyboard.press('z')
        await rest()
      }
    })
    await measure('redo erase', 'keydown', async () => {
      for (let n = 0; n < times; n++) {
        await page.keyboard.press('y')
        await rest()
      }
    })

    await page.keyboard.up('Control')
    await page.keyboard.press('l')
    // A loop around about a tenth of the page.
    const [left, top, right, bottom] = [30, 260, 390, 420]
    await input.pen('down', ...at(left, top))
    for (const corner of [
      [right, top],
      [right, bottom],
      [left, bottom],
    ] as const)
      await input.pen('move', ...at(...corner))
    await input.pen('up', ...at(left, bottom))
    await expect(page.getByRole('toolbar', { name: 'Selected strokes' })).toBeVisible()
    await rest()
    const drag = async (n: number, steps: number) => {
      const from = at(200, 340)
      const to = at(200 + (n % 2 ? -40 : 40), 340)
      await input.pen('down', ...from)
      await penMove(input, from, to, steps)
      await input.pen('up', ...to)
      await rest()
    }
    await measure('lasso, move', 'pointermove', async () => {
      for (let n = 0; n < 4; n++) await drag(n, 60)
    })
    await measure('lasso, end', 'pointerup', async () => {
      for (let n = 0; n < times; n++) await drag(n, 3)
    })
    await page.keyboard.down('Control')
    await measure('undo move', 'keydown', async () => {
      for (let n = 0; n < times; n++) {
        await page.keyboard.press('z')
        await rest()
      }
    })
    await measure('redo move', 'keydown', async () => {
      for (let n = 0; n < times; n++) {
        await page.keyboard.press('y')
        await rest()
      }
    })
    await measure('zoom', 'keydown', async () => {
      for (let n = 0; n < times; n++) {
        await page.keyboard.press(n % 2 ? '0' : 'Equal')
        await rest()
      }
    })
    await page.keyboard.up('Control')
    await report(page, `editing ${count} strokes`, results)
    if (count !== FULL_PAGE) return
    for (const [name, limit] of Object.entries(LIMITS)) {
      const { presented } = results[name]!
      // Too few matched events would say nothing about the others.
      expect.soft(presented.samples, `${name}, known times`).toBeGreaterThanOrEqual(times - 1)
      expect.soft(presented.p95, name).toBeLessThanOrEqual(limit)
    }
  })
}

/** Every tenth stroke is a highlighter, and pencil, colors and lines that cross come between. */
const mixedPage = () =>
  fullPage(1000)
    .slice(0, FULL_PAGE)
    .map((stroke, n) => ({
      ...stroke,
      ...(n % 10 === 3 ? { t: 'highlighter' as const, w: 12, c: '#f2d65c' } : {}),
      ...(n % 10 === 6 ? { t: 'pencil' as const } : {}),
      ...(n % 10 === 8 ? { c: '#b76e72' } : {}),
    }))

// Longer moves, onto ink and onto free paper. With 500 strokes they have the same limit as short
// ones. Larger pages and pixel ratio 2 are only reported.
// The loop around the selection ends at `bottom`. On crowded pages the usual one holds 100 strokes.
for (const { name: kind, strokes, ratio = 1, places, bottom = 420 } of [
  {
    name: 'a tenth of 500 strokes',
    strokes: () => fullPage(),
    places: ['down', 'diagonal', 'far', 'free'],
  },
  { name: 'a tenth of 1000 strokes', strokes: () => fullPage(1000), places: ['diagonal', 'far'] },
  { name: 'a tenth of 2000 strokes', strokes: () => fullPage(2000), places: ['diagonal', 'far'] },
  {
    name: 'a tenth of 500 crossing strokes',
    strokes: () => fullPage(1000).slice(0, FULL_PAGE),
    places: ['down', 'far'],
    bottom: 340,
  },
  {
    name: 'a tenth of 500 strokes of mixed tools',
    strokes: mixedPage,
    places: ['down', 'far'],
    bottom: 340,
  },
  {
    name: 'a fifth of 500 crossing strokes',
    strokes: () => fullPage(1000).slice(0, FULL_PAGE),
    places: ['down', 'far'],
  },
  { name: 'a fifth of 500 strokes of mixed tools', strokes: mixedPage, places: ['down', 'far'] },
  {
    name: 'a tenth of 500 strokes at pixel ratio 2',
    strokes: () => fullPage(),
    ratio: 2,
    places: ['diagonal', 'far'],
  },
] as { name: string; strokes: typeof fullPage; ratio?: number; places: Place[]; bottom?: number }[])
  test.describe(`moving ${kind}`, () => {
    test.use({ deviceScaleFactor: ratio })
    test('to other places', async ({ page }) => {
      await markPaints(page)
      const list = strokes()
      const surface = await openFilled(page, 1, list)
      const input = await pointerInput(page)
      const { x, y } = (await surface.boundingBox())!
      await page.keyboard.press('l')
      await input.pen('down', x + 30, y + 260)
      for (const [px, py] of [
        [390, 260],
        [390, bottom],
        [30, bottom],
      ] as const)
        await input.pen('move', x + px, y + py)
      await input.pen('up', x + 30, y + bottom)
      await expect(page.getByRole('toolbar', { name: 'Selected strokes' })).toBeVisible()
      const results: Record<string, { presented: Summary; [other: string]: unknown }> = {}
      const all: Record<string, number[]> = { move: [], undo: [], redo: [] }
      for (const place of places) {
        const [dx, dy] = PLACES[place]
        const measure = async (what: string, event: string, act: (n: number) => Promise<void>) => {
          const trace = await record(page, async () => {
            for (let n = 0; n < 8; n++) {
              await act(n)
              // The screen must catch up, or one change would delay the next.
              await page.waitForTimeout(700 + list.length * 0.2)
            }
          })
          const { presented, times } = trace.eventToFrame(event)
          all[what]!.push(...times)
          results[`${place}, ${what}`] = {
            presented,
            times: times.map(Math.round),
            fromPaint: trace.eventToFrame(PAINT).presented,
            longestTask: Math.max(0, ...trace.longTasks(1).map(({ ms }) => ms)),
          }
        }
        // There and back, so that the selection always starts from the same place.
        await measure('move', 'pointerup', async (n) => {
          const [from, to] = n % 2 ? [1, 0] : [0, 1]
          const at = (k: number) => [x + 200 + dx * k, y + 300 + dy * k] as const
          await input.pen('down', ...at(from))
          await penMove(input, at(from), at(to), 4)
          await input.pen('up', ...at(to))
        })
        await page.keyboard.down('Control')
        await measure('undo', 'keydown', () => page.keyboard.press('z'))
        await measure('redo', 'keydown', () => page.keyboard.press('y'))
        await page.keyboard.up('Control')
      }
      for (const [what, times] of Object.entries(all))
        results[`all, ${what}`] = { presented: summarize(times) }
      await report(page, `moving ${kind}`, results)
      if (list.length > FULL_PAGE || ratio > 1) return
      for (const what in all) {
        const { samples, p95 } = results[`all, ${what}`]!.presented
        expect.soft(samples, `${what}, known times`).toBeGreaterThanOrEqual(places.length * 8 - 1)
        expect.soft(p95, what).toBeLessThanOrEqual(75)
      }
    })
  })

test('a change from another tab on a full page', async ({ page }) => {
  await markPaints(page)
  const surface = await openFilled(page, 1, fullPage())
  const other = await openTab(page, { pages: true })
  await other.waitForTimeout(1500)
  await page.bringToFront()
  await page.waitForTimeout(500)
  const input = await pointerInput(other)
  const box = (await surface.boundingBox())!
  let count = FULL_PAGE
  const trace = await record(page, async () => {
    for (let n = 0; n < 8; n++) {
      const y = box.y + 60 + n * 12
      await penLine(input, [box.x + 100, y], [box.x + 200, y])
      await flush(other)
      await expectStrokes(surface, ++count)
      await page.waitForTimeout(800)
    }
  })
  await report(page, 'change from another tab', {
    fromPaint: trace.eventToFrame(PAINT).presented,
    longTasks: trace.longTasks().map((task) => task.ms),
  })
})

test('WebGL starts without stopping a full page that opens', async ({ page }) => {
  test.skip(!RUNS_WITH_WEBGL, 'Canvas 2D has no start')
  await openFilled(page, 1, fullPage())
  const blocked: number[] = []
  for (let n = 0; n < 8; n++) {
    await page.reload()
    await waitForWebgl(page)
    blocked.push(await blockedByStart(page))
    await page.waitForTimeout(500)
  }
  await report(page, 'start of WebGL', {
    blocked: summarize(blocked),
    times: blocked.map(Math.round),
  })
  expect(summarize(blocked).p95).toBeLessThanOrEqual(50)
})

test('memory after many edits of a full page', async ({ page }) => {
  const surface = await openFilled(page, 1, fullPage())
  const input = await pointerInput(page)
  const { x, y } = (await surface.boundingBox())!
  await page.keyboard.press('e')
  const round = async (n: number) => {
    const [px, py] = place(n, FULL_PAGE)
    await penLine(input, [x + px - 1, y + py - 14], [x + px, y + py + 14], 2)
    await page.keyboard.press('Control+z')
    await expectStrokes(surface, FULL_PAGE)
  }
  for (let n = 0; n < 5; n++) await round(n)
  const before = await memory(page)
  for (let n = 0; n < 60; n++) await round(n)
  await report(page, 'edits', growth(before, await memory(page)))
})

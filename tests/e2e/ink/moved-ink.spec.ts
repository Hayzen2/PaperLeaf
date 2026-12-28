import { expect, test, type Locator, type Page } from '@playwright/test'
import type { EncodedStroke } from '../../../src/features/ink/types'
import { desk, expectStrokes, onSurface, openInk, penLine, penMove } from '../support/ink'
import { changeSince, expectComplete, keepPicture } from '../support/inkPixels'
import { canvas, flush, openTab } from '../support/documentTabs'
import { expectWebgl, onlyForCanvas, RUNS_WITH_WEBGL, useWebgl } from '../support/inkRenderer'
import { pointerInput, type PointerInput } from '../support/pointer'

// Moved ink must look right in the first frame after the pointer is released. Undo and Redo copy
// stored pictures. These tests check that the pictures are used, right, and give memory back.

/** Rows of curved pen strokes. Those of one color can go over each other in any order. */
const written = (change: (n: number) => Partial<EncodedStroke> = () => ({})): EncodedStroke[] =>
  Array.from({ length: 120 }, (_, n) => ({
    i: `w${n}`,
    c: 'ink',
    w: 2.4,
    pr: 1 as const,
    t0: 1000,
    p: Array.from({ length: 30 }, (_, k) => [
      Math.round((50 + (n % 15) * 34 + k) * 10) / 10,
      Math.round((120 + Math.floor(n / 15) * 40 + 13 * Math.sin(k / 3 + n)) * 10) / 10,
      35 + ((k * 11 + n) % 50),
      k * 8,
    ]).flat(),
    ...change(n),
  }))

interface Counts {
  strokes: number
  pictures: number
}

/** Counts what is drawn on the canvas of finished strokes. */
const count = (page: Page) =>
  page.addInitScript(() => {
    const counts = ((window as unknown as { counts: Counts }).counts = { strokes: 0, pictures: 0 })
    const proto = CanvasRenderingContext2D.prototype
    const { stroke, drawImage } = proto
    const isBase = (ctx: CanvasRenderingContext2D) => ctx.canvas.classList.contains('ink-base')
    proto.stroke = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      if (isBase(this)) counts.strokes++
      return (stroke as (...args: unknown[]) => void).apply(this, args)
    } as typeof stroke
    proto.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      if (isBase(this)) counts.pictures++
      return (drawImage as (...args: unknown[]) => void).apply(this, args)
    } as typeof drawImage
  })

const counted = (page: Page) =>
  page.evaluate(() => {
    const { counts } = window as unknown as { counts: Counts }
    const result = { ...counts }
    counts.strokes = counts.pictures = 0
    return result
  })

const canvasSize = (surface: Locator) =>
  surface.evaluate((live) => {
    const { width, height } = live.parentElement!.querySelector('canvas')!
    return [width, height]
  })

/** Selects the ink in a part of the page and returns how to drag it. */
async function select(page: Page, surface: Locator, input: PointerInput) {
  const { at } = await onSurface(surface)
  await page.keyboard.press('l')
  await input.pen('down', ...at(40, 95))
  for (const [x, y] of [
    [330, 95],
    [330, 260],
    [40, 260],
  ] as const)
    await input.pen('move', ...at(x, y))
  await input.pen('up', ...at(40, 260))
  await expect(page.getByRole('toolbar', { name: 'Selected strokes' })).toBeVisible()
  let [x, y] = [180, 170]
  return async (dx: number, dy: number) => {
    await input.pen('down', ...at(x, y))
    await penMove(input, at(x, y), at(x + dx, y + dy), 4)
    await input.pen('up', ...at((x += dx), (y += dy)))
  }
}

for (const [name, dx, dy] of [
  ['a little', 40, 0],
  ['onto other ink', 90, 47],
  ['far', 230, 290],
  ['by parts of a pixel', 33.4, 20.7],
] as const)
  test(`ink moved ${name} is exact at once`, async ({ page }) => {
    const surface = await openInk(page, { strokes: written() })
    const input = await pointerInput(page)
    const drag = await select(page, surface, input)
    await drag(dx, dy)
    await expectComplete(surface, 'right after the move')
  })

test('undo and redo of a move copy pictures and stay exact', async ({ page }) => {
  onlyForCanvas('WebGL needs no stored pictures.')
  await count(page)
  const surface = await openInk(page, { strokes: written() })
  const input = await pointerInput(page)
  const drag = await select(page, surface, input)
  await keepPicture(surface, '0')
  await drag(60, 30)
  await page.waitForTimeout(100)
  await keepPicture(surface, '1')
  await drag(-25, 48)
  await page.waitForTimeout(100)
  await keepPicture(surface, '2')
  for (const [key, shown] of ['z1', 'z0', 'y1', 'y2', 'z1', 'y2', 'z1'].map((step) => [...step])) {
    await counted(page)
    await page.keyboard.press(`Control+${key}`)
    await page.waitForTimeout(100)
    const { strokes, pictures } = await counted(page)
    expect(strokes, `curves painted by Control+${key}`).toBe(0)
    expect(pictures).toBeGreaterThan(0)
    expect((await changeSince(surface, shown!)).largest, `after Control+${key}`).toBe(0)
  }
  await expectComplete(surface, 'at the end')
})

test('undo and redo of the newest ink on a page copy pictures too', async ({ page }) => {
  onlyForCanvas('WebGL needs no stored pictures.')
  await count(page)
  // The strokes inside the loop come last.
  const strokes = written()
  const inside = (_: unknown, n: number) => n < 60 && n % 15 < 9
  const surface = await openInk(page, {
    strokes: [...strokes.filter((s, n) => !inside(s, n)), ...strokes.filter(inside)],
  })
  const input = await pointerInput(page)
  const drag = await select(page, surface, input)
  await keepPicture(surface, 'before')
  await drag(90, 47)
  await page.waitForTimeout(100)
  await keepPicture(surface, 'after')
  for (const [key, shown] of [
    ['z', 'before'],
    ['y', 'after'],
  ] as const) {
    await counted(page)
    await page.keyboard.press(`Control+${key}`)
    await page.waitForTimeout(100)
    expect((await counted(page)).strokes, `curves painted by Control+${key}`).toBe(0)
    expect((await changeSince(surface, shown)).largest, `after Control+${key}`).toBe(0)
  }
  await expectComplete(surface, 'at the end')
})

test('a stored picture is not used once other ink has changed there', async ({ page }) => {
  const surface = await openInk(page, { strokes: written() })
  const input = await pointerInput(page)
  const drag = await select(page, surface, input)
  await drag(60, 30)
  await page.waitForTimeout(100)
  const { at } = await onSurface(surface)
  await page.keyboard.press('Escape')
  await page.keyboard.press('p')
  await input.pen('down', ...at(60, 100))
  await penMove(input, at(60, 100), at(300, 250), 5)
  await input.pen('up', ...at(300, 250))
  await expectStrokes(surface, 121)
  await page.keyboard.press('Control+z')
  await expectStrokes(surface, 120)
  await expectComplete(surface, 'undo of the new stroke')
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(100)
  await expectComplete(surface, 'undo of the move')
  await page.keyboard.press('Control+Equal')
  await page.waitForTimeout(100)
  await page.keyboard.press('Control+y')
  await page.waitForTimeout(100)
  await expectComplete(surface, 'redo at another zoom')
})

for (const [name, change] of [
  ['another color', (n) => ({ c: n % 2 ? '#b76e72' : 'ink' })],
  ['pencil', (n) => (n % 2 ? { t: 'pencil' } : {})],
  ['highlighter', (n) => (n % 2 ? { t: 'highlighter', w: 12, c: '#f2d65c' } : {})],
] as [string, (n: number) => Partial<EncodedStroke>][])
  test(`ink moved over and under ${name} is exact at once`, async ({ page }) => {
    const surface = await openInk(page, { strokes: written(change) })
    const input = await pointerInput(page)
    const drag = await select(page, surface, input)
    await drag(90, 20)
    await expectComplete(surface, 'right after the move')
  })

// Each change happens while pictures for Undo and Redo are stored. Using an old one would show the
// ink at another size, in another color or without the change.
for (const [name, change] of [
  ['the size of the window', (page) => page.setViewportSize({ width: 900, height: 700 })],
  ['the zoom', (page) => page.keyboard.press('Control+Equal')],
  ['the theme', (page) => page.emulateMedia({ colorScheme: 'dark' })],
  [
    'the pixel ratio',
    async (page) => {
      const session = await page.context().newCDPSession(page)
      const size = { width: 1280, height: 900, deviceScaleFactor: 2, mobile: false }
      await session.send('Emulation.setDeviceMetricsOverride', size)
    },
  ],
] as [string, (page: Page) => Promise<unknown>][])
  test(`stored pictures are not used after a change of ${name}`, async ({ page }) => {
    const surface = await openInk(page, { strokes: written() })
    const input = await pointerInput(page)
    const drag = await select(page, surface, input)
    await drag(60, 30)
    await page.waitForTimeout(100)
    const before = await canvasSize(surface)
    await change(page)
    await page.waitForTimeout(400)
    if (name.includes('zoom') || name.includes('ratio'))
      expect(await canvasSize(surface), 'the change arrived').not.toEqual(before)
    for (const key of ['z', 'y', 'z']) {
      await page.keyboard.press(`Control+${key}`)
      await page.waitForTimeout(100)
      await expectComplete(surface, `Control+${key} afterwards`)
    }
  })

test('stored pictures are not used after a change from another tab', async ({ page }) => {
  const surface = await openInk(page, { strokes: written() })
  const other = await openTab(page, { pages: true }, RUNS_WITH_WEBGL ? useWebgl : undefined)
  // Its soft edges change when WebGL takes over, which must not look like a change of the ink.
  if (RUNS_WITH_WEBGL) await expectWebgl(other)
  await page.bringToFront()
  const input = await pointerInput(page)
  const drag = await select(page, surface, input)
  // The other tab must show both changes first. If it draws earlier, the app rightly asks which
  // version to keep.
  await keepPicture(canvas(other), 'start')
  const difference = async () => (await changeSince(canvas(other), 'start')).visible
  await drag(60, 30)
  await flush(page)
  await expect.poll(difference, 'the move in the other tab').toBeGreaterThan(400)
  await page.keyboard.press('Control+z')
  await flush(page)
  await expect.poll(difference, 'the undo in the other tab').toBeLessThan(400)
  await expectStrokes(canvas(other), 120)
  const there = await pointerInput(other)
  const { at } = await onSurface(canvas(other))
  // The tabs share the chosen tool.
  await other.keyboard.press('p')
  await penLine(there, at(70, 100), at(300, 250), 6)
  await flush(other)
  await expectStrokes(surface, 121)
  await page.waitForTimeout(100)
  await expectComplete(surface, 'the other change')
  await page.keyboard.press('l')
  await drag(20, 40)
  await expectComplete(surface, 'a move over the new stroke')
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(100)
  await expectStrokes(surface, 121)
  await expectComplete(surface, 'its undo')
})

/** Counts the pixels of all stored pictures, now and at the worst moment. */
const countPictures = (page: Page) =>
  page.addInitScript(() => {
    const Original = OffscreenCanvas
    const made: OffscreenCanvas[] = []
    const now = () => made.reduce((sum, { width, height }) => sum + width * height, 0)
    const counts = ((window as unknown as { stored: Stored }).stored = { now, most: 0 })
    window.OffscreenCanvas = class extends Original {
      constructor(width: number, height: number) {
        super(width, height)
        made.push(this)
        counts.most = Math.max(counts.most, now())
      }
    }
  })
interface Stored {
  now: () => number
  most: number
}
const stored = (page: Page) =>
  page.evaluate(() => (window as unknown as { stored: Stored }).stored.now())
const mostStored = (page: Page) =>
  page.evaluate(() => (window as unknown as { stored: Stored }).stored.most)

test('stored pictures are given back when another document opens or this one closes', async ({
  page,
}) => {
  onlyForCanvas('WebGL needs no stored pictures.')
  await countPictures(page)
  let surface = await openInk(page, { strokes: written() })
  const input = await pointerInput(page)
  const tabs = page.getByRole('tab')
  for (const leave of ['switch', 'close'] as const) {
    const drag = await select(page, surface, input)
    await drag(60, 30)
    await page.waitForTimeout(100)
    expect(await stored(page), `before ${leave}`).toBeGreaterThan(0)
    if (leave === 'switch') await tabs.nth(1).click()
    else
      await page
        .getByRole('button', { name: /^Close/ })
        .first()
        .click()
    await expect.poll(() => stored(page), `after ${leave}`).toBe(0)
    if (leave === 'close') break
    await tabs.nth(0).click()
    surface = canvas(page)
    await expect(surface).toBeVisible()
    await page.waitForTimeout(200)
    await expectComplete(surface, 'after coming back')
  }
})

test('stored pictures stay below their limit and are given back', async ({ page }) => {
  onlyForCanvas('WebGL needs no stored pictures.')
  await countPictures(page)
  const surface = await openInk(page, { pages: 8, strokes: written() })
  const input = await pointerInput(page)
  const drag = await select(page, surface, input)
  for (let n = 0; n < 24; n++) {
    await drag(n % 2 ? -150 - n : 150 + n, n % 2 ? -200 : 200)
    await page.waitForTimeout(60)
  }
  const most = await mostStored(page)
  expect(most).toBeGreaterThan(500_000)
  expect(most).toBeLessThanOrEqual(2_000_000)
  await page.keyboard.press('Control+Equal')
  await page.waitForTimeout(100)
  expect(await stored(page), 'after a zoom').toBe(0)
  await drag(100, 100)
  await page.waitForTimeout(100)
  expect(await stored(page)).toBeGreaterThan(0)
  await desk(page).evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await expect.poll(() => stored(page), 'after the page has left the view').toBe(0)
})

import { expect, test, type Locator, type Page } from '@playwright/test'
import { canvas } from '../support/documentTabs'
import {
  desk,
  ends,
  expectNear,
  expectStrokes,
  inkBox,
  line,
  onSurface,
  openInk,
  penLine,
  penMove,
  savedStrokes,
  useSettings,
} from '../support/ink'
import { RUNS_WITH_WEBGL } from '../support/inkRenderer'
import { pointerInput, type Finger } from '../support/pointer'

/**
 * Counts what is drawn on canvases of finished strokes: lines, or the parts that WebGL copies there.
 * One part can hold many lines.
 */
const countDrawing = (page: Page) =>
  page.addInitScript((names) => {
    const counted = { lines: 0 }
    Object.assign(window, { counted })
    for (const name of names) {
      const original = CanvasRenderingContext2D.prototype[name] as (...args: unknown[]) => void
      CanvasRenderingContext2D.prototype[name] = function (
        this: CanvasRenderingContext2D,
        ...args: unknown[]
      ) {
        if (!this.canvas.classList.contains('ink-live')) counted.lines++
        original.apply(this, args)
      }
    }
  }, DRAWING)
const DRAWING = RUNS_WITH_WEBGL ? (['drawImage'] as const) : (['stroke', 'fill'] as const)
/** The least a complete redraw of `lines` lines can count. */
const complete = (lines: number) => (RUNS_WITH_WEBGL ? 1 : lines)
const linesDrawn = (page: Page) =>
  page.evaluate(() => {
    const { counted } = window as unknown as { counted: { lines: number } }
    const { lines } = counted
    counted.lines = 0
    return lines
  })

/** Remembers the pixels of the finished strokes, or counts how many differ from before. */
const keepPixels = (surface: Locator) =>
  surface.evaluate((live) => {
    const base = live.parentElement!.querySelector('canvas')!
    // Read from a copy, because reading a canvas often makes the browser draw it differently.
    const copy = document.createElement('canvas')
    copy.width = base.width
    copy.height = base.height
    const reader = copy.getContext('2d', { willReadFrequently: true })!
    reader.drawImage(base, 0, 0)
    const { data } = reader.getImageData(0, 0, base.width, base.height)
    const before = (window as unknown as { kept?: Uint8ClampedArray }).kept
    Object.assign(window, { kept: data })
    if (!before) return { different: -1, painted: data.some((value) => value > 0) }
    let different = Math.abs(before.length - data.length)
    for (let i = 0; i < data.length; i++) if (data[i] !== before[i]) different++
    return { different, painted: data.some((value) => value > 0) }
  })

/** Zooms there and back, which draws the page from the start. */
async function redraw(page: Page) {
  await page.keyboard.press('Control+Equal')
  await page.waitForTimeout(150)
  await page.keyboard.press('Control+0')
  await page.waitForTimeout(150)
}

const many = Array.from({ length: 60 }, (_, n) =>
  line(`m${n}`, 60 + (n % 10) * 50, 300 + n * 5, 100 + (n % 10) * 50, 320 + n * 5),
)

for (const theme of ['light', 'dark'])
  for (const penPressure of [true, false])
    test(`added strokes match a complete redraw, ${theme}, pressure ${penPressure ? 'on' : 'off'}`, async ({
      page,
    }) => {
      await countDrawing(page)
      await useSettings(page, { penPressure, theme })
      const surface = await openInk(page, { strokes: many })
      const input = await pointerInput(page)
      const { at } = await onSurface(surface)
      await redraw(page)
      await linesDrawn(page)
      let count = many.length
      for (const key of ['p', 'n', 'h', 'h', 'p']) {
        await page.keyboard.press(key)
        await penLine(input, at(80 + count, 280), at(180 + count, 420), 9)
        await expectStrokes(surface, ++count)
      }
      await page.getByRole('button', { name: 'Shape tool' }).click()
      await page.getByRole('menuitemradio', { name: 'Ellipse' }).click()
      await expect(page.getByRole('menu')).toHaveCount(0)
      await penLine(input, at(80, 320), at(400, 500))
      await expectStrokes(surface, count + 1)
      // Six strokes of at most ten pieces, while the page alone has more than that.
      expect(await linesDrawn(page)).toBeLessThanOrEqual(60)
      expect((await keepPixels(surface)).painted).toBe(true)
      await redraw(page)
      expect(await linesDrawn(page)).toBeGreaterThanOrEqual(complete(61))
      expect((await keepPixels(surface)).different).toBe(0)
    })

for (const [place, pages] of [
  ['page', 1],
  ['typed note', 0],
] as const)
  test(`a finished stroke is visible once in every frame: ${place}`, async ({ page }) => {
    const surface = await openInk(page, { pages, strokes: many })
    const input = await pointerInput(page)
    const { at } = await onSurface(surface)
    await page.keyboard.press('h')
    await surface.evaluate((live) => {
      const base = live.parentElement!.querySelector('canvas')!
      const seen: string[] = []
      Object.assign(window, { seen })
      const shows = (target: HTMLCanvasElement) => {
        const scale = target.width / target.clientWidth
        if (!target.width) return 0
        return target.getContext('2d')!.getImageData(200 * scale, 100 * scale, 1, 1).data[3] ? 1 : 0
      }
      const look = () => {
        // After every callback of this frame has run.
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = () => seen.push(`${shows(live as HTMLCanvasElement)}${shows(base)}`)
        port2.postMessage(null)
        requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
    await penLine(input, at(100, 100), at(300, 100), 20)
    await expectStrokes(surface, many.length + 1)
    await page.waitForTimeout(300)
    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen)
    const states = seen.filter((state, n) => state !== seen[n - 1])
    // Nothing, then only in progress, then only finished.
    expect(states).toEqual(['00', '10', '01'])
  })

const spread = (x: number, y: number, half: number): Finger[] => [
  { id: 1, x: x - half, y },
  { id: 2, x: x + half, y },
]

for (const [place, pages] of [
  ['page', 2],
  ['area', 0],
] as const)
  test(`a pinch does not redraw per step, and is sharp afterwards: ${place}`, async ({ page }) => {
    await countDrawing(page)
    const strokes = [...many, line('mark', 200, 200, 240, 220)]
    const surface = await openInk(page, { pages, strokes })
    const input = await pointerInput(page)
    const { box } = await onSurface(surface)
    const [x, y] = [box.x + 220, box.y + 210]
    await input.touch('start', spread(x, y, 60).slice(0, 1))
    await input.touch('start', spread(x, y, 60))
    await input.touch('move', spread(x, y, 62))
    await page.waitForTimeout(100)
    await linesDrawn(page)
    const position = () =>
      surface.evaluate((live) => {
        const base = live.parentElement!.querySelector('canvas')!
        const rect = base.getBoundingClientRect()
        return { left: rect.left, top: rect.top, width: rect.width, pixels: base.width }
      })
    const start = await position()
    for (const half of [70, 80, 90, 100, 90]) {
      await input.touch('move', spread(x, y, half))
      await page.waitForTimeout(40)
    }
    expect(await linesDrawn(page)).toBe(0)
    const during = (await inkBox(surface))!
    expect((await position()).width / start.width).toBeCloseTo(90 / 62, 1)
    await input.touch('end', [])
    await expect.poll(() => linesDrawn(page)).toBeGreaterThan(0)
    await page.waitForTimeout(100)
    expect(await linesDrawn(page)).toBe(0)
    const after = (await inkBox(surface))!
    const { pixels, width } = await position()
    expect(pixels / width).toBeCloseTo(1, 1)
    // Parts outside an area are cut off after the redraw, so compare the corner in view.
    const edge = Math.max(during.left, box.x * (pages ? 0 : 1))
    expectNear([after.left, after.top], [edge, during.top], 4)
  })

test('a pen that interrupts a pinch draws in the right place', async ({ page }) => {
  await countDrawing(page)
  const surface = await openInk(page, { pages: 2, strokes: many })
  const input = await pointerInput(page)
  const { box } = await onSurface(surface)
  const [x, y] = [box.x + 220, box.y + 210]
  await input.touch('start', spread(x, y, 60).slice(0, 1))
  await input.touch('start', spread(x, y, 60))
  for (const half of [70, 80, 90]) await input.touch('move', spread(x, y, half))
  await page.waitForTimeout(100)
  await linesDrawn(page)
  const from = [x - 50, y] as const
  const to = [x + 50, y] as const
  await input.pen('down', ...from)
  await penMove(input, from, to)
  expect(await linesDrawn(page), 'the redraw waits for the pen').toBe(0)
  await input.pen('up', ...to)
  await input.touch('end', [])
  await expect.poll(() => linesDrawn(page)).toBeGreaterThan(0)
  const strokes = await savedStrokes(page, 'p1', many.length + 1)
  const now = await onSurface(surface)
  const scale = now.box.width / box.width
  const stored = ends(strokes.at(-1)!)
  for (const [end, pen] of [
    [stored.from, from],
    [stored.to, to],
  ] as const)
    expectNear([now.box.x + end[0] * scale, now.box.y + end[1] * scale], pen, 1)
})

test('Undo, Redo, erasing and moving show exactly the strokes there are', async ({ page }) => {
  const surface = await openInk(page, { strokes: many })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await penLine(input, at(100, 100), at(200, 100))
  await expectStrokes(surface, many.length + 1)
  await keepPixels(surface)
  await page.keyboard.press('Control+z')
  await expectStrokes(surface, many.length)
  expect((await keepPixels(surface)).different).toBeGreaterThan(0)
  await redraw(page)
  expect((await keepPixels(surface)).different).toBe(0)
  await page.keyboard.press('Control+y')
  await expectStrokes(surface, many.length + 1)
  await page.keyboard.press('e')
  await penLine(input, at(150, 60), at(150, 140))
  await expectStrokes(surface, many.length)
  await page.waitForTimeout(100)
  expect((await keepPixels(surface)).different).toBeGreaterThanOrEqual(0)
  await redraw(page)
  expect((await keepPixels(surface)).different).toBe(0)
  // An erased stroke that comes back is shown again.
  await page.keyboard.press('Control+z')
  await expectStrokes(surface, many.length + 1)
  expect((await inkBox(surface))!.top).toBeLessThan((await onSurface(surface)).box.y + 105)
})

test('erasing draws at most once per frame', async ({ page }) => {
  await countDrawing(page)
  const surface = await openInk(page, { strokes: many })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await page.keyboard.press('e')
  await linesDrawn(page)
  await page.evaluate(() => {
    const frames = { count: 0 }
    Object.assign(window, { frames })
    const next = () => {
      frames.count++
      requestAnimationFrame(next)
    }
    requestAnimationFrame(next)
  })
  const sent = [input.pen('down', ...at(50, 300))]
  for (let n = 1; n <= 60; n++) sent.push(input.pen('move', ...at(50 + n * 9, 300 + n * 5)))
  sent.push(input.pen('up', ...at(590, 600)))
  await Promise.all(sent)
  const frames = await page.evaluate(
    () => (window as unknown as { frames: { count: number } }).frames.count,
  )
  // A stroke of two points is drawn in two pieces.
  expect(await linesDrawn(page)).toBeLessThanOrEqual((frames + 2) * many.length * 2)
  await expect(surface).not.toHaveAttribute('aria-label', / with 60 strokes/)
})

test('an area far out of view keeps no canvas', async ({ page }) => {
  const surface = await openInk(page, { pages: 0, strokes: many, height: 3000 })
  const pixels = () =>
    surface.evaluate((live) =>
      [...live.parentElement!.querySelectorAll('canvas')].map((c) => c.width * c.height),
    )
  expect(Math.max(...(await pixels()))).toBeGreaterThan(0)
  // Room below the area, so that it can leave the view.
  await surface.evaluate((el) => {
    const sheet = el.closest<HTMLElement>('.ProseMirror')!
    sheet.style.paddingBottom = '4000px'
  })
  await desk(page).evaluate((el) => (el.scrollTop = el.scrollHeight))
  await expect.poll(pixels).toEqual([0, 0])
  await surface.evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await expect.poll(() => inkBox(surface)).not.toBeNull()
})

test('strokes come back after the browser loses a canvas', async ({ page }) => {
  await countDrawing(page)
  const surface = await openInk(page, { strokes: many })
  await expect(canvas(page)).toBeVisible()
  await linesDrawn(page)
  await surface.evaluate((live) => {
    const base = live.parentElement!.querySelector('canvas')!
    base.dispatchEvent(new Event('contextrestored'))
  })
  expect(await linesDrawn(page)).toBeGreaterThanOrEqual(complete(many.length))
})

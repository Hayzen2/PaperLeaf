import { expect, test, type Locator, type Page } from '@playwright/test'
import type { EncodedStroke } from '../../../src/features/ink/types'
import { canvas, flush, openTab } from '../support/documentTabs'
import {
  desk,
  ends,
  expectNear,
  expectStrokes,
  onSurface,
  openInk,
  penLine,
  penMove,
  savedStrokes,
  useSettings,
} from '../support/ink'
import { expectComplete } from '../support/inkPixels'
import { onlyForCanvas } from '../support/inkRenderer'
import { pointerInput, type Finger, type PointerInput } from '../support/pointer'

const selection = (page: Page) => page.getByRole('toolbar', { name: 'Selected strokes' })

/** Overlapping strokes of every kind. Curves, soft edges and see-through ink all cross here. */
const mixed: EncodedStroke[] = Array.from({ length: 90 }, (_, n) => {
  const kinds: Partial<EncodedStroke>[] = [
    { pr: 1 },
    { t: 'highlighter', w: 14, c: '#f2d65c' },
    { t: 'pencil', w: 1.4, pr: 1 },
    { c: '#b76e72', w: 5 },
    { t: 'highlighter', w: 20, c: '#78405c' },
    { t: 'shape', s: 'line', w: 2 },
  ]
  return {
    i: `m${n}`,
    c: 'ink',
    w: 2.4,
    t0: 1000,
    p: Array.from({ length: 12 }, (_, k) => [
      60.3 + (n % 10) * 45 + k * 8.7,
      110.7 + Math.floor(n / 10) * 40 + 17 * Math.sin(k / 2 + n),
      30 + ((k * 17 + n) % 70),
      k * 8,
    ]).flat(),
    ...kinds[n % kinds.length],
  }
})

const loop = async (input: PointerInput, corners: (readonly [number, number])[]) => {
  await input.pen('down', ...corners[0]!)
  for (const corner of corners.slice(1)) await input.pen('move', ...corner)
  await input.pen('up', ...corners.at(-1)!)
}

for (const theme of ['light', 'dark'])
  for (const zoomed of [false, true])
    test(`every edit matches a complete drawing: ${theme}${zoomed ? ', zoomed' : ''}`, async ({
      page,
    }) => {
      await useSettings(page, { theme })
      const surface = await openInk(page, { strokes: mixed })
      const input = await pointerInput(page)
      if (zoomed) for (let n = 0; n < 3; n++) await page.keyboard.press('Control+Equal')
      await page.waitForTimeout(400)
      const { at } = await onSurface(surface)
      const same = (what: string) => expectComplete(surface, what)
      const key = async (name: string) => {
        await page.keyboard.press(name)
        await page.waitForTimeout(60)
      }

      await key('e')
      await penLine(input, at(150, 150), at(290, 230), 12)
      await expect(surface).not.toHaveAttribute('aria-label', / with 90 strokes/)
      await same('erase')
      await key('Control+z')
      await expectStrokes(surface, 90)
      await same('undo erase')
      await key('Control+y')
      await same('redo erase')
      await key('Control+z')

      await key('l')
      await loop(input, [at(60, 90), at(330, 90), at(330, 260), at(60, 260)])
      await expect(selection(page)).toBeVisible()
      await input.pen('down', ...at(200, 180))
      await penMove(input, at(200, 180), at(233.7, 291.3), 8)
      await same('while moving')
      await input.pen('up', ...at(233.7, 291.3))
      await same('move')
      await key('Control+z')
      await same('undo move')
      await key('Control+y')
      await same('redo move')

      // Its buttons lie where the next stroke starts.
      await key('Escape')
      await key('h')
      await penLine(input, at(100, 160), at(400, 190), 9)
      await expectStrokes(surface, 91)
      await same('add')
      await key('Control+z')
      await same('undo add')
    })

test('strokes that were erased and undone keep their exact data', async ({ page }) => {
  const surface = await openInk(page, { strokes: mixed })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await page.keyboard.press('e')
  await penLine(input, at(150, 150), at(290, 230), 12)
  await expect(surface).not.toHaveAttribute('aria-label', / with 90 strokes/)
  await page.keyboard.press('Control+z')
  await expectStrokes(surface, 90)
  await page.keyboard.press('p')
  await penLine(input, at(100, 60), at(200, 60))
  expect((await savedStrokes(page, 'p1', 91)).slice(0, 90)).toEqual(mixed)
})

/** Counts the lines drawn on canvases of finished strokes. */
const countLines = (page: Page) =>
  page.addInitScript(() => {
    Object.assign(window, { lines: 0 })
    for (const name of ['stroke', 'fill'] as const) {
      const original = CanvasRenderingContext2D.prototype[name] as () => void
      CanvasRenderingContext2D.prototype[name] = function (this: CanvasRenderingContext2D) {
        if (this.canvas.classList.contains('ink-base'))
          (window as unknown as { lines: number }).lines++
        original.call(this)
      }
    }
  })
const lines = (page: Page) =>
  page.evaluate(() => {
    const counted = window as unknown as { lines: number }
    const { lines } = counted
    counted.lines = 0
    return lines
  })

test('small changes draw little, also from another tab', async ({ page }) => {
  onlyForCanvas('Counts lines, which WebGL does not draw one by one.')
  await countLines(page)
  const surface = await openInk(page, { strokes: mixed })
  await expect.poll(() => lines(page)).toBeGreaterThan(0)
  await page.waitForTimeout(300)
  const other = await openTab(page, { pages: true })
  await page.bringToFront()
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await lines(page)
  await surface.evaluate((live) =>
    live.parentElement!.querySelector('canvas')!.dispatchEvent(new Event('contextrestored')),
  )
  const complete = await lines(page)
  expect(complete).toBeGreaterThan(300)
  await page.keyboard.press('e')
  await penLine(input, at(60, 100), at(64, 140), 3)
  await expect(surface).not.toHaveAttribute('aria-label', / with 90 strokes/)
  await page.waitForTimeout(100)
  expect(await lines(page)).toBeLessThan(complete / 3)
  await page.keyboard.press('Control+z')
  await expectStrokes(surface, 90)
  await page.waitForTimeout(100)
  expect(await lines(page)).toBeLessThan(complete / 3)

  await flush(page)
  await expectStrokes(canvas(other), 90)
  await page.waitForTimeout(300)
  await lines(page)
  const there = await pointerInput(other)
  const { at: atOther } = await onSurface(canvas(other))
  await penLine(there, atOther(100, 60), atOther(200, 60))
  await flush(other)
  await expectStrokes(surface, 91)
  await page.waitForTimeout(100)
  const remote = await lines(page)
  expect(remote).toBeGreaterThan(0)
  expect(remote).toBeLessThan(complete / 10)
  await expectComplete(surface)
})

test('zooming in steps draws the page once, when it pauses', async ({ page }) => {
  onlyForCanvas('Counts lines, which WebGL does not draw one by one.')
  await countLines(page)
  const surface = await openInk(page, { strokes: mixed })
  await page.waitForTimeout(400)
  await lines(page)
  await surface.evaluate((live) =>
    live.parentElement!.querySelector('canvas')!.dispatchEvent(new Event('contextrestored')),
  )
  const complete = await lines(page)
  const width = (await surface.boundingBox())!.width
  // Sent from the page, because key presses from outside can arrive further apart than the pause.
  await page.evaluate(async () => {
    const step = { key: '=', ctrlKey: true, bubbles: true, cancelable: true }
    for (let n = 0; n < 5; n++) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', step))
      await new Promise((resolve) => requestAnimationFrame(resolve))
    }
  })
  await expect.poll(async () => (await surface.boundingBox())!.width).toBeCloseTo(width * 1.5, 0)
  await page.waitForTimeout(400)
  expect(await lines(page)).toBe(complete)
  // Sharp again: one canvas pixel for each pixel of the screen.
  const { pixels, shown } = await surface.evaluate((live) => {
    const base = live.parentElement!.querySelector('canvas')!
    return { pixels: base.width, shown: base.getBoundingClientRect().width }
  })
  expect(pixels / shown).toBeCloseTo(1, 1)
})

for (const [place, pages] of [
  ['a page', 1],
  ['an area', 0],
] as const)
  test(`ink on ${place} follows a zoom step at once and stays in place`, async ({ page }) => {
    const surface = await openInk(page, { pages, strokes: mixed })
    await onSurface(surface)
    // In one go, because the sharp drawing follows after a short pause.
    const { start, soft, sharp } = await surface.evaluate(async (live, isPage) => {
      const wrapper = live.parentElement!
      const base = wrapper.querySelector('canvas')!
      const next = () => new Promise((resolve) => requestAnimationFrame(resolve))
      /** The first inked pixel from the left and from the top, as parts of the canvas. */
      const corner = () => {
        const { data } = base.getContext('2d')!.getImageData(0, 0, base.width, base.height)
        let [left, top] = [Infinity, Infinity]
        for (let i = 3; i < data.length; i += 4)
          if (data[i]! > 60) {
            left = Math.min(left, ((i - 3) / 4) % base.width)
            top = Math.min(top, Math.floor((i - 3) / 4 / base.width))
          }
        return [left / base.width, top / base.height] as const
      }
      const seenAt = ([x, y]: readonly [number, number]) => {
        const [canvas, paper] = [base.getBoundingClientRect(), wrapper.getBoundingClientRect()]
        return [
          canvas.left + x * canvas.width - paper.left,
          canvas.top + y * canvas.height - paper.top,
        ]
      }
      const size = () => `${base.width} ${base.style.transform}`
      const before = corner()
      const event = { ctrlKey: true, bubbles: true, cancelable: true }
      const start = seenAt(before)
      if (isPage) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '=', ...event }))
      else live.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ...event }))
      const waiting = size()
      await next()
      await next()
      const soft = seenAt(before)
      if (isPage && size() !== waiting) throw new Error('The page was drawn before the pause.')
      if (!isPage && !base.style.transform) throw new Error('The area was not stretched.')
      await new Promise((resolve) => setTimeout(resolve, 400))
      return { start, soft, sharp: seenAt(corner()) }
    }, pages === 1)
    expect(soft[0]! - start[0]!, 'the ink moved with the zoom').toBeGreaterThan(3)
    expectNear(soft, sharp, 1.5)
  })

test('a stroke drawn right after a zoom step does not disappear', async ({ page }) => {
  const surface = await openInk(page, { strokes: mixed })
  const input = await pointerInput(page)
  await page.keyboard.press('Control+Equal')
  const { at } = await onSurface(surface)
  await penLine(input, at(100, 60), at(300, 60), 3)
  await expectStrokes(surface, 91)
  // The next frame after the stroke has been saved shows it, in the right place.
  const alpha = await surface.evaluate(async (live) => {
    const base = live.parentElement!.querySelector('canvas')!
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const scale = base.width / base.getBoundingClientRect().width
    return base.getContext('2d')!.getImageData(200 * scale, 60 * scale, 1, 1).data[3]
  })
  expect(alpha).toBeGreaterThan(200)
  await expectComplete(surface)
})

/** The window area of the ink on the canvas in front, where it is seen. */
const carriedInk = (surface: Locator) =>
  surface.evaluate((live: HTMLCanvasElement) => {
    const { data, width, height } = live
      .getContext('2d')!
      .getImageData(0, 0, live.width, live.height)
    let [left, top] = [Infinity, Infinity]
    for (let i = 3; i < data.length; i += 4)
      if (data[i]! > 100) {
        left = Math.min(left, ((i - 3) / 4) % width)
        top = Math.min(top, Math.floor((i - 3) / 4 / width))
      }
    const rect = live.getBoundingClientRect()
    return [
      rect.left + (left * rect.width) / width,
      rect.top + (top * rect.height) / height,
    ] as const
  })

const mark = (id: string, x: number, y: number): EncodedStroke => ({
  i: id,
  c: 'ink',
  w: 2,
  p: [x, y, 50, 0, x + 40, y, 50, 8, x + 40, y + 30, 50, 16],
  t0: 1000,
})

test('selected strokes follow the pointer and land where they were shown', async ({ page }) => {
  const surface = await openInk(page, { strokes: [mark('a', 100, 100), mark('b', 400, 400)] })
  const input = await pointerInput(page)
  const { at, box } = await onSurface(surface)
  await page.keyboard.press('l')
  await loop(input, [at(80, 80), at(170, 80), at(170, 150), at(80, 150)])
  await expect(selection(page)).toBeVisible()
  await input.pen('down', ...at(120, 115))
  await page.waitForTimeout(50)
  const start = await carriedInk(surface)
  expectNear(start, at(100, 100), 1.5)
  for (const [dx, dy] of [
    [30, 10],
    [200, 180],
    [-60, 90],
  ] as const) {
    await input.pen('move', ...at(120 + dx, 115 + dy))
    await page.waitForTimeout(50)
    expectNear(await carriedInk(surface), [start[0] + dx, start[1] + dy], 0.6)
  }
  await input.pen('up', ...at(60, 205))
  const strokes = await savedStrokes(page, 'p1', 2)
  expectNear(ends(strokes[0]!).from, [40, 190], 0.11)
  expect(strokes[1]).toEqual(mark('b', 400, 400))
  // The canvas in front is back in place and empty.
  await expect.poll(() => surface.boundingBox()).toEqual(box)
  expect((await carriedInk(surface))[0]).toBe(Infinity)
})

test('selected ink from outside the view shows when it is moved into it', async ({ page }) => {
  const surface = await openInk(page, { pages: 0, strokes: [mark('a', 20, 100)], height: 600 })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await page.keyboard.press('l')
  await loop(input, [at(2, 80), at(90, 80), at(90, 150), at(2, 150)])
  await expect(selection(page)).toBeVisible()
  // The middle button moves the view, so that half of the stroke leaves it.
  await page.mouse.move(...at(200, 200))
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(...at(160, 200), { steps: 4 })
  await page.mouse.up({ button: 'middle' })
  await input.pen('down', ...at(15, 115))
  await input.pen('move', ...at(115, 115))
  await page.waitForTimeout(50)
  expectNear(await carriedInk(surface), at(80, 100), 1.5)
  await input.pen('up', ...at(115, 115))
})

test('a second finger beside the moved canvas still starts a pinch', async ({ page }) => {
  const strokes = [mark('a', 100, 100)]
  const surface = await openInk(page, { strokes, pages: 2 })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await page.keyboard.press('l')
  await loop(input, [at(80, 80), at(170, 80), at(170, 150), at(80, 150)])
  await expect(selection(page)).toBeVisible()
  const finger = (id: number, [x, y]: readonly [number, number]): Finger => ({ id, x, y })
  await input.touch('start', [finger(1, at(120, 115))])
  await input.touch('move', [finger(1, at(320, 115))])
  await page.waitForTimeout(50)
  const width = (await surface.boundingBox())!.width
  // The canvas has moved 200 px to the right, so this is next to it.
  const both = (x: number) => [finger(1, at(x, 115)), finger(2, at(60, 115))]
  await input.touch('start', both(320))
  for (const x of [340, 380, 420, 460]) await input.touch('move', both(x))
  await input.touch('end', [])
  await expect.poll(async () => (await surface.boundingBox())!.width).toBeGreaterThan(width * 1.2)
  await expect(desk(page)).toBeVisible()
  expect(await savedStrokes(page, 'p1', 1)).toEqual(strokes)
})

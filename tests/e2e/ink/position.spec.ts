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
  savedStrokes,
} from '../support/ink'
import { pointerInput, storedStrokes, type PointerInput } from '../support/pointer'

/** Draws a line, checks that its ink is where the pen was, and takes it back. */
async function expectInkUnderPen(
  page: Page,
  input: PointerInput,
  surface: Locator,
  { x, y, name }: { x: number; y: number; name: string },
) {
  const { at } = await onSurface(surface)
  const from = at(x, y)
  const to = at(x + 80, y + 40)
  await penLine(input, from, to, 8)
  await expectStrokes(surface, 1)
  const ink = await inkBox(surface)
  expect(ink, name).not.toBeNull()
  // The line is as thick on every side, so the middle of its box is the middle of the pen's way.
  const middle = [(ink!.left + ink!.right) / 2, (ink!.top + ink!.bottom) / 2]
  const expected = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]
  for (const n of [0, 1])
    expect(Math.abs(middle[n]! - expected[n]!), `${name}: ${middle} near ${expected}`).toBeLessThan(
      1.01,
    )
  await page.keyboard.press('Control+z')
  await expectStrokes(surface, 0)
}

async function setZoom(page: Page, percent: number) {
  await page.keyboard.press('Control+0')
  const steps = Math.round((percent - 100) / 10)
  for (let n = 0; n < Math.abs(steps); n++)
    await page.keyboard.press(steps > 0 ? 'Control+Equal' : 'Control+Minus')
  await page.waitForTimeout(100)
}

for (const width of [1280, 600])
  test(`pages at every zoom, window ${width} px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    const surface = await openInk(page)
    const input = await pointerInput(page)
    for (const zoom of [50, 100, 150, 200]) {
      await setZoom(page, zoom)
      await desk(page).evaluate((el) => el.scrollTo(0, 0))
      const { box } = await onSurface(surface)
      const x = Math.max(60, 60 - box.x)
      await expectInkUnderPen(page, input, surface, { x, y: 120, name: `zoom ${zoom}` })
    }
  })

for (const zoom of [50, 100, 150, 200])
  test(`areas in a document at ${zoom}%`, async ({ page }) => {
    const surface = await openInk(page, { pages: 0 })
    const input = await pointerInput(page)
    await setZoom(page, zoom)
    await surface.evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await expectInkUnderPen(page, input, surface, { x: 100, y: 60, name: 'area 100' })
    const tools = page.getByRole('toolbar', { name: 'Handwriting tools' })
    for (const [button, clicks, name] of [
      ['Zoom out', 5, '50'],
      ['Zoom in', 9, '300'],
    ] as const) {
      await tools.getByRole('button', { name: 'Reset handwriting zoom' }).click()
      for (let n = 0; n < clicks; n++)
        await tools.getByRole('button', { name: button, exact: true }).click()
      await expect(tools.getByText(`${name}%`)).toBeVisible()
      await expectInkUnderPen(page, input, surface, { x: 100, y: 60, name: `area ${name}` })
      const { at } = await onSurface(surface)
      await page.mouse.move(...at(100, 60))
      await page.mouse.down({ button: 'middle' })
      await page.mouse.move(...at(70, 80), { steps: 3 })
      await page.mouse.up({ button: 'middle' })
      await expectInkUnderPen(page, input, surface, { x: 100, y: 60, name: `area ${name}, moved` })
    }
  })

test('panning an area in a zoomed document follows the pointer', async ({ page }) => {
  const surface = await openInk(page, { pages: 0, strokes: [line('a', 60, 60, 100, 80)] })
  await setZoom(page, 150)
  await surface.evaluate((el) => el.scrollIntoView({ block: 'start' }))
  const before = (await inkBox(surface))!
  const { at } = await onSurface(surface)
  await page.mouse.move(...at(200, 200))
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(...at(260, 230), { steps: 4 })
  await page.mouse.up({ button: 'middle' })
  const after = (await inkBox(surface))!
  expectNear([after.left, after.top], [before.left + 60, before.top + 30], 1.6)
})

for (const ratio of [1, 2, 3])
  test.describe(`at pixel ratio ${ratio}`, () => {
    test.use({ deviceScaleFactor: ratio })
    test('after scrolling and turning the screen', async ({ page }) => {
      await page.setViewportSize({ width: 768, height: 1024 })
      const surface = await openInk(page, { pages: 2 })
      const input = await pointerInput(page)
      await desk(page).evaluate((el) => (el.scrollTop = 333))
      await expectInkUnderPen(page, input, surface, { x: 100, y: 500, name: 'portrait' })
      await page.setViewportSize({ width: 1024, height: 768 })
      await page.waitForTimeout(200)
      await expectInkUnderPen(page, input, surface, { x: 150, y: 520, name: 'landscape' })
      const next = canvas(page, 2)
      await desk(page).evaluate((el) => (el.scrollTop = el.scrollHeight))
      await expectInkUnderPen(page, input, next, { x: 100, y: 700, name: 'second page' })
    })
  })

test('the page is sharp after the pixel ratio changes', async ({ page }) => {
  const surface = await openInk(page, { strokes: [line('a', 100, 100, 200, 100)] })
  const pixels = () =>
    surface.evaluate((el) => {
      const base = el.parentElement!.querySelector('canvas')!
      return base.width / base.getBoundingClientRect().width
    })
  expect(await pixels()).toBeCloseTo(1, 1)
  const session = await page.context().newCDPSession(page)
  // The size changes too, because the simulation sends no event for the ratio alone.
  for (const [width, deviceScaleFactor] of [
    [1270, 2],
    [1260, 1.5],
  ] as const) {
    await session.send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 720,
      deviceScaleFactor,
      mobile: false,
    })
    await expect.poll(pixels).toBeCloseTo(deviceScaleFactor, 1)
    expect(await inkBox(surface)).not.toBeNull()
  }
})

test('strokes keep their coordinates after zoom, paper size and spacing changes', async ({
  page,
}) => {
  const strokes = [line('a', 100, 100, 200, 140)]
  const surface = await openInk(page, { strokes })
  await setZoom(page, 150)
  await page.getByRole('button', { name: 'Page settings' }).click()
  await page.getByRole('radio', { name: 'Wide' }).click()
  await page.getByRole('combobox', { name: 'Paper size' }).click()
  await page.getByRole('option', { name: /A5/ }).click()
  await expect(page.getByRole('option')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await setZoom(page, 100)
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await penLine(input, at(100, 200), at(200, 200))
  const stored = await savedStrokes(page, 'p1', 2)
  expect(stored[0]).toEqual(strokes[0])
  const { box } = await onSurface(surface)
  const ink = (await inkBox(surface))!
  // The first stroke starts where it was, and the new one is under the pen.
  expectNear([ink.left - box.x, ink.top - box.y], [100, 100], 2.5)
  expectNear(ends(stored[1]!).from, [100, 200])
})

test('pages show the same strokes after leaving the view', async ({ page }) => {
  const strokes = [line('a', 100, 100, 200, 140), line('b', 300, 200, 500, 240)]
  const surface = await openInk(page, { pages: 6, strokes })
  const before = await inkBox(surface)
  await desk(page).evaluate((el) => (el.scrollTop = el.scrollHeight))
  await expect(surface).toHaveCount(0)
  await desk(page).evaluate((el) => (el.scrollTop = 0))
  await expectStrokes(surface, 2)
  await expect.poll(() => inkBox(surface)).toEqual(before)
  expect(await storedStrokes(page, 'p1')).toEqual(strokes)
})

test('a stroke right after zooming stays under the pen, before the size change is reported', async ({
  page,
}) => {
  // A busy browser reports the new size of an area late. Here it waits until the pen has lifted.
  await page.addInitScript(() => {
    const waiting: (() => void)[] = []
    const Original = window.ResizeObserver
    const state = Object.assign(window, { holdSizes: false, reportSizes })
    function reportSizes() {
      state.holdSizes = false
      for (const report of waiting.splice(0)) report()
    }
    window.ResizeObserver = class extends Original {
      constructor(callback: ResizeObserverCallback) {
        super((entries, observer) => {
          if (state.holdSizes) waiting.push(() => callback(entries, observer))
          else callback(entries, observer)
        })
      }
    }
  })
  const surface = await openInk(page, { pages: 0 })
  const input = await pointerInput(page)
  await page.evaluate(() => Object.assign(window, { holdSizes: true }))
  await setZoom(page, 200)
  await surface.evaluate((el) => el.scrollIntoView({ block: 'start' }))
  const { at } = await onSurface(surface)
  const [from, to] = [at(100, 60), at(180, 100)]
  await penLine(input, from, to, 8)
  await expectStrokes(surface, 1)
  await page.evaluate(() => (window as unknown as { reportSizes(): void }).reportSizes())
  await expect
    .poll(async () => {
      const ink = (await inkBox(surface))!
      return Math.abs((ink.left + ink.right) / 2 - (from[0] + to[0]) / 2)
    })
    .toBeLessThan(1.01)
})

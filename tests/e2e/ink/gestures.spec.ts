import { expect, test, type Page } from '@playwright/test'
import { canvas } from '../support/documentTabs'
import {
  desk,
  ends,
  expectNear,
  expectStrokes,
  onSurface,
  openInk,
  penLine,
  savedStrokes,
  scrollTop,
  useSettings,
} from '../support/ink'
import { pointerInput, type Finger, type PointerInput } from '../support/pointer'

/** Puts two fingers down one after the other and moves them in steps. */
async function twoFingers(input: PointerInput, from: Finger[], to: Finger[], steps = 8) {
  await input.touch('start', from.slice(0, 1))
  await input.touch('start', from)
  for (let i = 1; i <= steps; i++)
    await input.touch(
      'move',
      from.map((finger, n) => ({
        id: finger.id,
        x: finger.x + ((to[n]!.x - finger.x) * i) / steps,
        y: finger.y + ((to[n]!.y - finger.y) * i) / steps,
      })),
    )
}
/** The app draws in the next frame, which can come late on a busy computer. */
async function settled(page: Page) {
  await page.waitForTimeout(100)
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
}

for (const stylusOnly of [false, true])
  test(`two fingers scroll the page, stylus-only ${stylusOnly ? 'on' : 'off'}`, async ({
    page,
  }) => {
    await useSettings(page, { stylusOnly })
    const surface = await openInk(page, { pages: 3 })
    const input = await pointerInput(page)
    const { finger } = await onSurface(surface)
    await twoFingers(
      input,
      [finger(1, 200, 500), finger(2, 300, 500)],
      [finger(1, 200, 180), finger(2, 300, 180)],
    )
    await input.touch('end', [])
    await settled(page)
    expect(Math.abs((await scrollTop(page)) - 320)).toBeLessThanOrEqual(2)
    await expectStrokes(surface, 0)
  })

test('a pinch works across two pages', async ({ page }) => {
  const surface = await openInk(page, { pages: 3 })
  await desk(page).evaluate((el) => (el.scrollTop = 800))
  const input = await pointerInput(page)
  const { box, finger } = await onSurface(surface)
  const next = await onSurface(canvas(page, 2))
  await twoFingers(
    input,
    [finger(1, 400, 1060), next.finger(2, 400, 60)],
    [finger(1, 400, 960), next.finger(2, 400, 160)],
  )
  await input.touch('end', [])
  await settled(page)
  const zoomed = await desk(page).locator('section.ink-page').first().boundingBox()
  expect(zoomed!.width / box.width).toBeGreaterThan(1.5)
  await savedStrokes(page, 'p1', 0)
  await savedStrokes(page, 'p2', 0)
})

test('pinch keeps the paper between the fingers', async ({ page }) => {
  const surface = await openInk(page, { pages: 3 })
  await desk(page).evaluate((el) => (el.scrollTop = 500))
  const input = await pointerInput(page)
  const start = await onSurface(surface)
  const middle = { x: start.box.x + start.box.width / 2, y: 450 }
  const spread = (half: number) => [
    { id: 1, x: middle.x - half, y: middle.y },
    { id: 2, x: middle.x + half, y: middle.y },
  ]
  const paper = (box: { y: number; height: number }) => (middle.y - box.y) / box.height
  const before = paper(start.box)
  await input.touch('start', spread(100).slice(0, 1))
  await input.touch('start', spread(100))
  for (const half of [110, 130, 150, 120, 90, 80]) {
    await input.touch('move', spread(half))
    await settled(page)
    const box = (await surface.boundingBox())!
    expect(Math.abs(paper(box) - before) * box.height, `half ${half}`).toBeLessThanOrEqual(8)
    expect(Math.abs(box.width / start.box.width - half / 100)).toBeLessThan(0.02)
  }
  await input.touch('end', [])
})

test('a third finger leaves no mark, and one finger draws after the pinch', async ({ page }) => {
  const surface = await openInk(page)
  const input = await pointerInput(page)
  const { box, finger } = await onSurface(surface)
  const three = (x: number) => [finger(1, 200, 400), finger(2, 300, 400), finger(3, x, 200)]
  await input.touch('start', three(100).slice(0, 1))
  await input.touch('start', three(100).slice(0, 2))
  await input.touch('start', three(100))
  await input.touch('move', three(160))
  // The first finger lifts, and the other two still do nothing.
  await input.touch('end', three(160).slice(1))
  await input.touch('move', [finger(2, 340, 440), finger(3, 200, 240)])
  await input.touch('end', [])
  await settled(page)
  await expectStrokes(surface, 0)
  const now = await onSurface(surface)
  await input.touch('start', [now.finger(1, 200, 400)])
  await input.touch('move', [now.finger(1, 300, 400)])
  await input.touch('end', [])
  const [stroke] = await savedStrokes(page, 'p1', 1)
  // The pinch may have zoomed the page.
  const scale = box.width / now.box.width
  expectNear(ends(stroke!).to, [300 * scale, 400 * scale])
})

test('one finger after a hidden tab is not a pinch', async ({ page }) => {
  const surface = await openInk(page)
  const input = await pointerInput(page)
  const { finger } = await onSurface(surface)
  await input.touch('start', [finger(1, 100, 300)])
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  })
  await expectStrokes(surface, 1)
  // The browser still reports the first finger, whose end never reached the app.
  await input.touch('start', [finger(1, 100, 300), finger(2, 100, 100)])
  await input.touch('move', [finger(1, 100, 300), finger(2, 200, 100)])
  await input.touch('end', [])
  const strokes = await savedStrokes(page, 'p1', 2)
  expectNear(ends(strokes[1]!).from, [100, 100])
  expectNear(ends(strokes[1]!).to, [200, 100])
})

test('a zoomed handwriting area pans with two fingers', async ({ page }) => {
  const surface = await openInk(page, { pages: 0 })
  const input = await pointerInput(page)
  const { at, finger } = await onSurface(surface)
  await twoFingers(
    input,
    [finger(1, 250, 300), finger(2, 350, 300)],
    [finger(1, 200, 300), finger(2, 400, 300)],
  )
  await input.touch('end', [])
  await settled(page)
  const top = await scrollTop(page)
  await penLine(input, at(300, 300), at(340, 300))
  const [before] = await savedStrokes(page, 'note', 1)
  // The area grew around the fingers, so the paper between them did not move.
  expectNear(ends(before!).from, [300, 300], 2)
  expectNear(ends(before!).to, [320, 300], 2)
  await twoFingers(
    input,
    [finger(1, 250, 300), finger(2, 350, 300)],
    [finger(1, 290, 240), finger(2, 390, 240)],
  )
  await input.touch('end', [])
  await settled(page)
  expect(await scrollTop(page)).toBe(top)
  await penLine(input, at(300, 300), at(340, 300))
  const strokes = await savedStrokes(page, 'note', 2)
  expectNear(ends(strokes[1]!).from, [280, 330], 2)
})

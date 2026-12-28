import { expect, test, type Locator, type Page } from '@playwright/test'
import type { EncodedStroke } from '../../../src/features/ink/types'
import { canvas, openTab } from '../support/documentTabs'
import {
  expectStrokes,
  onSurface,
  openInk,
  penLine,
  penMove,
  savedStrokes,
  useSettings,
} from '../support/ink'
import { changeSince, expectComplete, keepPicture } from '../support/inkPixels'
import {
  changeContext,
  drawnBy,
  expectWebgl,
  useWebgl,
  waitForFailedStart,
  webglSurfaces,
  type WebglOptions,
} from '../support/inkRenderer'
import { pointerInput, type PointerInput } from '../support/pointer'

// The experimental renderer is off by default. These tests turn it on and take it away again.

/** Positions are stored like this, so ink with other ones would change when it is moved. */
const stored = (value: number) => Math.round(value * 10) / 10

/** Crossing strokes of every tool. */
const strokes: EncodedStroke[] = Array.from({ length: 60 }, (_, n) => {
  const kinds: Partial<EncodedStroke>[] = [
    { pr: 1 },
    { t: 'highlighter', w: 14, c: '#f2d65c' },
    { t: 'pencil', w: 1.4, pr: 1 },
    { c: '#b76e72', w: 5 },
    { t: 'highlighter', w: 20, c: '#78405c' },
    { t: 'shape', s: 'line', w: 2 },
  ]
  return {
    i: `s${n}`,
    c: 'ink',
    w: 2.4,
    t0: 1000,
    p: Array.from({ length: 12 }, (_, k) => [
      stored(60.3 + (n % 10) * 45 + k * 8.7),
      stored(130.7 + Math.floor(n / 10) * 40 + 17 * Math.sin(k / 2 + n)),
      30 + ((k * 17 + n) % 70),
      k * 8,
    ]).flat(),
    ...kinds[n % kinds.length],
  }
})
const COUNT = strokes.length

async function open(page: Page, options?: WebglOptions, pages = 1) {
  await useWebgl(page, options)
  const surface = await openInk(page, { strokes, pages })
  const input = await pointerInput(page)
  return { surface, input, ...(await onSurface(surface)) }
}
type Opened = Awaited<ReturnType<typeof open>>

async function select(page: Page, input: PointerInput, at: Opened['at']) {
  await page.keyboard.press('l')
  await input.pen('down', ...at(55, 95))
  for (const [x, y] of [
    [330, 95],
    [330, 260],
    [55, 260],
  ] as const)
    await input.pen('move', ...at(x, y))
  await input.pen('up', ...at(55, 260))
  await expect(page.getByRole('toolbar', { name: 'Selected strokes' })).toBeVisible()
}

/** Ink must never disappear, not even for one frame. Watches how much of it there is. */
async function watchInk(surface: Locator) {
  await surface.evaluate((live) => {
    const base = live.parentElement!.querySelector('canvas')!
    const copy = document.createElement('canvas')
    const seen: number[] = []
    Object.assign(window, { seen })
    const look = () => {
      copy.width = 128
      copy.height = 128
      const context = copy.getContext('2d', { willReadFrequently: true })!
      context.drawImage(base, 0, 0, 128, 128)
      const { data } = context.getImageData(0, 0, 128, 128)
      let ink = 0
      for (let i = 3; i < data.length; i += 4) ink += data[i]!
      seen.push(ink)
      requestAnimationFrame(look)
    }
    look()
  })
  return async () => {
    const seen = await surface.evaluate(() => (window as unknown as { seen: number[] }).seen)
    expect(seen.length).toBeGreaterThan(3)
    return Math.min(...seen) / seen[0]!
  }
}

test('is off unless it is turned on', async ({ page }) => {
  await useWebgl(page)
  await page.addInitScript(() => localStorage.removeItem('paperleaf.experimental.inkRenderer'))
  await openInk(page, { strokes })
  // Longer than the app waits before it starts WebGL.
  await page.waitForTimeout(2500)
  expect((await webglSurfaces(page)).made).toBe(0)
  const { tiles, lines } = await drawnBy(page)
  expect(tiles).toBe(0)
  expect(lines).toBeGreaterThan(0)
})

for (const theme of ['light', 'dark'])
  test(`every edit is exact at once, without Canvas 2D: ${theme}`, async ({ page }) => {
    await useSettings(page, { theme })
    const { surface, input, at } = await open(page)
    await expectWebgl(page)
    await page.waitForTimeout(200)
    await drawnBy(page)
    const same = async (what: string) => {
      await expectComplete(surface, what)
      const { tiles, lines } = await drawnBy(page)
      expect(tiles, what).toBeGreaterThan(0)
      expect(lines, what).toBe(0)
    }
    await page.keyboard.press('e')
    await penLine(input, at(150, 150), at(290, 230), 12)
    await expect(surface).not.toHaveAttribute('aria-label', / with 60 strokes/)
    await same('erase')
    await page.keyboard.press('Control+z')
    await expectStrokes(surface, COUNT)
    await same('undo erase')

    await select(page, input, at)
    await input.pen('down', ...at(200, 180))
    await penMove(input, at(200, 180), at(233.7, 291.3), 8)
    await same('while moving')
    await input.pen('up', ...at(233.7, 291.3))
    await same('move')
    await page.keyboard.press('Control+z')
    await same('undo move')

    await page.keyboard.press('Escape')
    await page.keyboard.press('h')
    await penLine(input, at(100, 160), at(400, 190), 9)
    await expectStrokes(surface, COUNT + 1)
    await same('add')
    expect((await savedStrokes(page, 'p1', COUNT + 1)).slice(0, COUNT)).toEqual(strokes)
  })

for (const [name, steps, limit] of [
  ['normal size', 0, 90],
  // Many lines are thinner than a pixel here, and Canvas 2D breaks some of them up.
  ['50%', 5, 160],
] as const)
  test(`ink looks almost the same as with Canvas 2D: ${name}`, async ({ page }) => {
    const { surface } = await open(page)
    await expectWebgl(page)
    const width = (await surface.boundingBox())!.width
    for (let n = 0; n < steps; n++) await page.keyboard.press('Control+Minus')
    if (steps) {
      await expect.poll(async () => (await surface.boundingBox())!.width).toBeLessThan(width * 0.6)
      await page.waitForTimeout(300)
    }
    await keepPicture(surface, 'webgl')
    await drawnBy(page)
    await changeContext(page, 'loseContext')
    await expect.poll(async () => (await drawnBy(page)).lines).toBeGreaterThan(0)
    const { largest, inkRatio } = await changeSince(surface, 'webgl')
    // Only soft edges differ. A missing stroke or a wrong color changes values by far more.
    expect(largest).toBeGreaterThan(0)
    expect(largest).toBeLessThan(limit)
    // Ink that is all a little too dark or too thin shows here. Without a graphics card the browser
    // itself draws thin lines paler, so only a run with `--headed` notices small mistakes.
    const headed = test.info().project.use.headless === false
    expect(Math.abs(inkRatio - 1)).toBeLessThan(headed ? 0.004 : 0.04)
  })

test('a stroke shows while it is written and hardly changes when the pen lifts', async ({
  page,
}) => {
  const { surface, input, at } = await open(page)
  await expectWebgl(page)
  await page.keyboard.press('p')
  await input.pen('down', ...at(80, 500))
  for (let n = 1; n <= 75; n++)
    await input.pen('move', ...at(80 + n * 4, 500 + 20 * Math.sin(n / 6)))
  await page.waitForTimeout(50)
  const right = await surface.evaluate((live: HTMLCanvasElement) => {
    const { data, width } = live.getContext('2d')!.getImageData(0, 0, live.width, live.height)
    let right = 0
    for (let i = 3; i < data.length; i += 4)
      if (data[i]! > 100) right = Math.max(right, ((i - 3) / 4) % width)
    return (right * live.clientWidth) / width
  })
  expect(right, 'the newest part is on the canvas').toBeGreaterThan(370)
  await keepPicture(surface, 'writing')
  await input.pen('up', ...at(380, 500 + 20 * Math.sin(75 / 6)))
  await expectStrokes(surface, COUNT + 1)
  const { largest, inkRatio } = await changeSince(surface, 'writing')
  expect(largest).toBeLessThan(96)
  expect(inkRatio).toBeCloseTo(1, 2)
})

test('dragged ink does not change when it is put down', async ({ page }) => {
  // One tool only, because a selection in front covers ink that it goes below afterwards.
  await useWebgl(page)
  const pens = strokes.map((stroke) => ({ ...stroke, t: undefined, s: undefined, c: 'ink' }))
  const surface = await openInk(page, { strokes: pens })
  await expectWebgl(page)
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await select(page, input, at)
  await input.pen('down', ...at(200, 180))
  await penMove(input, at(200, 180), at(240, 420), 6)
  await page.waitForTimeout(50)
  await keepPicture(surface, 'dragged')
  await input.pen('up', ...at(240, 420))
  await page.waitForTimeout(50)
  expect((await changeSince(surface, 'dragged')).largest).toBeLessThanOrEqual(4)
})

for (const offers of ['nothing', 'only slow webgl', 'broken shaders'] as const)
  test(`Canvas 2D draws everything if the browser offers ${offers}`, async ({ page }) => {
    const { surface, input, at } = await open(page, { offers })
    await waitForFailedStart(page)
    await penLine(input, at(100, 60), at(300, 60))
    await expectStrokes(surface, COUNT + 1)
    await expectComplete(surface)
    const { tiles, lines } = await drawnBy(page)
    expect(tiles).toBe(0)
    expect(lines).toBeGreaterThan(0)
    expect((await savedStrokes(page, 'p1', COUNT + 1)).slice(0, COUNT)).toEqual(strokes)
  })

for (const action of ['writing', 'erasing', 'moving'] as const)
  test(`losing the graphics context while ${action} loses no ink`, async ({ page }) => {
    const { surface, input, at } = await open(page)
    await expectWebgl(page)
    const leastInk = await watchInk(surface)
    if (action === 'moving') await select(page, input, at)
    else await page.keyboard.press(action === 'writing' ? 'p' : 'e')
    const [from, to] = [at(150, 180), at(300, 300)]
    await input.pen('down', ...from)
    await penMove(input, from, to, 4)
    await changeContext(page, 'loseContext')
    await penMove(input, to, at(310, 320), 4)
    await input.pen('up', ...at(310, 320))
    await page.waitForTimeout(200)
    await expectComplete(surface, 'after the loss')
    expect((await drawnBy(page)).lines).toBeGreaterThan(0)
    // Moved strokes are on the canvas in front, and erased ones are gone on purpose.
    expect(await leastInk()).toBeGreaterThan(action === 'writing' ? 0.98 : 0.5)

    await changeContext(page, 'restoreContext')
    await expectWebgl(page)
    await expectComplete(surface, 'after it is back')
    await page.keyboard.press('Control+z')
    await expectStrokes(surface, COUNT)
    await expectComplete(surface, 'undo')
    // Saved only now, so that the undone change was a real one.
    await page.keyboard.press('Escape')
    await page.keyboard.press('p')
    await penLine(input, at(100, 60), at(300, 60))
    expect((await savedStrokes(page, 'p1', COUNT + 1)).slice(0, COUNT)).toEqual(strokes)
  })

test('one surface serves all pages, and is given back when no ink is open', async ({ page }) => {
  test.slow()
  const { surface } = await open(page, {}, 6)
  await expectWebgl(page)
  const desk = page.locator('[data-scroll-root]:visible')
  await desk.evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await expect(surface, 'the first page is no longer drawn').toHaveCount(0)
  await drawnBy(page)
  await desk.evaluate((el) => el.scrollTo(0, 0))
  await expectWebgl(page)
  const tabs = page.getByRole('tab')
  for (let n = 0; n < 3; n++) {
    await tabs.nth(1).click()
    await expect(surface).toBeHidden()
    await tabs.nth(0).click()
    await expect(canvas(page)).toBeVisible()
    await expectWebgl(page)
  }
  expect(await webglSurfaces(page)).toEqual({ made: 1, live: 1, pixels: 1024 * 1024 })
  await page
    .getByRole('button', { name: /^Close/ })
    .first()
    .click()
  await expect
    .poll(() => webglSurfaces(page), { timeout: 20_000 })
    .toMatchObject({ live: 0, pixels: 1 })
})

for (const back of ['while hidden', 'after returning'] as const)
  test(`a context lost with another document open, and back ${back}, loses no ink`, async ({
    page,
  }) => {
    const { surface } = await open(page)
    await expectWebgl(page)
    const tabs = page.getByRole('tab')
    await tabs.nth(1).click()
    await expect(surface).toBeHidden()
    await changeContext(page, 'loseContext')
    await page.waitForTimeout(100)
    if (back === 'while hidden') await changeContext(page, 'restoreContext')
    await page.waitForTimeout(300)
    await tabs.nth(0).click()
    await expect(canvas(page)).toBeVisible()
    await expectStrokes(surface, COUNT)
    await expectComplete(surface, 'after returning')
    if (back === 'after returning') await changeContext(page, 'restoreContext')
    await expectWebgl(page)
    await expectComplete(surface, 'after it is back')
    expect(await savedStrokes(page, 'p1', COUNT)).toEqual(strokes)
  })

test('a context that is lost again and again is given up, with all ink', async ({ page }) => {
  const { surface, input, at } = await open(page)
  for (let n = 0; n < 3; n++) {
    await expectWebgl(page)
    await changeContext(page, 'loseContext')
    await expect.poll(async () => (await drawnBy(page)).lines).toBeGreaterThan(0)
    await expectComplete(surface, `loss ${n + 1}`)
    if (n < 2) await changeContext(page, 'restoreContext')
  }
  expect(await webglSurfaces(page)).toEqual({ made: 1, live: 0, pixels: 1 })
  await penLine(input, at(100, 60), at(300, 60))
  await expectStrokes(surface, COUNT + 1)
  await expectComplete(surface)
  expect((await drawnBy(page)).tiles).toBe(0)
  expect((await savedStrokes(page, 'p1', COUNT + 1)).slice(0, COUNT)).toEqual(strokes)
})

test('a stroke from another tab is exact', async ({ page }) => {
  const { surface } = await open(page)
  await expectWebgl(page)
  const other = await openTab(page, { pages: true })
  const there = await pointerInput(other)
  const { at } = await onSurface(canvas(other))
  await penLine(there, at(70, 100), at(300, 250), 6)
  await savedStrokes(other, 'p1', COUNT + 1)
  await expectStrokes(surface, COUNT + 1)
  await page.bringToFront()
  await expectComplete(surface)
})

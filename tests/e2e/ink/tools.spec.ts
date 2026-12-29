import { expect, test, type Locator } from '@playwright/test'
import {
  expectNear,
  expectStrokes,
  inkBox,
  line,
  onSurface,
  openInk,
  penLine,
  savedStrokes,
  useSettings,
} from '../support/ink'
import { pointerInput, storedStrokes } from '../support/pointer'

/** Opacity of the finished strokes at a position of the page, from 0 to 1. */
const opacityAt = (surface: Locator, x: number, y: number) =>
  surface.evaluate(
    (live, { x, y }) => {
      const base = live.parentElement!.querySelector('canvas')!
      const scale = base.width / base.clientWidth
      const { data } = base.getContext('2d')!.getImageData(x * scale, y * scale, 1, 1)
      return data[3]! / 255
    },
    { x, y },
  )

for (const penPressure of [true, false])
  test(`a still press leaves a visible dot, pressure ${penPressure ? 'on' : 'off'}`, async ({
    page,
  }) => {
    await useSettings(page, { penPressure })
    const surface = await openInk(page)
    const input = await pointerInput(page)
    const { at } = await onSurface(surface)
    let count = 0
    for (const [key, opacity] of [
      ['p', 1],
      // A pencil dot is smaller than a pixel, so it is fainter than a pencil line.
      ['n', 0.5],
      ['h', 0.32],
    ] as const) {
      await page.keyboard.press(key)
      const x = 100 + count * 100
      await input.pen('down', ...at(x, 100), { pressure: 1 })
      for (let n = 0; n < 3; n++) await input.pen('move', ...at(x, 100), { pressure: 1 })
      await input.pen('up', ...at(x, 100))
      await expectStrokes(surface, ++count)
      expect(Math.abs((await opacityAt(surface, x, 100)) - opacity), key).toBeLessThan(0.3)
      expect(await opacityAt(surface, x + 30, 100), key).toBe(0)
    }
  })

test('light pressure draws a thin line, also after saving', async ({ page }) => {
  const surface = await openInk(page)
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  const height = async () => {
    const box = (await inkBox(surface))!
    return box.bottom - box.top
  }
  await input.pen('down', ...at(100, 100), { pressure: 0.004 })
  for (let n = 1; n <= 5; n++)
    await input.pen('move', ...at(100 + n * 20, 100), { pressure: 0.004 })
  await input.pen('up', ...at(200, 100))
  const [stroke] = await savedStrokes(page, 'p1', 1)
  expect(stroke!.p[2]).toBe(1)
  expect(await height()).toBeLessThanOrEqual(2)
})

test('a fast eraser removes every stroke it crosses and keeps the paper', async ({ page }) => {
  const strokes = Array.from({ length: 16 }, (_, n) =>
    line(`s${n}`, 100 + n * 20, 100, 100 + n * 20, 200),
  )
  const surface = await openInk(page, { strokes })
  const paper = page.locator('section.ink-page svg.ink-paper')
  const before = await paper.innerHTML()
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await page.keyboard.press('e')
  await penLine(input, at(80, 150), at(420, 150), 2)
  await savedStrokes(page, 'p1', 0)
  expect(await inkBox(surface)).toBeNull()
  expect(await paper.innerHTML()).toBe(before)
})

test('a fast, wide eraser leaves no gaps in an enlarged area', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('paperleaf.ink', JSON.stringify({ widths: { eraser: 60 } }))
  })
  const strokes = Array.from({ length: 40 }, (_, n) =>
    line(`s${n}`, 20 + n * 4, 20, 20 + n * 4, 90),
  )
  const surface = await openInk(page, { pages: 0, strokes })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await page.mouse.move(...at(100, 100))
  await page.keyboard.down('Control')
  for (let n = 0; n < 13; n++) await page.mouse.wheel(0, -100)
  await page.keyboard.up('Control')
  await expect(page.locator('.ink-zoom')).toHaveText('300%')
  await page.keyboard.press('e')
  await penLine(input, at(40, 150), at(560, 150), 2)
  await savedStrokes(page, 'note', 0)
})

test('a highlighter lets the ink below show through', async ({ page }) => {
  const surface = await openInk(page, { strokes: [line('a', 100, 100, 300, 100)] })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await page.keyboard.press('h')
  await penLine(input, at(200, 60), at(200, 140))
  await expectStrokes(surface, 2)
  expect(await opacityAt(surface, 200, 80)).toBeCloseTo(0.32, 1)
  expect(await opacityAt(surface, 200, 100)).toBeGreaterThan(0.9)
})

test('every shape is drawn and stored', async ({ page }) => {
  const surface = await openInk(page)
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  for (const [n, [name, kind]] of [
    ['Line', 'line'],
    ['Arrow', 'arrow'],
    ['Rectangle', 'rect'],
    ['Ellipse', 'ellipse'],
  ].entries()) {
    await page.getByRole('button', { name: 'Shape tool' }).click()
    await page.getByRole('menuitemradio', { name }).click()
    await expect(page.getByRole('menu')).toHaveCount(0)
    await penLine(input, at(100, 100 + n * 100), at(200, 160 + n * 100))
    const strokes = await savedStrokes(page, 'p1', n + 1)
    expect(strokes[n]).toMatchObject({ t: 'shape', s: kind })
  }
  const { box } = await onSurface(surface)
  const ink = (await inkBox(surface))!
  expectNear([ink.left - box.x, ink.right - box.x], [100, 200], 3)
  expectNear([ink.top - box.y, ink.bottom - box.y], [100, 460], 3)
})

test('a lasso selects, moves and Undo returns the strokes', async ({ page }) => {
  const strokes = [line('a', 100, 80, 200, 120), line('b', 100, 300, 200, 300)]
  const surface = await openInk(page, { strokes })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await page.keyboard.press('l')
  await input.pen('down', ...at(80, 60))
  for (const to of [at(220, 60), at(220, 140), at(80, 140)]) await input.pen('move', ...to)
  await input.pen('up', ...at(80, 140))
  await expect(page.getByRole('toolbar', { name: 'Selected strokes' })).toBeVisible()
  await penLine(input, at(150, 100), at(190, 160))
  const moved = await savedStrokes(page, 'p1', 2)
  expect(moved[0]).toEqual({ ...strokes[0], p: [140, 140, 50, 0, 240, 180, 50, 16] })
  expect(moved[1]).toEqual(strokes[1])
  await page.keyboard.press('Control+z')
  await savedStrokes(page, 'p1', 2)
  await expect.poll(() => storedStrokes(page, 'p1')).toEqual(strokes)
})

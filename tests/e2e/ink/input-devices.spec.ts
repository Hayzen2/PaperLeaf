import { expect, test } from '@playwright/test'
import { canvas, flush, seedDocument } from '../support/documentTabs'
import {
  desk,
  ends,
  expectNear,
  expectStrokes,
  line,
  onSurface,
  openInk,
  penLine,
  penMove,
  savedStrokes,
  scrollTop,
  useSettings,
} from '../support/ink'
import { pointerInput, storedStrokes } from '../support/pointer'

test('mouse, pen and touch each draw one stroke', async ({ page }) => {
  await seedDocument(page, 1)
  const input = await pointerInput(page)
  const box = (await canvas(page).boundingBox())!
  const at = (x: number, y: number) => [box.x + x, box.y + y] as const

  await page.mouse.move(...at(100, 150))
  await page.mouse.down()
  await page.mouse.move(...at(200, 170), { steps: 5 })
  await page.mouse.up()

  await input.pen('down', ...at(100, 250), { pressure: 0.3 })
  for (let i = 1; i <= 5; i++)
    await input.pen('move', ...at(100 + i * 20, 250 + i * 4), { pressure: 0.3 + i * 0.1 })
  await input.pen('up', ...at(200, 270))

  const finger = (x: number, y: number) => ({ id: 1, x: box.x + x, y: box.y + y })
  await input.touch('start', [finger(100, 350)])
  for (let i = 1; i <= 5; i++) await input.touch('move', [finger(100 + i * 20, 350 + i * 4)])
  await input.touch('end', [])

  await expect(canvas(page)).toHaveAttribute('aria-label', /with 3 strokes/)
  await flush(page)
  await expect.poll(async () => (await storedStrokes(page, 'p1')).length).toBe(3)

  const strokes = await storedStrokes(page, 'p1')
  for (const [index, y] of [150, 250, 350].entries()) {
    const points = strokes[index]!.p
    for (const [actual, expected] of [
      [points[0]!, 100],
      [points[1]!, y],
      [points.at(-4)!, 200],
      [points.at(-3)!, y + 20],
    ] as const)
      expect(Math.abs(actual - expected), `stroke ${index + 1}`).toBeLessThanOrEqual(1)
  }
  // Pressure is every third of four numbers per point.
  const pressures = (index: number) => strokes[index]!.p.filter((_, i) => i % 4 === 2)
  expect(new Set(pressures(0))).toEqual(new Set([50]))
  expect(pressures(1)[0]).toBe(30)
  expect(pressures(1).at(-1)).toBe(80)
})

test('stylus-only: one finger scrolls and leaves no mark', async ({ page }) => {
  await useSettings(page, { stylusOnly: true })
  await seedDocument(page, 2)
  const input = await pointerInput(page)
  const box = (await canvas(page).boundingBox())!
  const finger = (y: number) => ({ id: 1, x: box.x + 200, y })
  const start = box.y + 400

  expect(await scrollTop(page)).toBe(0)
  await input.touch('start', [finger(start)])
  for (let moved = 20; moved <= 200; moved += 20) await input.touch('move', [finger(start - moved)])
  await input.touch('end', [])

  await expect.poll(async () => Math.abs((await scrollTop(page)) - 200)).toBeLessThanOrEqual(2)
  await expect(canvas(page)).toHaveAttribute('aria-label', /with 0 strokes/)

  // A pen still draws. Its saved stroke also shows that touch stored nothing before it.
  const page1 = (await canvas(page).boundingBox())!
  await input.pen('down', page1.x + 100, page1.y + 400)
  await input.pen('move', page1.x + 200, page1.y + 400)
  await input.pen('up', page1.x + 200, page1.y + 400)
  await expect(canvas(page)).toHaveAttribute('aria-label', /with 1 stroke\b/)
  await flush(page)
  await expect.poll(async () => (await storedStrokes(page, 'p1')).length).toBe(1)
})

for (const stylusOnly of [false, true])
  test(`a palm does not change a pen stroke, stylus-only ${stylusOnly ? 'on' : 'off'}`, async ({
    page,
  }) => {
    await useSettings(page, { stylusOnly })
    const surface = await openInk(page, { pages: 2 })
    const input = await pointerInput(page)
    const { at, finger } = await onSurface(surface)
    let count = 0
    for (const contacts of [1, 2])
      for (const when of ['before', 'during'] as const) {
        const y = 60 + count * 40
        const palm = (shift: number) =>
          [finger(1, 400, 500 - shift), finger(2, 460, 480 - shift)].slice(0, contacts)
        const land = async () => {
          await input.touch('start', palm(0).slice(0, 1))
          if (contacts > 1) await input.touch('start', palm(0))
        }
        if (when === 'before') await land()
        const top = await scrollTop(page)
        await input.pen('down', ...at(100, y))
        await penMove(input, at(100, y), at(150, y))
        if (when === 'during') await land()
        await input.touch('move', palm(60))
        await penMove(input, at(150, y), at(200, y))
        await input.touch('end', [])
        await input.pen('up', ...at(200, y))
        const strokes = await savedStrokes(page, 'p1', ++count)
        expectNear(ends(strokes.at(-1)!).from, [100, y])
        expectNear(ends(strokes.at(-1)!).to, [200, y])
        expect(await scrollTop(page), `${contacts} ${when}`).toBe(top)
      }
  })

test('a palm on the next page does not hide or lose the stroke', async ({ page }) => {
  const surface = await openInk(page, { pages: 2 })
  await desk(page).evaluate((el) => (el.scrollTop = 700))
  const input = await pointerInput(page)
  const first = await onSurface(surface)
  const next = await onSurface(canvas(page, 2))
  await input.pen('down', ...first.at(100, 900))
  await penMove(input, first.at(100, 900), first.at(150, 900))
  await input.touch('start', [next.finger(1, 300, 60)])
  await input.touch('move', [next.finger(1, 330, 60)])
  await penMove(input, first.at(150, 900), first.at(200, 900))
  expect(await surface.evaluate((el: HTMLCanvasElement) => el.width)).toBeGreaterThan(0)
  await input.touch('end', [])
  await input.pen('up', ...first.at(200, 900))
  const [stroke] = await savedStrokes(page, 'p1', 1)
  expectNear(ends(stroke!).to, [200, 900])
  await expectStrokes(canvas(page, 2), 0)
})

test('a palm that stays down does not block the next stroke', async ({ page }) => {
  const surface = await openInk(page)
  const input = await pointerInput(page)
  const { at, finger } = await onSurface(surface)
  await input.pen('down', ...at(100, 100))
  await input.touch('start', [finger(1, 400, 400)])
  await penMove(input, at(100, 100), at(200, 100))
  await input.pen('up', ...at(200, 100))
  await input.touch('move', [finger(1, 430, 400)])
  await penLine(input, at(100, 150), at(200, 150))
  await input.touch('end', [])
  const strokes = await savedStrokes(page, 'p1', 2)
  expectNear(ends(strokes[1]!).from, [100, 150])
  expectNear(ends(strokes[1]!).to, [200, 150])
})

test('a finished touch stroke stays when the pen arrives', async ({ page }) => {
  const surface = await openInk(page)
  const input = await pointerInput(page)
  const { at, finger } = await onSurface(surface)
  await input.touch('start', [finger(1, 100, 100)])
  await input.touch('move', [finger(1, 150, 100)])
  await input.touch('end', [])
  await penLine(input, at(100, 150), at(200, 150))
  await savedStrokes(page, 'p1', 2)
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await expectStrokes(surface, 0)
})

for (const kind of ['draw', 'erase', 'move', 'pan', 'pinch'] as const)
  test(`a pen interrupts touch on another page: ${kind}`, async ({ page }) => {
    await useSettings(page, { stylusOnly: kind === 'pan' })
    const surface = await openInk(page, { pages: 2, strokes: [line('a', 100, 880, 200, 920)] })
    await desk(page).evaluate((el) => (el.scrollTop = 700))
    const input = await pointerInput(page)
    const { at, finger } = await onSurface(surface)
    if (kind === 'erase') await page.keyboard.press('e')
    if (kind === 'move') {
      await page.keyboard.press('l')
      await input.pen('down', ...at(80, 860))
      for (const to of [at(220, 860), at(220, 940), at(80, 940)]) await input.pen('move', ...to)
      await input.pen('up', ...at(80, 940))
      await expect(page.getByRole('toolbar', { name: 'Selected strokes' })).toBeVisible()
    }
    await input.touch('start', [finger(1, 150, 900)])
    if (kind === 'pinch') await input.touch('start', [finger(1, 150, 900), finger(2, 250, 900)])
    else await input.touch('move', [finger(1, 160, 890)])
    // The tool in use stays; the next action uses the new one.
    await page.keyboard.press('p')
    const next = await onSurface(canvas(page, 2))
    await penLine(input, next.at(100, 40), next.at(200, 40))
    await input.touch('end', [])
    const [stroke] = await savedStrokes(page, 'p2', 1)
    expectNear(ends(stroke!).from, [100, 40])
    expectNear(ends(stroke!).to, [200, 40])
    expect(await storedStrokes(page, 'p1')).toEqual([line('a', 100, 880, 200, 920)])
    await expectStrokes(surface, 1)
  })

test('hover, other buttons and barrel contact leave no mark', async ({ page }) => {
  const surface = await openInk(page)
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await input.pen('hover', ...at(100, 100))
  await input.pen('hover', ...at(200, 100))
  for (const button of ['right', 'middle'] as const) {
    await page.mouse.move(...at(100, 200))
    await page.mouse.down({ button })
    await page.mouse.move(...at(200, 200), { steps: 4 })
    await page.mouse.up({ button })
  }
  await input.pen('down', ...at(100, 300), { button: 'barrel' })
  await input.pen('move', ...at(200, 300))
  await input.pen('up', ...at(200, 300))
  await expectStrokes(surface, 0)
  await page.mouse.click(...at(300, 300))
  await savedStrokes(page, 'p1', 1)
})

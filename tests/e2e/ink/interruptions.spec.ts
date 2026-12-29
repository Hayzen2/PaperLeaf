import { expect, test, type Locator, type Page } from '@playwright/test'
import { canvas, saved, storedRows } from '../support/documentTabs'
import {
  area,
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

const undoButton = (page: Page) =>
  page
    .getByRole('toolbar', { name: 'Handwriting tools' })
    .getByRole('button', { name: 'Undo', exact: true })

const revision = async (page: Page) =>
  (await storedRows(page)).find((row) => row.id === 'p1')?.rev?.n

/** Takes the pointer away, as the system does. The protocol cannot cancel a pen. */
const loseCapture = (surface: Locator) =>
  surface.evaluate((el) => {
    for (let id = 0; id < 100; id++) if (el.hasPointerCapture(id)) el.releasePointerCapture(id)
  })

test('a cancelled touch leaves no mark', async ({ page }) => {
  const surface = await openInk(page)
  const input = await pointerInput(page)
  const { finger } = await onSurface(surface)
  await input.touch('start', [finger(1, 100, 100)])
  await input.touch('move', [finger(1, 200, 100)])
  await input.touch('cancel', [])
  await expectStrokes(surface, 0)
  await expect(undoButton(page)).toBeDisabled()
})

test('a cancelled pen keeps the stroke', async ({ page }) => {
  const surface = await openInk(page)
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await input.pen('down', ...at(100, 100))
  await penMove(input, at(100, 100), at(200, 100))
  await loseCapture(surface)
  // The browser reports the loss together with the next event of the pointer.
  await input.pen('move', ...at(210, 100))
  await expectStrokes(surface, 1)
  await penMove(input, at(200, 100), at(300, 100))
  await input.pen('up', ...at(300, 100))
  const [stroke] = await savedStrokes(page, 'p1', 1)
  expectNear(ends(stroke!).to, [200, 100])
})

for (const kind of ['erase', 'move', 'shape'] as const)
  test(`a cancelled action changes nothing: ${kind}`, async ({ page }) => {
    const strokes = [line('a', 100, 80, 200, 120), line('b', 100, 160, 200, 160)]
    const surface = await openInk(page, { strokes })
    const input = await pointerInput(page)
    const { at, finger } = await onSurface(surface)
    const selection = page.getByRole('toolbar', { name: 'Selected strokes' })
    if (kind === 'erase') await page.keyboard.press('e')
    if (kind === 'shape') await page.getByRole('button', { name: 'Shape tool' }).click()
    if (kind === 'shape') await page.keyboard.press('Escape')
    if (kind === 'move') {
      await page.keyboard.press('l')
      await input.pen('down', ...at(80, 60))
      for (const to of [at(220, 60), at(220, 140), at(80, 140)]) await input.pen('move', ...to)
      await input.pen('up', ...at(80, 140))
      await expect(selection).toBeVisible()
    }
    const before = await revision(page)
    await input.touch('start', [finger(1, 150, 100)])
    await input.touch('move', [finger(1, 150, 130)])
    await input.touch('move', [finger(1, 150, 160)])
    await input.touch('cancel', [])
    await expectStrokes(surface, 2)
    await saved(page)
    await expect(undoButton(page)).toBeDisabled()
    if (kind === 'move') await expect(selection).toBeVisible()
    // Longer than the autosave delay.
    await page.waitForTimeout(900)
    expect(await revision(page)).toBe(before)
    expect(await storedStrokes(page, 'p1')).toEqual(strokes)
  })

test('changing tool during an action affects the next one', async ({ page }) => {
  const surface = await openInk(page, { strokes: [line('a', 100, 200, 300, 200)] })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await input.pen('down', ...at(200, 100))
  await penMove(input, at(200, 100), at(200, 150))
  await page.keyboard.press('e')
  await penMove(input, at(200, 150), at(200, 250))
  await input.pen('up', ...at(200, 250))
  const strokes = await savedStrokes(page, 'p1', 2)
  expectNear(ends(strokes[1]!).to, [200, 250])
  await penLine(input, at(120, 180), at(120, 220))
  await savedStrokes(page, 'p1', 1)
})

test('leaving the canvas continues the stroke, and lifting outside ends it', async ({ page }) => {
  const surface = await openInk(page)
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await input.pen('down', ...at(100, 100))
  await penMove(input, at(100, 100), at(-60, 100))
  await penMove(input, at(-60, 100), at(100, 140))
  await penMove(input, at(100, 140), at(-60, 140))
  await input.pen('up', ...at(-60, 140))
  await input.pen('hover', ...at(200, 200))
  await input.pen('hover', ...at(300, 200))
  const [stroke] = await savedStrokes(page, 'p1', 1)
  expectNear(ends(stroke!).to, [-60, 140])
})

test('20 strokes without a pause are all stored in order', async ({ page }) => {
  const surface = await openInk(page)
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  const sent: Promise<void>[] = []
  for (let n = 0; n < 20; n++) {
    const y = 40 + n * 20
    sent.push(input.pen('down', ...at(100, y)), input.pen('move', ...at(140, y)))
    sent.push(input.pen('move', ...at(180, y)), input.pen('up', ...at(180, y)))
  }
  await Promise.all(sent)
  const strokes = await savedStrokes(page, 'p1', 20)
  expect(strokes.map((stroke) => Math.round(stroke.p[1]!))).toEqual(
    Array.from({ length: 20 }, (_, n) => 40 + n * 20),
  )
  for (let left = 19; left >= 0; left--) {
    await page.keyboard.press('Control+z')
    await expectStrokes(surface, left)
  }
  await expect(undoButton(page)).toBeDisabled()
})

test('a stroke is kept when its page leaves the view', async ({ page }) => {
  const surface = await openInk(page, { pages: 6 })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await input.pen('down', ...at(100, 100))
  await penMove(input, at(100, 100), at(200, 100))
  await desk(page).evaluate((el) => (el.scrollTop = el.scrollHeight))
  await expect(surface).toHaveCount(0)
  await input.pen('up', ...at(200, 100))
  await savedStrokes(page, 'p1', 1)
  await desk(page).evaluate((el) => (el.scrollTop = 0))
  await expectStrokes(surface, 1)
  await penLine(input, at(100, 150), at(200, 150))
  await savedStrokes(page, 'p1', 2)
})

for (const pages of [1, 0])
  for (const action of ['switched', 'closed'] as const)
    test(`a stroke is kept when its tab is ${action}: ${pages ? 'handwritten' : 'typed'} note`, async ({
      page,
    }) => {
      const surface = await openInk(page, { pages })
      const id = pages ? 'p1' : 'note'
      const input = await pointerInput(page)
      const { at } = await onSurface(surface)
      await input.pen('down', ...at(100, 100))
      await penMove(input, at(100, 100), at(200, 100))
      const tab = page.locator('[role="tab"][data-tab-id="note"]')
      if (action === 'switched') await page.keyboard.press('Control+Tab')
      else await tab.locator('.tab-close').evaluate((el: HTMLElement) => el.click())
      await expect(surface).toBeHidden()
      await input.pen('up', ...at(200, 100))
      const [stroke] = await savedStrokes(page, id, 1)
      expectNear(ends(stroke!).to, [200, 100])

      if (action === 'switched') await tab.click()
      else await page.getByRole('treeitem', { name: /^Shared,/ }).click()
      if (!pages) await page.getByRole('radio', { name: 'Handwriting' }).click()
      await expectStrokes(surface, 1)
      await surface.evaluate((el) => el.scrollIntoView({ block: 'start' }))
      const again = await onSurface(surface)
      await penLine(input, again.at(100, 150), again.at(200, 150))
      await savedStrokes(page, id, 2)
    })

test('a stroke is kept when handwriting mode is turned off', async ({ page }) => {
  const surface = await openInk(page, { pages: 0 })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await input.pen('down', ...at(100, 100))
  await penMove(input, at(100, 100), at(200, 100))
  await page.keyboard.press('Control+Alt+h')
  await input.pen('up', ...at(200, 100))
  await savedStrokes(page, 'note', 1)
  await page.keyboard.press('Control+Alt+h')
  await penLine(input, at(100, 150), at(200, 150))
  await savedStrokes(page, 'note', 2)
})

test('a stroke is journaled when the browser tab is hidden', async ({ page }) => {
  const surface = await openInk(page)
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await input.pen('down', ...at(100, 100))
  await penMove(input, at(100, 100), at(200, 100))
  // Read in the same task as the event, before the save can reach IndexedDB.
  const journal = await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    Object.defineProperty(document, 'hidden', { value: false, configurable: true })
    return Object.entries(localStorage)
      .filter(([key]) => key.endsWith('.p1'))
      .map(([, value]) => value)
      .join('')
  })
  expect(journal).toContain('"p":[')
  await penMove(input, at(200, 100), at(300, 100))
  await input.pen('up', ...at(300, 100))
  await penLine(input, at(100, 150), at(200, 150))
  const strokes = await savedStrokes(page, 'p1', 2)
  expectNear(ends(strokes[0]!).to, [200, 100])
})

test('after an interrupted eraser, strokes are back, Undo works and hovering changes nothing', async ({
  page,
}) => {
  const surface = await openInk(page, { pages: 6 })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await penLine(input, at(100, 100), at(200, 100))
  await expectStrokes(surface, 1)
  await page.keyboard.press('e')
  await input.pen('down', ...at(150, 80))
  await penMove(input, at(150, 80), at(150, 120))
  await desk(page).evaluate((el) => (el.scrollTop = el.scrollHeight))
  await expect(surface).toHaveCount(0)
  await input.pen('up', ...at(150, 120))
  await desk(page).evaluate((el) => (el.scrollTop = 0))
  await expectStrokes(surface, 1)
  await input.pen('hover', ...at(100, 100))
  await input.pen('hover', ...at(200, 100))
  await expectStrokes(surface, 1)
  await page.keyboard.press('Control+z')
  await expectStrokes(surface, 0)
  expect(await scrollTop(page)).toBe(0)
})

test('Space is released when the window loses focus', async ({ page }) => {
  await openInk(page, { pages: 0 })
  const input = await pointerInput(page)
  const { at } = await onSurface(area(page))
  await page.locator('body').evaluate(() => (document.activeElement as HTMLElement)?.blur())
  await page.keyboard.down(' ')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await penLine(input, at(100, 100), at(200, 100))
  await page.keyboard.up(' ')
  await expectStrokes(area(page), 1)
})

test('writing without a pause is covered by the recovery journal', async ({ page }) => {
  // The longest delay in the settings, so that a stall of the computer is not a pause in writing.
  await useSettings(page, { autosaveDelayMs: 3000 })
  await openInk(page)
  const input = await pointerInput(page)
  const { at } = await onSurface(canvas(page))
  let written = 0
  const start = Date.now()
  // Shorter pauses than autosave waits for, and longer than the journal takes to start.
  while (Date.now() - start < 6500) {
    const y = 40 + (written % 20) * 20
    await penLine(input, at(100, y), at(200, y))
    written++
    await page.waitForTimeout(200)
  }
  const journal = await page.evaluate(() =>
    Object.entries(localStorage)
      .filter(([key]) => key.endsWith('.p1'))
      .map(([, value]) => value)
      .join(''),
  )
  expect(await storedStrokes(page, 'p1'), 'autosave is still waiting').toHaveLength(0)
  // The journal is at most five seconds old.
  expect(journal.match(/"i":"/g)!.length).toBeGreaterThan(written / 2)
  await expect.poll(async () => (await storedStrokes(page, 'p1')).length).toBe(written)
})

import { expect, test, type Page } from '@playwright/test'
import { canvas, editor } from '../support/documentTabs'
import { desk, expectStrokes, inkBox, onSurface, openInk, penLine, scrollTop } from '../support/ink'
import { pointerInput } from '../support/pointer'

const tools = (page: Page) => page.getByRole('toolbar', { name: 'Handwriting tools' })
const noFocus = (page: Page) =>
  page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())

/**
 * A typed note with a tall area, so that the page can scroll. Space scrolls whatever was pressed
 * last, so the stroke is drawn here.
 */
async function openArea(page: Page) {
  const surface = await openInk(page, { pages: 0, height: 1500 })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await noFocus(page)
  await penLine(input, at(200, 200), at(260, 220))
  await expectStrokes(surface, 1)
  await input.pen('hover', ...at(300, 300))
  const left = async () => Math.round((await inkBox(surface))!.left)
  return { surface, input, at, left }
}

/** Holds Space long enough for the browser to repeat the key and to scroll smoothly. */
async function holdSpace(page: Page) {
  for (let n = 0; n < 4; n++) await page.keyboard.down(' ')
  await page.waitForTimeout(400)
}

test('Space pans an area without scrolling the page, and then draws again', async ({ page }) => {
  const { surface, input, at, left } = await openArea(page)
  const top = await scrollTop(page)
  const before = await left()
  await holdSpace(page)
  await penLine(input, at(300, 300), at(350, 330))
  await page.waitForTimeout(100)
  expect(await left()).toBe(before + 50)
  expect(await scrollTop(page)).toBe(top)
  await expectStrokes(surface, 1)

  await page.keyboard.up(' ')
  await penLine(input, at(300, 300), at(350, 330))
  await expectStrokes(surface, 2)
  expect(await left()).toBe(before + 50)
})

test('Space scrolls as usual when the pointer is not over an area', async ({ page }) => {
  const { input } = await openArea(page)
  const top = await scrollTop(page)
  const { x, y } = (await desk(page).boundingBox())!
  await input.pen('hover', x + 6, y + 200)
  await desk(page).click({ position: { x: 6, y: 200 } })
  await noFocus(page)
  await page.keyboard.press(' ')
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(top)
})

test('Space scrolls handwritten pages as usual', async ({ page }) => {
  const surface = await openInk(page, { pages: 3 })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await penLine(input, at(100, 100), at(200, 100))
  await expectStrokes(canvas(page), 1)
  await noFocus(page)
  await page.keyboard.press(' ')
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(0)
})

test('a Space that panned does not press the focused button', async ({ page }) => {
  const { surface, input, at, left } = await openArea(page)
  const eraser = tools(page).getByRole('button', { name: 'Eraser', exact: true })
  await eraser.focus()
  const before = await left()
  await page.keyboard.down(' ')
  await penLine(input, at(300, 300), at(350, 330))
  await page.keyboard.up(' ')
  await page.waitForTimeout(100)
  expect(await left()).toBe(before + 50)
  await expect(eraser).toHaveAttribute('aria-pressed', 'false')
  // On its own, Space still works the button.
  await page.keyboard.press(' ')
  await expect(eraser).toHaveAttribute('aria-pressed', 'true')
  await expectStrokes(surface, 1)
})

test('Space in text and dialogs keeps its meaning over an area', async ({ page }) => {
  const { surface, input, at, left } = await openArea(page)
  const before = await left()
  await editor(page).evaluate((el) => {
    el.focus()
    getSelection()!.selectAllChildren(el.lastElementChild!)
  })
  await page.keyboard.type('a b')
  await expect(editor(page).locator('p').last()).toHaveText('a b')
  await page.keyboard.down(' ')
  // Typing scrolls to the text, and the lower part of the area is still in view.
  const view = (await desk(page).boundingBox())!
  const [x, y] = [view.x + view.width / 2, view.y + 120]
  await penLine(input, [x, y], [x + 50, y + 30])
  await page.keyboard.up(' ')
  await expectStrokes(surface, 2)

  await noFocus(page)
  await page.keyboard.press('Control+k')
  const search = page.getByPlaceholder(/^Search documents, #tags/)
  await expect(search).toBeFocused()
  await page.keyboard.type('x y')
  await expect(search).toHaveValue('x y')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await noFocus(page)
  await input.pen('hover', ...at(300, 300))
  expect(await left()).toBe(before)
})

test('losing the window focus ends a pan and forgets Space', async ({ page }) => {
  const { surface, input, at, left } = await openArea(page)
  const before = await left()
  await page.keyboard.down(' ')
  await input.pen('down', ...at(300, 300))
  await input.pen('move', ...at(330, 300))
  await page.waitForTimeout(100)
  expect(await left()).toBe(before + 30)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await input.pen('move', ...at(400, 300))
  await input.pen('up', ...at(400, 300))
  await page.waitForTimeout(100)
  expect(await left()).toBe(before + 30)
  // The key was released in another window, so its end was never reported here.
  await penLine(input, at(300, 300), at(350, 330))
  await expectStrokes(surface, 2)
  await page.keyboard.up(' ')
})

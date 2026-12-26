import { expect, test, type Page } from '@playwright/test'
import { flush, saved, title } from '../support/documentTabs'
import { treeRow } from '../support/library'
import {
  expectStrokes,
  line,
  onSurface,
  openInk,
  penLine,
  penMove,
  useSettings,
} from '../support/ink'
import { pointerInput, storedStrokes } from '../support/pointer'

const selection = (page: Page) => page.getByRole('toolbar', { name: 'Selected strokes' })
const tools = (page: Page) => page.getByRole('toolbar', { name: 'Handwriting tools' })

test('keys in text fields and dialogs do not touch selected strokes', async ({ page }) => {
  const strokes = [line('a', 100, 80, 200, 120)]
  const surface = await openInk(page, { strokes })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await page.keyboard.press('l')
  await input.pen('down', ...at(80, 60))
  for (const to of [at(220, 60), at(220, 140), at(80, 140)]) await input.pen('move', ...to)
  await input.pen('up', ...at(80, 140))
  await expect(selection(page)).toBeVisible()

  const unchanged = async () => {
    await expectStrokes(surface, 1)
    await expect(selection(page)).toBeVisible()
  }

  // Search.
  await page.keyboard.press('Control+k')
  const search = page.getByRole('dialog', { name: 'Search and commands' }).getByRole('textbox')
  await search.fill('abc')
  await search.press('Backspace')
  await expect(search).toHaveValue('ab')
  await search.press('ArrowLeft')
  await search.press('Delete')
  await expect(search).toHaveValue('a')
  await search.press('Escape')
  await expect(search).toHaveCount(0)
  await unchanged()

  // Renaming in the library.
  await treeRow(page, 'Other').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /Rename/ }).click()
  const name = page.getByRole('tree').getByRole('textbox')
  await name.press('End')
  await name.press('Backspace')
  await expect(name).toHaveValue('Othe')
  await name.press('Escape')
  await expect(name).toHaveCount(0)
  await unchanged()

  // A dialog in which a button has the focus.
  await page.keyboard.press('Control+Comma')
  const settings = page.getByRole('dialog', { name: /Settings/ })
  await expect(settings).toBeVisible()
  await settings.getByRole('button').first().focus()
  await page.keyboard.press('Delete')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Escape')
  await expect(settings).toHaveCount(0)
  await unchanged()

  // The keys still work on the page itself.
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur())
  await page.keyboard.press('Escape')
  await expect(selection(page)).toHaveCount(0)
  await flush(page)
  await saved(page)
  expect(await storedStrokes(page, 'p1')).toEqual(strokes)
})

test('Delete removes selected strokes on the current page', async ({ page }) => {
  const surface = await openInk(page, { strokes: [line('a', 100, 80, 200, 120)] })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await page.keyboard.press('l')
  await input.pen('down', ...at(80, 60))
  for (const to of [at(220, 60), at(220, 140), at(80, 140)]) await input.pen('move', ...to)
  await input.pen('up', ...at(80, 140))
  await expect(selection(page)).toBeVisible()
  await page.keyboard.press('Delete')
  await expectStrokes(surface, 0)
})

test('keys in the title of a typed note do not touch selected strokes', async ({ page }) => {
  const surface = await openInk(page, { pages: 0, strokes: [line('a', 100, 80, 200, 120)] })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await page.keyboard.press('l')
  await input.pen('down', ...at(80, 60))
  for (const to of [at(220, 60), at(220, 140), at(80, 140)]) await input.pen('move', ...to)
  await input.pen('up', ...at(80, 140))
  await expect(selection(page)).toBeVisible()
  await title(page).fill('Name')
  await title(page).press('Backspace')
  await expect(title(page)).toHaveValue('Nam')
  await title(page).press('Delete')
  await title(page).press('Escape')
  await expectStrokes(surface, 1)
  await expect(selection(page)).toBeVisible()
})

test('one Ctrl + wheel step zooms a page once', async ({ page }) => {
  const surface = await openInk(page)
  const { box, at } = await onSurface(surface)
  await page.mouse.move(...at(200, 200))
  const zoom = async () => (await surface.boundingBox())!.width / box.width
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -100)
  await expect.poll(zoom).toBeCloseTo(1.1, 2)
  await page.mouse.wheel(0, 100)
  await expect.poll(zoom).toBeCloseTo(1, 2)
  await page.keyboard.up('Control')
})

test('Ctrl + wheel over an area zooms only the area', async ({ page }) => {
  const surface = await openInk(page, { pages: 0 })
  const { box, at } = await onSurface(surface)
  await page.mouse.move(...at(200, 200))
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -100)
  await page.keyboard.up('Control')
  await expect(page.locator('.ink-zoom')).toHaveText('110%')
  expect(await surface.boundingBox()).toEqual(box)
})

for (const width of [320, 768, 1280])
  for (const theme of ['light', 'dark'])
    test(`stylus-only is visible in the toolbar at ${width} px, ${theme}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await useSettings(page, { theme })
      await openInk(page)
      const button = tools(page).getByRole('button', { name: 'Stylus only', exact: true })
      for (const dock of ['Bottom', 'Left', 'Right', 'Top']) {
        await tools(page).getByRole('button', { name: 'Dock handwriting toolbar' }).click()
        await page.getByRole('menuitemradio', { name: dock }).click()
        await expect(page.getByRole('menu')).toHaveCount(0)
        await button.scrollIntoViewIfNeeded()
        await expect(button).toBeInViewport({ ratio: 0.9 })
        await expect(button).toHaveAttribute('aria-pressed', 'false')
        await button.focus()
        await page.keyboard.press('Space')
        await expect(button).toHaveAttribute('aria-pressed', 'true')
        await page.keyboard.press('Enter')
        await expect(button).toHaveAttribute('aria-pressed', 'false')
      }
      await expect(tools(page).getByRole('button', { name: 'Pen', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
    })

test('the toolbar button and the switch show the same setting', async ({ page }) => {
  await openInk(page)
  await tools(page).getByRole('button', { name: 'Stylus only', exact: true }).click()
  await tools(page).getByRole('button', { name: 'Colour and stroke width' }).click()
  await expect(page.getByRole('switch', { name: 'Stylus only' })).toBeChecked()
})

for (const dock of ['top', 'bottom', 'left', 'right'])
  test(`the toolbar does not move during an action: ${dock}`, async ({ page }) => {
    await useSettings(page, { inkToolbarDock: dock })
    const surface = await openInk(page, { pages: 2 })
    const input = await pointerInput(page)
    const { at, finger } = await onSurface(surface)
    const before = await tools(page).boundingBox()
    const still = async () => expect(await tools(page).boundingBox()).toEqual(before)
    await input.pen('down', ...at(200, 200))
    await still()
    await penMove(input, at(200, 200), at(300, 200))
    await still()
    await input.pen('up', ...at(300, 200))
    await expectStrokes(surface, 1)
    await still()
    await input.touch('start', [finger(1, 200, 300)])
    await input.touch('start', [finger(1, 200, 300), finger(2, 300, 300)])
    await input.touch('move', [finger(1, 180, 300), finger(2, 320, 300)])
    await still()
    await input.touch('end', [])
    await still()
    await page.keyboard.press('e')
    await penLine(input, at(200, 180), at(200, 220))
    await still()
  })

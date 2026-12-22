import { expect, type Locator, type Page } from '@playwright/test'
import { test } from '@playwright/test'
import { createNote, openApp } from '../support/app'

/** Undo groups edits made within 500 ms; pause so each step is its own. */
const settle = (page: Page) => page.waitForTimeout(600)

async function drawLine(page: Page, canvas: Locator, y: number) {
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + 40, box.y + y)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + 40 + i * 20, box.y + y + (i % 2) * 6)
  await page.mouse.up()
}

test('handwriting paper: ruled default, switching keeps strokes, erasing keeps guidelines, Ctrl+Z/Y', async ({
  page,
}) => {
  await openApp(page)
  await createNote(page)
  await page.getByRole('radio', { name: 'Handwriting' }).click()
  await page.getByRole('button', { name: 'New handwriting area' }).click()

  const surface = page.locator('.ink-surface').first()
  await expect(surface).toHaveAttribute('data-paper', 'ruled')
  await expect(surface.locator('svg.ink-paper')).toBeVisible()
  const canvas = surface.getByRole('img', { name: /Handwriting area with/ })
  await settle(page)

  await drawLine(page, canvas, 80)
  await expect(canvas).toHaveAttribute('aria-label', /with 1 stroke\b/)
  await settle(page)

  // Switching paper changes only the guidelines.
  await page.getByRole('button', { name: 'Paper and guidelines' }).click()
  await page.getByRole('radio', { name: 'Grid' }).click()
  await expect(surface).toHaveAttribute('data-paper', 'grid')
  await expect(canvas).toHaveAttribute('aria-label', /with 1 stroke\b/)
  await settle(page)
  await page.getByRole('switch', { name: 'Margin line' }).click()
  await expect(surface.locator('.ink-paper-margin')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await settle(page)

  // Ctrl+Z works with focus outside the text: undo margin, then template, then the stroke.
  await page.keyboard.press('Control+z')
  await expect(surface.locator('.ink-paper-margin')).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expect(surface).toHaveAttribute('data-paper', 'ruled')
  await page.keyboard.press('Control+z')
  await expect(canvas).toHaveAttribute('aria-label', /with 0 strokes/)
  await page.keyboard.press('Control+y')
  await expect(canvas).toHaveAttribute('aria-label', /with 1 stroke\b/)
  await page.keyboard.press('Control+y')
  await expect(surface).toHaveAttribute('data-paper', 'grid')
  await settle(page)

  // Erasing the stroke leaves the guideline layer in place.
  await page.keyboard.press('e')
  await drawLine(page, canvas, 80)
  await expect(canvas).toHaveAttribute('aria-label', /with 0 strokes/)
  await expect(surface).toHaveAttribute('data-paper', 'grid')
  await expect(surface.locator('svg.ink-paper pattern')).toHaveCount(1)
})

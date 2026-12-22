import { expect, test } from '@playwright/test'
import { createNote, openApp } from '../support/app'

const widths = [320, 390, 768, 1024, 1440, 1920]

for (const width of widths) {
  test(`workspace fits ${width}px without horizontal overflow`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 768 ? 800 : 900 })
    await openApp(page)
    await expect(page.getByRole('contentinfo', { name: 'Document status' })).toBeVisible()
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)
    const library = page.getByRole('complementary', { name: 'Library' })
    if (width < 768) {
      await expect(library).toBeHidden()
      await page.getByRole('button', { name: 'Open library' }).click()
      await expect(page.getByRole('dialog').getByRole('tree')).toBeVisible()
    } else {
      await expect(library).toBeVisible()
    }
  })
}

for (const width of [320, 768]) {
  test(`editor fits ${width}px without horizontal overflow`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await openApp(page)
    const { content } = await createNote(page)
    await content.click()
    await content.pressSequentially('A narrow screen still has room for writing.')
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)
    // Margins scale with a narrow sheet, so the text column keeps most of it.
    const text = await content.boundingBox()
    const sheet = await page.locator('.sheet').boundingBox()
    expect(text!.width / sheet!.width).toBeGreaterThan(0.7)
    if (width >= 640) {
      // The wordmark must stay clear of the search field.
      const clear = await page
        .getByRole('banner')
        .getByText('Paperleaf', { exact: true })
        .evaluate(
          (el) =>
            el.getBoundingClientRect().right <=
            document.querySelector('.command-trigger')!.getBoundingClientRect().left,
        )
      expect(clear).toBe(true)
    }
    // The save status must not collide with the word count.
    const status = await page.getByRole('status').boundingBox()
    const words = await page.getByText(/^\d+ words?$/).boundingBox()
    expect(status!.x + status!.width).toBeLessThanOrEqual(words!.x)
  })
}

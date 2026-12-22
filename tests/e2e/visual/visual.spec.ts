import { expect, test } from '@playwright/test'
import { openApp } from '../support/app'

// Visual regression for the shell chrome. Relative dates are masked because
// sample content is timestamped at first run.
const themes = ['light', 'dark'] as const

for (const theme of themes) {
  test(`library workspace (${theme})`, async ({ page }) => {
    await page.addInitScript((t) => {
      localStorage.setItem('paperleaf.settings', JSON.stringify({ theme: t, reduceMotion: true }))
    }, theme)
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)
    await expect(page.getByRole('tree').getByRole('treeitem').first()).toBeVisible()
    await expect(page).toHaveScreenshot(`workspace-${theme}.png`, {
      animations: 'disabled',
      mask: [page.locator('time'), page.getByText(/^On this device/)],
      maxDiffPixelRatio: 0.002,
    })
  })
}

test('mobile library browser', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'paperleaf.settings',
      JSON.stringify({ theme: 'light', reduceMotion: true }),
    )
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await openApp(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeAttached()
  await expect(page.getByText('The Salt Archive')).toBeVisible()
  await expect(page).toHaveScreenshot('workspace-mobile.png', {
    animations: 'disabled',
    mask: [page.locator('time'), page.getByText(/^On this device/)],
    maxDiffPixelRatio: 0.002,
  })
})

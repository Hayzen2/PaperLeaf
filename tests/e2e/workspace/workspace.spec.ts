import { expect, test } from '@playwright/test'
import { openApp } from '../support/app'

test('library shows labelled sample content on first run', async ({ page }) => {
  await openApp(page)
  const tree = page.getByRole('tree', { name: /library/i })
  await expect(tree.getByRole('treeitem', { name: /The Salt Archive/ })).toBeVisible()
})

test('library panel toggle persists across reloads', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openApp(page)
  const library = page.getByRole('complementary', { name: 'Library' })
  await expect(library).toBeVisible()
  await page.getByRole('button', { name: 'Hide library' }).click()
  await expect(page.getByRole('button', { name: 'Show library' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Show library' })).toBeVisible()
})

test('recognition models are never offered for download unless approved', async ({ page }) => {
  await openApp(page)
  await page.keyboard.press('ControlOrMeta+,')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('button', { name: 'Recognition models' }).click()
  await expect(settings.getByText('Licence restricted')).toHaveCount(5)
  await expect(settings.getByRole('button', { name: /^Download$/ })).toHaveCount(0)
})

test('opening a document does not modify it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openApp(page)
  const stamp = () =>
    page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const req = indexedDB.open('paperleaf')
          req.onsuccess = () => {
            const get = req.result
              .transaction('documents')
              .objectStore('documents')
              .get('sample_bsearch')
            get.onsuccess = () => resolve(get.result.updatedAt)
          }
        }),
    )
  const before = await stamp()
  const tree = page.getByRole('tree', { name: 'Library' })
  await tree.getByRole('treeitem', { name: /Course notes/ }).click()
  await page.keyboard.press('ArrowRight')
  await tree.getByRole('treeitem', { name: /Algorithms/ }).click()
  await page.keyboard.press('ArrowRight')
  await tree.getByRole('treeitem', { name: /Binary search/ }).click()
  const content = page.getByRole('textbox', { name: 'Document content' })
  await expect(content.locator('pre code')).toContainText('binarySearch')
  await content.click()
  await page.waitForTimeout(1500)
  expect(await stamp()).toBe(before)
})

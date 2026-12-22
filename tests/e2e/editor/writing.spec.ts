import { expect, test } from '@playwright/test'
import { createNote, openApp } from '../support/app'

test('underlines misspellings and offers local suggestions', async ({ page }) => {
  await openApp(page)
  const { content } = await createNote(page)
  await content.click()
  await content.pressSequentially('The archive opened at sixx. ')
  await expect(page.getByText('English (US)')).toBeVisible()
  const marked = content.locator('.pl-misspelled')
  await expect(marked).toHaveCount(1)
  await expect(marked).toHaveText('sixx')
  await marked.click()
  const list = page.getByRole('listbox')
  await expect(list.getByRole('option', { name: 'six', exact: true })).toBeVisible()
  await list.getByRole('option', { name: 'six', exact: true }).click()
  await expect(content).toContainText('opened at six.')
  await expect(content.locator('.pl-misspelled')).toHaveCount(0)
})

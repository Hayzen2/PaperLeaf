import { expect, test } from '@playwright/test'
import { createNote, openApp } from '../support/app'

test('typed note persists after reload', async ({ page }) => {
  await openApp(page)
  const { title, content } = await createNote(page)
  await title.fill('My notebook')
  await content.click()
  await content.pressSequentially('Hello, local world.')
  await expect(page.getByRole('status')).toHaveText('Saved on this device')
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Document title' })).toHaveValue('My notebook')
  await expect(page.getByRole('textbox', { name: 'Document content' })).toHaveText(
    'Hello, local world.',
  )
})

test('inserts a code block', async ({ page }) => {
  await openApp(page)
  const { content } = await createNote(page)
  await content.click()
  await page.getByRole('button', { name: 'Code block', exact: true }).click()
  await content.pressSequentially('const n = 1')
  await expect(content.locator('pre code')).toContainText('const n = 1')
})

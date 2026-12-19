import { expect, test } from '@playwright/test'

test('typed note persists after reload', async ({ page }) => {
  await page.goto('/')
  const title = page.getByRole('textbox', { name: 'Note title' })
  const note = page.getByRole('textbox', { name: 'Note content' })
  await title.fill('My notebook')
  await note.fill('Hello, local world.')
  await expect(page.getByRole('status')).toHaveText('Saved on this device')
  await page.reload()
  await expect(title).toHaveValue('My notebook')
  await expect(note).toHaveText('Hello, local world.')
})

test('inserts a code block', async ({ page }) => {
  await page.goto('/')
  const note = page.getByRole('textbox', { name: 'Note content' })
  await note.click()
  await page.getByRole('button', { name: 'Code block' }).click()
  await note.pressSequentially('const n = 1')
  await expect(note.locator('pre code')).toContainText('const n = 1')
})

import { expect, type Page } from '@playwright/test'

/** Opens the app with a clean local profile (storage is per test context). */
export async function openApp(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('banner')).toBeVisible()
}

/**
 * Creates a typed note through the New Note dialog (Enter accepts the typed
 * default) and waits for its editor.
 */
export async function createNote(page: Page) {
  await page.keyboard.press('ControlOrMeta+k')
  const palette = page.getByRole('dialog', { name: 'Search and commands' })
  await palette.getByRole('textbox', { name: /Search documents/ }).fill('New note…')
  await expect(palette.getByRole('option', { name: /New note…/ }).first()).toBeVisible()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'New note' })
  await expect(dialog.getByRole('radio', { name: /Typed note/ })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await page.keyboard.press('Enter')
  const content = page.getByRole('textbox', { name: 'Document content' })
  await expect(content).toBeVisible()
  return {
    title: page.getByRole('textbox', { name: 'Document title' }),
    content,
  }
}

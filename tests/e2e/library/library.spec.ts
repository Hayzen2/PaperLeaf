import { expect, test, type Page } from '@playwright/test'
import { openApp } from '../support/app'

const treeNames = async (page: Page, level: number) =>
  page
    .getByRole('tree')
    .locator(`[role="treeitem"][aria-level="${level}"]`)
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('aria-label') ?? ''))

test('dragging in the tree reorders chapters and moves notes; the order persists', async ({
  page,
}) => {
  await openApp(page)
  const tree = page.getByRole('tree')
  const archive = tree.getByRole('treeitem', { name: /The Salt Archive/ })
  await archive.click()
  const third = tree.getByRole('treeitem', { name: /Chapter Three/ })
  const first = tree.getByRole('treeitem', { name: /Chapter One/ })
  await expect(third).toBeVisible()

  // Drop on the top edge of Chapter One: before it.
  const box = (await first.boundingBox())!
  await third.dragTo(first, { targetPosition: { x: 40, y: Math.max(1, box.height * 0.1) } })
  await expect
    .poll(async () => (await treeNames(page, 2)).filter((n) => n.startsWith('Chapter')))
    .toEqual([
      expect.stringMatching(/^Chapter Three/),
      expect.stringMatching(/^Chapter One/),
      expect.stringMatching(/^Chapter Two/),
    ])

  // Drop in the middle of a notebook: inside it.
  const welcome = tree.getByRole('treeitem', { name: /Welcome to Paperleaf/ })
  const journal = tree.getByRole('treeitem', { name: /^Journal/ })
  const journalBox = (await journal.boundingBox())!
  await welcome.dragTo(journal, { targetPosition: { x: 40, y: journalBox.height / 2 } })
  await expect(tree.getByRole('treeitem', { name: /Welcome to Paperleaf/ })).toHaveAttribute(
    'aria-level',
    '2',
  )

  await page.reload()
  await tree.getByRole('treeitem', { name: /The Salt Archive/ }).waitFor()
  const chapters = (await treeNames(page, 2)).filter((n) => n.startsWith('Chapter'))
  expect(chapters[0]).toMatch(/^Chapter Three/)
  await expect(tree.getByRole('treeitem', { name: /Welcome to Paperleaf/ })).toHaveAttribute(
    'aria-level',
    '2',
  )
})

test('several library items can be selected, exported together and trashed', async ({ page }) => {
  await openApp(page)
  page.on('dialog', (dialog) => void dialog.accept())
  const browser = page.locator('section.browser')
  await expect(browser).toBeVisible()
  await browser.getByRole('radio', { name: 'List view' }).click()

  await browser.getByRole('checkbox', { name: 'Select Welcome to Paperleaf' }).click()
  // Shift+click selects the range up to Journal.
  await browser.getByRole('checkbox', { name: 'Select Journal' }).click({ modifiers: ['Shift'] })
  const toolbar = page.getByRole('toolbar', { name: 'Selection' })
  await expect(toolbar).toContainText('4 items selected')
  // Ctrl+click on a row toggles it instead of opening it.
  await browser
    .getByRole('button', { name: /The Salt Archive/ })
    .click({ modifiers: ['ControlOrMeta'] })
  await expect(toolbar).toContainText('3 items selected')

  await toolbar.getByRole('button', { name: 'Export' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Markdown' }).click()
  expect((await download).suggestedFilename()).toMatch(
    /^Welcome to Paperleaf and 2 more\.(md|zip)$/,
  )

  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(toolbar).toHaveCount(0)

  await browser.getByRole('checkbox', { name: 'Select Welcome to Paperleaf' }).click()
  await browser.getByRole('checkbox', { name: 'Select Journal' }).click()
  await expect(toolbar).toContainText('2 items selected')
  await toolbar.getByRole('button', { name: 'Move to Trash' }).click()
  await expect(page.getByText('Moved 2 items to Trash')).toBeVisible()
  await expect(browser.getByRole('button', { name: /Welcome to Paperleaf/ })).toHaveCount(0)
  await expect(browser.getByRole('button', { name: /^Journal/ })).toHaveCount(0)
  await expect(toolbar).toHaveCount(0)

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(browser.getByRole('button', { name: /Welcome to Paperleaf/ })).toBeVisible()
  await expect(browser.getByRole('button', { name: /^Journal/ })).toBeVisible()
})

test('a newer Paperleaf in another tab asks this tab to reload', async ({ page, context }) => {
  await openApp(page)
  await expect(page.getByRole('tree').getByRole('treeitem').first()).toBeVisible()

  // Another tab on the same origin upgrades the database past this build.
  await context.route('**/__other-tab', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>tab</title>' }),
  )
  const other = await context.newPage()
  await other.goto('/__other-tab')
  await other.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('paperleaf', 60)
        request.onsuccess = () => {
          request.result.close()
          resolve()
        }
        request.onerror = () => reject(request.error)
      }),
  )
  await other.close()

  const alert = page.getByRole('alert').filter({ hasText: 'updated in another tab' })
  await expect(alert).toBeVisible()
  await alert.getByRole('button', { name: 'Reload' }).click()

  // After reloading, this build still opens the library and says it is newer.
  await expect(
    page.getByRole('alert').filter({ hasText: 'newer version of Paperleaf' }),
  ).toBeVisible()
  await expect(page.getByRole('tree').getByRole('treeitem', { name: /Journal/ })).toBeVisible()
})

import { expect, test, type Page } from '@playwright/test'
import {
  itemMenu,
  library,
  secondTab,
  seed,
  stored,
  toast,
  tree,
  treeRow,
  type Row,
} from '../support/library'

// Each test loads the app at least twice (sample library, then the seeded one).
test.describe.configure({ timeout: 60_000 })

const nameField = (page: Page) => tree(page).getByRole('textbox', { name: 'New name' })

async function moveTo(page: Page, title: string, destination: RegExp) {
  await itemMenu(page, title, 'Move to…')
  await page.getByRole('dialog').getByRole('option', { name: destination }).click()
}

/** Starts renaming Alpha and types a name, leaving the caret after "Al". */
async function typeName(page: Page) {
  await treeRow(page, 'Alpha').focus()
  await page.keyboard.press('F2')
  await nameField(page).fill('Alps')
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
}

/** The row drawn directly above an item in the tree. */
function rowAbove(page: Page, id: string) {
  return tree(page)
    .locator(`[data-row-id="${id}"]`)
    .evaluate((row) => row.previousElementSibling?.getAttribute('data-row-id'))
}

test('a rename started before the move is drawn stays open', async ({ page }) => {
  await seed(page)
  await itemMenu(page, 'Alpha', 'Move to…')
  const option = page.getByRole('dialog').getByRole('option', { name: /^Ideas/ })
  // One task in the page, so the move cannot be drawn before F2 is pressed.
  await option.evaluate((element: HTMLElement) => {
    element.click()
    const row = document.querySelector<HTMLElement>('[data-row-id="n1"]')!
    row.focus()
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }))
  })
  await expect(toast(page, 'Moved “Alpha” to “Ideas”')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(nameField(page)).toBeFocused()
  await page.keyboard.type('Alpha renamed')
  await page.keyboard.press('Enter')
  await expect(treeRow(page, 'Alpha renamed')).toBeFocused()
  expect((await stored(page)).n1).toMatchObject({ title: 'Alpha renamed', parentId: 'F2' })
})

test('a move in another tab keeps the typed name, caret and focus', async ({ page }) => {
  await seed(page)
  const other = await secondTab(page)
  await typeName(page)
  await moveTo(other, 'Alpha', /^Ideas/)
  await expect.poll(() => rowAbove(page, 'n1')).toBe('c2')
  await expect(nameField(page)).toBeFocused()
  // Nothing is saved until the user finishes.
  expect((await stored(page)).n1).toMatchObject({ title: 'Alpha', parentId: 'F2' })
  await page.keyboard.type('X')
  await expect(nameField(page)).toHaveValue('AlXps')
  await page.keyboard.press('Enter')
  await expect(treeRow(other, 'AlXps')).toBeVisible()
  await expect(treeRow(page, 'AlXps')).toBeFocused()
  expect((await stored(page)).n1).toMatchObject({ title: 'AlXps', parentId: 'F2' })
})

test('a focused row keeps focus when another tab moves it', async ({ page }) => {
  await seed(page)
  const other = await secondTab(page)
  await treeRow(page, 'Alpha').focus()
  await moveTo(other, 'Alpha', /^Ideas/)
  await expect.poll(() => rowAbove(page, 'n1')).toBe('c2')
  await expect(treeRow(page, 'Alpha')).toBeFocused()
  await page.keyboard.press('F2')
  await expect(nameField(page)).toBeFocused()
})

test('a rename stays visible when its item moves into a closed folder', async ({ page }) => {
  await seed(page, library, { expanded: ['F1'] })
  const other = await secondTab(page)
  await typeName(page)
  await moveTo(other, 'Alpha', /^Archive/)
  await expect(treeRow(page, 'Gamma')).toBeVisible()
  await expect(nameField(page)).toBeFocused()
  await expect(nameField(page)).toHaveValue('Alps')
})

test('a rename follows its item to a distant row of a large library', async ({ page }) => {
  const rows: Row[] = [
    { id: 'F1', title: 'Projects', kind: 'folder' },
    { id: 'n1', title: 'Alpha', parentId: 'F1' },
    ...Array.from({ length: 400 }, (_, i) => ({ id: `x${i}`, title: `Filler ${i}` })),
    { id: 'F2', title: 'Ideas', kind: 'folder' },
  ]
  await seed(page, rows, { expanded: ['F1', 'F2'], documents: false })
  const other = await secondTab(page)
  await typeName(page)
  await moveTo(other, 'Alpha', /^Ideas/)
  await expect(treeRow(page, 'Ideas')).toBeInViewport()
  await expect(nameField(page)).toBeFocused()
  await page.keyboard.type('X')
  await expect(nameField(page)).toHaveValue('AlXps')
})

test('a rename stays open when its item stops matching the search', async ({ page }) => {
  await seed(page)
  const other = await secondTab(page)
  await page.getByRole('textbox', { name: 'Search library' }).fill('Alpha')
  await expect(treeRow(page, 'Beta')).toHaveCount(0)
  await typeName(page)
  await treeRow(other, 'Alpha').focus()
  await other.keyboard.press('F2')
  await nameField(other).fill('Other name')
  await other.keyboard.press('Enter')
  await expect(treeRow(page, 'Other name')).toBeVisible()
  await expect(nameField(page)).toBeFocused()
  await expect(nameField(page)).toHaveValue('Alps')
})

for (const trashed of ['Alpha', 'Projects']) {
  test(`trashing ${trashed} in another tab ends the rename without saving`, async ({ page }) => {
    await seed(page)
    const other = await secondTab(page)
    await typeName(page)
    await itemMenu(other, trashed, 'Move to Trash')
    await expect(treeRow(page, trashed)).toHaveCount(0)
    await expect(nameField(page)).toHaveCount(0)
    // Focus stays in the tree, so the keyboard keeps working.
    await expect(tree(page).locator('[role="treeitem"]:focus')).toHaveCount(1)
    expect((await stored(page)).n1!.title).toBe('Alpha')

    await toast(other, 'to Trash').getByRole('button', { name: 'Undo' }).click()
    await expect(treeRow(page, 'Alpha')).toBeVisible()
    await expect(nameField(page)).toHaveCount(0)
  })
}

test('a move does not hide a name conflict with another tab', async ({ page }) => {
  await seed(page)
  const other = await secondTab(page)
  await typeName(page)
  await moveTo(other, 'Alpha', /^Ideas/)
  await treeRow(other, 'Alpha').focus()
  await other.keyboard.press('F2')
  await nameField(other).fill('Other name')
  await other.keyboard.press('Enter')
  await expect(treeRow(page, 'Other name')).toBeVisible()
  await expect(nameField(page)).toHaveValue('Alps')
  await page.keyboard.press('Enter')
  await expect(nameField(page)).toHaveCount(0)
  // The name from the other tab is not overwritten silently.
  await expect(treeRow(page, 'Other name')).toBeFocused()
  expect((await stored(page)).n1!.title).toBe('Other name')
})

test('leaving the field and Escape still end a rename', async ({ page }) => {
  await seed(page)
  await typeName(page)
  await page.keyboard.press('Escape')
  await expect(nameField(page)).toHaveCount(0)
  await expect(treeRow(page, 'Alpha')).toBeFocused()

  await typeName(page)
  await page.getByRole('textbox', { name: 'Search library' }).click()
  await expect(treeRow(page, 'Alps')).toBeVisible()
  expect((await stored(page)).n1!.title).toBe('Alps')
})

/** Opens a menu of Alpha and chooses Rename. */
async function chooseRename(page: Page, menu: 'right-click' | 'more', input: 'mouse' | 'keyboard') {
  if (menu === 'right-click') await treeRow(page, 'Alpha').click({ button: 'right' })
  else {
    await treeRow(page, 'Alpha').hover()
    await page.getByRole('button', { name: 'More actions for Alpha' }).click()
  }
  const rename = page.getByRole('menuitem', { name: /^Rename/ })
  if (input === 'mouse') return rename.click()
  await rename.focus()
  await page.keyboard.press('Enter')
}

for (const menu of ['right-click', 'more'] as const)
  for (const input of ['mouse', 'keyboard'] as const)
    test(`Rename in the ${menu} menu is ready for typing: ${input}`, async ({ page }) => {
      await seed(page)
      await chooseRename(page, menu, input)
      await expect(nameField(page)).toBeFocused()
      // The menu fades out for a moment and must not take focus away afterwards.
      await expect(page.getByRole('menu')).toHaveCount(0)
      await expect(nameField(page)).toBeFocused()
      // The old name is selected, so typing replaces it.
      await page.keyboard.type('Alpss')
      await page.keyboard.press('Backspace')
      await page.keyboard.press('Home')
      await page.keyboard.press('Delete')
      await expect(nameField(page)).toHaveValue('lps')
      await page.keyboard.press('Enter')
      await expect(treeRow(page, 'lps')).toBeFocused()
      expect((await stored(page)).n1).toMatchObject({ title: 'lps', trashedAt: null })
    })

test('Delete right after Rename empties the name and keeps the document', async ({ page }) => {
  await seed(page)
  await chooseRename(page, 'right-click', 'mouse')
  await expect(nameField(page)).toBeFocused()
  await page.keyboard.press('Delete')
  await expect(nameField(page)).toHaveValue('')
  // An empty name is not a name, so the old one stays.
  await page.keyboard.press('Enter')
  await expect(treeRow(page, 'Alpha')).toBeFocused()
  expect((await stored(page)).n1).toMatchObject({ title: 'Alpha', trashedAt: null })
})

test('Escape after Rename in a menu keeps the old name', async ({ page }) => {
  await seed(page)
  await chooseRename(page, 'right-click', 'mouse')
  await expect(nameField(page)).toBeFocused()
  await page.keyboard.type('Other')
  await page.keyboard.press('Escape')
  await expect(treeRow(page, 'Alpha')).toBeFocused()
  expect((await stored(page)).n1!.title).toBe('Alpha')
})

test('a menu closed without Rename returns focus to the row', async ({ page }) => {
  await seed(page)
  await treeRow(page, 'Alpha').click({ button: 'right' })
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(treeRow(page, 'Alpha')).toBeFocused()
})

test('a move in another tab keeps a rename that was started in a menu', async ({ page }) => {
  await seed(page)
  const other = await secondTab(page)
  await chooseRename(page, 'right-click', 'mouse')
  await expect(nameField(page)).toBeFocused()
  await page.keyboard.type('Alps')
  await moveTo(other, 'Alpha', /^Ideas/)
  await expect.poll(() => rowAbove(page, 'n1')).toBe('c2')
  await expect(nameField(page)).toBeFocused()
  await page.keyboard.type('X')
  await expect(nameField(page)).toHaveValue('AlpsX')
})

for (const start of ['menu', 'F2'] as const)
  test(`text from an input method goes into the name: ${start}`, async ({ page }) => {
    await seed(page)
    if (start === 'menu') await chooseRename(page, 'right-click', 'mouse')
    else {
      await treeRow(page, 'Alpha').focus()
      await page.keyboard.press('F2')
    }
    await expect(nameField(page)).toBeFocused()
    const session = await page.context().newCDPSession(page)
    for (const text of ['v', 'vi', 'vie', 'việ'])
      await session.send('Input.imeSetComposition', { text, selectionStart: 3, selectionEnd: 3 })
    await session.send('Input.insertText', { text: 'việt' })
    await expect(nameField(page)).toHaveValue('việt')
    await page.keyboard.press('Enter')
    await expect(treeRow(page, 'việt')).toBeFocused()
  })

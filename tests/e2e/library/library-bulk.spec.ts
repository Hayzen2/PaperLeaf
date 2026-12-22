import { expect, test, type Page } from '@playwright/test'
import {
  browser,
  browserCheck,
  browserToolbar,
  itemMenu,
  library,
  moveWith,
  secondTab,
  seed,
  stored,
  toast,
  tree,
  treeAction,
  treeCheck,
  treeRow,
  treeToolbar,
  type Row,
} from '../support/library'

// Each test loads the app at least twice (sample library, then the seeded one).
test.describe.configure({ timeout: 60_000 })

test.describe('one tab', () => {
  test('pointer selection in the browser', async ({ page }) => {
    await seed(page)
    await browserCheck(page, 'Projects').click()
    await browserCheck(page, 'Novel').click({ modifiers: ['Shift'] })
    await expect(browserToolbar(page)).toContainText('3 items selected')
    await browser(page)
      .getByRole('button', { name: /^Loose/ })
      .click({ modifiers: ['ControlOrMeta'] })
    await expect(browserToolbar(page)).toContainText('4 items selected')
    await browser(page)
      .getByRole('button', { name: /^Projects/ })
      .click({ modifiers: ['ControlOrMeta'] })
    await expect(browserToolbar(page)).toContainText('3 items selected')
    // A plain click still opens: the folder opens and the selection stays.
    await browser(page)
      .getByRole('button', { name: /^Ideas/ })
      .click()
    await expect(browserCheck(page, 'Delta')).toBeVisible()
    await expect(browserToolbar(page)).toContainText('3 items selected · 3 not shown')
  })

  test('selection survives navigation, collapse and search', async ({ page }) => {
    await seed(page)
    await treeCheck(page, 'Alpha').click()
    await expect(treeToolbar(page)).toContainText('1 item selected')
    await browser(page)
      .getByRole('button', { name: /^Projects/ })
      .click()
    await expect(browserCheck(page, 'Alpha')).toBeChecked()
    await browser(page).getByRole('button', { name: 'Library', exact: true }).click()
    await expect(browserToolbar(page)).toContainText('1 item selected · 1 not shown')

    await treeRow(page, 'Projects').getByRole('button', { name: 'Collapse' }).click()
    await expect(treeRow(page, 'Alpha')).toHaveCount(0)
    await expect(treeToolbar(page)).toContainText('1 item selected · 1 not shown')

    await page.getByRole('textbox', { name: 'Search library' }).fill('Delta')
    await expect(treeRow(page, 'Delta')).toBeVisible()
    await expect(treeToolbar(page)).toContainText('1 item selected · 1 not shown')
    await page.getByRole('button', { name: 'Clear search' }).click()
    await treeRow(page, 'Projects').getByRole('button', { name: 'Expand' }).click()
    await expect(treeRow(page, 'Alpha')).toHaveAttribute('aria-selected', 'true')
  })

  test('export and Trash from both toolbars', async ({ page }) => {
    await seed(page)
    await browserCheck(page, 'Projects').click()
    await browserCheck(page, 'Loose').click()
    await browserToolbar(page).getByRole('button', { name: 'Export' }).click()
    let download = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Markdown' }).click()
    expect((await download).suggestedFilename()).toMatch(/^Projects and 1 more\.(md|zip)$/)
    await expect(page.getByRole('menu')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(browserToolbar(page)).toHaveCount(0)

    // Items in different folders export together, in library order.
    await treeCheck(page, 'Delta').click()
    await treeCheck(page, 'Alpha').click()
    download = page.waitForEvent('download')
    await treeToolbar(page).getByRole('button', { name: 'Actions for selected items' }).click()
    await page.getByRole('menuitem', { name: 'Export' }).click()
    await page.getByRole('menuitem', { name: 'Markdown' }).click()
    expect((await download).suggestedFilename()).toMatch(/^Alpha and 1 more\.(md|zip)$/)

    // The browser shows the library root, so both items are hidden there: Trash asks first.
    await browserToolbar(page).getByRole('button', { name: 'Move to Trash' }).click()
    const confirm = page.getByRole('alertdialog', { name: 'Move 2 items to Trash?' })
    await expect(confirm).toContainText('2 selected items are not shown here.')
    await confirm.getByRole('button', { name: 'Move to Trash' }).click()
    await expect(toast(page, 'Moved 2 items to Trash')).toBeVisible()
    await expect(treeRow(page, 'Alpha')).toHaveCount(0)
    await expect(treeToolbar(page)).toHaveCount(0)
    await toast(page, 'Moved 2 items to Trash').getByRole('button', { name: 'Undo' }).click()
    await expect(toast(page, 'Undid changes to 2 items')).toBeVisible()
    await expect(treeRow(page, 'Alpha')).toBeVisible()
    await expect(treeRow(page, 'Delta')).toBeVisible()
  })

  test('selection is shared between the browser and the tree', async ({ page }) => {
    await seed(page)
    await browserCheck(page, 'Projects').click()
    await expect(treeRow(page, 'Projects')).toHaveAttribute('aria-selected', 'true')
    await expect(treeToolbar(page)).toContainText('1 item selected')
    await treeCheck(page, 'Loose').click()
    await expect(browserCheck(page, 'Loose')).toBeChecked()
    await expect(browserToolbar(page)).toContainText('2 items selected')
    await treeToolbar(page).getByRole('button', { name: 'Clear selection' }).click()
    await expect(browserToolbar(page)).toHaveCount(0)
    await expect(treeRow(page, 'Projects')).toHaveAttribute('aria-selected', 'false')
  })

  test('pointer selection in the tree', async ({ page }) => {
    await seed(page)
    await treeRow(page, 'Alpha').click({ modifiers: ['ControlOrMeta'] })
    await treeRow(page, 'Gamma').click({ modifiers: ['Shift'] })
    await expect(treeToolbar(page)).toContainText('4 items selected')
    for (const title of ['Alpha', 'Beta', 'Archive', 'Gamma'])
      await expect(treeRow(page, title)).toHaveAttribute('aria-selected', 'true')
    // A plain click opens the document and leaves the selection alone.
    await treeRow(page, 'Loose').click()
    await expect(page.getByRole('textbox', { name: 'Document title' })).toHaveValue('Loose')
    await expect(treeToolbar(page)).toContainText('4 items selected')
    await expect(treeRow(page, 'Loose')).toHaveAttribute('aria-selected', 'false')
    await treeRow(page, 'Beta').click({ modifiers: ['ControlOrMeta'] })
    await expect(treeToolbar(page)).toContainText('3 items selected')
  })

  test('tree keyboard selection', async ({ page }) => {
    await seed(page)
    await treeRow(page, 'Alpha').focus()
    await page.keyboard.press('Space')
    await expect(treeRow(page, 'Alpha')).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Shift+ArrowDown')
    await expect(treeRow(page, 'Beta')).toHaveAttribute('aria-selected', 'true')
    await expect(treeRow(page, 'Beta')).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Shift+Space')
    await expect(treeToolbar(page)).toContainText('4 items selected')
    await page.keyboard.press('Escape')
    await expect(treeToolbar(page)).toHaveCount(0)

    await page.keyboard.press('ControlOrMeta+a')
    await expect(treeToolbar(page)).toContainText(`${library.length} items selected`)
    await page.keyboard.press('Escape')

    // While searching, Ctrl+A takes only the matches, not their folders.
    const search = page.getByRole('textbox', { name: 'Search library' })
    await search.fill('#draft')
    await expect(treeRow(page, 'Beta')).toBeVisible()
    await treeRow(page, 'Alpha').focus()
    await page.keyboard.press('ControlOrMeta+a')
    await expect(treeToolbar(page)).toContainText('2 items selected')
    await expect(treeRow(page, 'Projects')).toHaveAttribute('aria-selected', 'false')
    // Esc in the search field clears the search, not the selection.
    await search.focus()
    await page.keyboard.press('Escape')
    await expect(search).toHaveValue('')
    await expect(treeToolbar(page)).toContainText('2 items selected')

    // Enter opens; Esc inside the editor keeps the selection.
    await treeRow(page, 'Loose').focus()
    await page.keyboard.press('Enter')
    const content = page.getByRole('textbox', { name: 'Document content' })
    await content.click()
    await page.keyboard.press('Escape')
    await expect(treeToolbar(page)).toContainText('2 items selected')
  })

  test('tree selection states and labels', async ({ page }) => {
    await seed(page)
    await expect(tree(page)).toHaveAttribute('aria-multiselectable', 'true')
    await treeRow(page, 'Loose').click()
    await expect(treeRow(page, 'Loose')).toHaveAttribute('aria-current', 'page')
    await expect(treeRow(page, 'Loose')).toHaveAttribute('aria-selected', 'false')
    await treeCheck(page, 'Loose').click()
    await expect(treeRow(page, 'Loose')).toHaveAttribute('aria-selected', 'true')
    await expect(treeRow(page, 'Loose')).toHaveAttribute('aria-current', 'page')
    await expect(treeCheck(page, 'Loose')).toBeChecked()
    await expect(treeRow(page, 'Alpha')).not.toHaveAttribute('aria-current', 'page')
    await expect(treeCheck(page, 'Alpha')).not.toBeChecked()
  })

  test('simultaneous actions from both toolbars run once', async ({ page }) => {
    await seed(page, library, { confirmTrash: true })
    await treeCheck(page, 'Alpha').click()
    await treeCheck(page, 'Beta').click()
    await treeRow(page, 'Alpha').focus()
    // Both toolbars' Trash and the Delete key, in the same task.
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('[role="toolbar"] button')].find(
        (el) => el.textContent?.trim() === 'Move to Trash',
      ) as HTMLButtonElement
      button.click()
      button.click()
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }),
      )
    })
    const confirm = page.getByRole('alertdialog')
    await expect(confirm).toHaveCount(1)
    await confirm.getByRole('button', { name: 'Move to Trash' }).click()
    await expect(toast(page, 'Moved 2 items to Trash')).toHaveCount(1)
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(1)
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(1)
  })

  test('bulk move keeps content, order and history', async ({ page }) => {
    await seed(page)
    // Archive and Gamma inside it: Gamma comes along with Archive.
    for (const title of ['Gamma', 'Archive', 'Alpha']) await treeCheck(page, title).click()
    await moveWith(browserToolbar(page), page, 'Ideas')
    const done = toast(page, 'Moved 2 items to “Ideas”')
    await expect(done).toContainText('1 item inside them came along')
    let items = await stored(page)
    expect([items.n1!.parentId, items.F1a!.parentId, items.n3!.parentId]).toEqual([
      'F2',
      'F2',
      'F1a',
    ])
    const ideas = Object.values(items)
      .filter((item) => item.parentId === 'F2')
      .sort((a, b) => a.order - b.order)
      .map((item) => item.title)
    expect(ideas).toEqual(['Delta', 'Epsilon', 'Interlude', 'Alpha', 'Archive'])

    await treeRow(page, 'Alpha').click()
    await expect(page.getByRole('textbox', { name: 'Document content' })).toHaveText('alpha text')
    await page.getByRole('button', { name: 'Outline and properties' }).click()
    await page.getByRole('tab', { name: 'History' }).click()
    await expect(page.getByText('Saved manually')).toBeVisible()

    await done.getByRole('button', { name: 'Undo' }).click()
    await expect(toast(page, 'Undid changes to 2 items')).toBeVisible()
    items = await stored(page)
    expect([items.n1!.parentId, items.F1a!.parentId]).toEqual(['F1', 'F1'])
  })

  test('invalid destinations are not offered', async ({ page }) => {
    await seed(page)
    await browserCheck(page, 'Projects').click()
    await browserToolbar(page).getByRole('button', { name: 'Move…' }).click()
    const dialog = page.getByRole('dialog', { name: 'Move “Projects”' })
    const options = dialog.getByRole('option')
    await expect(options.first()).toBeVisible()
    const names = (await options.allTextContents()).map((text) => text.trim())
    expect(names.some((name) => name.startsWith('Ideas'))).toBe(true)
    expect(names.some((name) => name.startsWith('Novel'))).toBe(true)
    for (const invalid of ['Projects', 'Archive', 'Library', 'Alpha', 'Chapter One'])
      expect(names.some((name) => name.startsWith(invalid))).toBe(false)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(browserToolbar(page)).toHaveCount(0)

    await treeCheck(page, 'Novel').click()
    await treeCheck(page, 'Interlude').click()
    await treeAction(page, 'Move to…')
    const conflict = page.getByRole('dialog', { name: 'Move 2 items' })
    await expect(conflict).toContainText(
      'Chapters and notebooks cannot be moved to the same place.',
    )
    await expect(conflict.getByRole('option')).toHaveCount(0)
  })

  test('bulk tags add, remove and leave mixed tags', async ({ page }) => {
    await seed(page)
    for (const title of ['Alpha', 'Beta', 'Loose']) await treeCheck(page, title).click()
    await treeAction(page, 'Edit tags…')
    const dialog = page.getByRole('dialog', { name: 'Tags' })
    const draft = dialog.getByRole('button', { name: /^draft, on 2 of 3/ })
    await expect(draft).toHaveAccessibleName('draft, on 2 of 3, leave as is')
    await draft.click()
    await expect(draft).toHaveAccessibleName('draft, on 2 of 3, add to all')
    const review = dialog.getByRole('button', { name: /^review, on 1 of 3/ })
    await review.click()
    await review.click()
    await expect(review).toHaveAccessibleName('review, on 1 of 3, remove from all')
    await expect(dialog.getByRole('button', { name: /^keep, on 1 of 3/ })).toHaveAccessibleName(
      'keep, on 1 of 3, leave as is',
    )
    await dialog.getByRole('textbox', { name: 'Add a tag' }).fill('Final')
    await page.keyboard.press('Enter')
    await dialog.getByRole('button', { name: 'Save tags' }).click()
    await expect(toast(page, 'Updated tags on 3 items')).toBeVisible()
    const items = await stored(page)
    expect(items.n1!.tags).toEqual(['draft', 'keep', 'final'])
    expect(items.n2!.tags).toEqual(['draft', 'final'])
    expect(items.n6!.tags).toEqual(['draft', 'final'])
  })

  test('bulk favourites with a mixed selection', async ({ page }) => {
    await seed(page)
    const favourites = page.getByRole('button', { name: /^Favourites, \d+ items/ })
    await expect(favourites).toHaveAccessibleName('Favourites, 1 items')
    await browser(page)
      .getByRole('button', { name: /^Ideas/ })
      .click()
    await browserCheck(page, 'Delta').click()
    await browserCheck(page, 'Epsilon').click()
    await browserToolbar(page).getByRole('button', { name: 'Favourites' }).click()
    await expect(page.getByRole('menu')).toContainText('1 of 2 are favourites')
    await page.getByRole('menuitem', { name: 'Add all to favourites' }).click()
    const done = toast(page, 'Added “Epsilon” to favourites')
    await expect(done).toContainText('1 item already set')
    await expect(favourites).toHaveAccessibleName('Favourites, 2 items')
    await expect(
      browserToolbar(page).getByRole('button', { name: 'Remove from favourites' }),
    ).toBeVisible()

    await done.getByRole('button', { name: 'Undo' }).click()
    await expect(favourites).toHaveAccessibleName('Favourites, 1 items')
    // The item menu names the value it will write.
    expect((await stored(page)).n5!.favorite).toBe(false)
    await itemMenu(page, 'Epsilon', 'Add to favourites')
    await expect(toast(page, 'Added “Epsilon” to favourites')).toBeVisible()
    await expect(favourites).toHaveAccessibleName('Favourites, 2 items')
  })
})

test.describe('two tabs', () => {
  test('crossing moves in two tabs leave no cycle', async ({ page }) => {
    await seed(page)
    // Without messages neither tab learns of the other's move before its own
    // commits, so both moves really reach storage and race there.
    const other = await secondTab(page, { silent: true })
    await browserCheck(page, 'Projects').click()
    await browserCheck(other, 'Ideas').click()
    await browserToolbar(page).getByRole('button', { name: 'Move…' }).click()
    await browserToolbar(other).getByRole('button', { name: 'Move…' }).click()
    const pick = (p: Page, name: string) =>
      p.getByRole('dialog').getByRole('option', { name: new RegExp(`^${name}`) })
    await Promise.all([pick(page, 'Ideas').click(), pick(other, 'Projects').click()])
    // Exactly one move commits; the other is refused because it would form a cycle.
    const outcomes = async () => {
      const [a, b, refusedA, refusedB] = await Promise.all([
        toast(page, 'Moved “Projects” to “Ideas”').count(),
        toast(other, 'Moved “Ideas” to “Projects”').count(),
        toast(page, "Couldn't move").count(),
        toast(other, "Couldn't move").count(),
      ])
      return { done: a + b, refused: refusedA + refusedB }
    }
    await expect.poll(outcomes).toEqual({ done: 1, refused: 1 })
    const items = await stored(page)
    expect([items.F1!.parentId, items.F2!.parentId].filter(Boolean)).toHaveLength(1)
  })

  test('remote deletion removes items from the selection', async ({ page }) => {
    await seed(page)
    const other = await secondTab(page)
    await treeCheck(page, 'Alpha').click()
    await treeCheck(page, 'Beta').click()
    await treeAction(page, 'Move to…')
    await expect(page.getByRole('dialog', { name: 'Move 2 items' })).toBeVisible()
    await treeCheck(other, 'Alpha').click()
    await treeCheck(other, 'Beta').click()
    await treeAction(other, 'Move to Trash')
    await expect(toast(other, 'Moved 2 items to Trash')).toBeVisible()
    await expect(page.locator('[data-selection-announcer]')).toHaveText(
      '2 selected items are no longer in the library',
    )
    await expect(page.getByRole('dialog', { name: /^Move/ })).toHaveCount(0)
    await expect(treeToolbar(page)).toHaveCount(0)
  })

  test('remote moves and renames keep the selection', async ({ page }) => {
    await seed(page)
    const other = await secondTab(page)
    await treeCheck(page, 'Alpha').click()
    await itemMenu(other, 'Alpha', 'Move to…')
    await other
      .getByRole('dialog')
      .getByRole('option', { name: /^Ideas/ })
      .click()
    await treeRow(other, 'Alpha').focus()
    await other.keyboard.press('F2')
    await other.getByRole('textbox', { name: 'New name' }).fill('Alpha renamed')
    await other.keyboard.press('Enter')
    await expect(treeRow(page, 'Alpha renamed')).toHaveAttribute('aria-selected', 'true')
    await expect(treeToolbar(page)).toContainText('1 item selected')
    expect((await stored(page)).n1!.parentId).toBe('F2')
  })

  test('stale tab without messages keeps newer tags and forms no cycle', async ({ page }) => {
    await seed(page)
    const stale = await secondTab(page, { silent: true })
    // The other tab adds a tag; the stale tab still shows the old tags.
    await itemMenu(page, 'Alpha', 'Edit tags…')
    await page.getByRole('dialog', { name: 'Tags' }).getByRole('textbox').fill('urgent')
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Save tags' }).click()
    await expect(toast(page, 'Updated tags on “Alpha”')).toBeVisible()

    await itemMenu(stale, 'Alpha', 'Edit tags…')
    await stale.getByRole('button', { name: /^draft,/ }).click()
    await stale.getByRole('button', { name: 'Save tags' }).click()
    await expect(toast(stale, 'Updated tags on “Alpha”')).toBeVisible()
    expect((await stored(page)).n1!.tags).toEqual(['keep', 'urgent'])

    // Ideas goes into Projects; the stale tab then tries to put Projects into Ideas.
    await itemMenu(page, 'Ideas', 'Move to…')
    await page
      .getByRole('dialog')
      .getByRole('option', { name: /^Projects/ })
      .click()
    await expect(toast(page, 'Moved “Ideas” to “Projects”')).toBeVisible()
    await itemMenu(stale, 'Projects', 'Move to…')
    await stale
      .getByRole('dialog')
      .getByRole('option', { name: /^Ideas/ })
      .click()
    await expect(stale.getByText("Couldn't move")).toBeVisible()
    await expect(stale.getByText(/Nothing was changed\./)).toBeVisible()
    const items = await stored(page)
    expect([items.F2!.parentId, items.F1!.parentId]).toEqual(['F1', null])
  })

  test('vanished items are skipped', async ({ page }) => {
    await seed(page)
    const stale = await secondTab(page, { silent: true })
    for (const title of ['Alpha', 'Beta', 'Loose']) await treeCheck(stale, title).click()
    await itemMenu(page, 'Loose', 'Move to Trash')
    await expect(toast(page, 'Moved “Loose” to Trash')).toBeVisible()
    await treeAction(stale, 'Add to favourites')
    const done = toast(stale, 'Added 2 items to favourites')
    await expect(done).toContainText('1 item in Trash')
    const items = await stored(page)
    expect([items.n1!.favorite, items.n2!.favorite, items.n6!.favorite]).toEqual([
      true,
      true,
      false,
    ])
  })

  test('undo after later changes in another tab', async ({ page }) => {
    await seed(page)
    const other = await secondTab(page)
    await treeCheck(page, 'Alpha').click()
    await treeCheck(page, 'Beta').click()
    await treeAction(page, 'Add to favourites')
    const done = toast(page, 'Added 2 items to favourites')
    await expect(done).toBeVisible()
    await expect(treeRow(other, 'Beta')).toHaveAccessibleName(/favourite/)
    await itemMenu(other, 'Beta', 'Remove from favourites')
    await expect(treeRow(page, 'Beta')).not.toHaveAccessibleName(/favourite/)

    await done.getByRole('button', { name: 'Undo' }).click()
    const conflict = toast(page, '1 of 2 items changed since')
    await expect(conflict).toContainText('Nothing was undone yet. Undo the other 1?')
    expect((await stored(page)).n1!.favorite).toBe(true)
    await conflict.getByRole('button', { name: 'Undo the other 1' }).click()
    await expect(toast(page, 'Undid 1 of 2 items')).toBeVisible()
    const items = await stored(page)
    expect([items.n1!.favorite, items.n2!.favorite]).toEqual([false, false])
  })

  test('selected descendant moved out in another tab moves on its own', async ({ page }) => {
    await seed(page)
    const stale = await secondTab(page, { silent: true })
    await treeCheck(stale, 'Projects').click()
    await treeCheck(stale, 'Gamma').click()
    await itemMenu(page, 'Gamma', 'Move to…')
    await page
      .getByRole('dialog')
      .getByRole('option', { name: /^Library/ })
      .click()
    await expect(toast(page, 'Moved “Gamma” to “Library”')).toBeVisible()

    await treeAction(stale, 'Move to…')
    await stale
      .getByRole('dialog')
      .getByRole('option', { name: /^Novel/ })
      .click()
    await expect(toast(stale, 'Moved 2 items to “Novel”')).toBeVisible()
    const items = await stored(page)
    expect([items.F1!.parentId, items.n3!.parentId]).toEqual(['NB', 'NB'])
  })

  test('tag choices survive a remote tag change', async ({ page }) => {
    await seed(page)
    const other = await secondTab(page)
    await treeCheck(page, 'Alpha').click()
    await treeCheck(page, 'Beta').click()
    await treeAction(page, 'Edit tags…')
    const dialog = page.getByRole('dialog', { name: 'Tags' })
    // Every selected item has "draft", so the next state after "leave" is "remove".
    const draft = dialog.getByRole('button', { name: /^draft,/ })
    await draft.click()
    await expect(draft).toHaveAccessibleName('draft, on 2 of 2, remove from all')

    await itemMenu(other, 'Alpha', 'Edit tags…')
    await other.getByRole('dialog', { name: 'Tags' }).getByRole('textbox').fill('urgent')
    await other.keyboard.press('Enter')
    await other.getByRole('button', { name: 'Save tags' }).click()
    await expect(toast(other, 'Updated tags on “Alpha”')).toBeVisible()

    await expect(dialog.getByRole('button', { name: /^urgent,/ })).toHaveAccessibleName(
      'urgent, on 1 of 2, leave as is',
    )
    await expect(draft).toHaveAccessibleName('draft, on 2 of 2, remove from all')
    await dialog.getByRole('button', { name: 'Save tags' }).click()
    await expect(toast(page, 'Updated tags on 2 items')).toBeVisible()
    const items = await stored(page)
    expect(items.n1!.tags).toEqual(['keep', 'urgent'])
    expect(items.n2!.tags).toEqual(['review'])
  })
})

test.describe('layouts', () => {
  test('bulk toolbars at phone, tablet and desktop widths', async ({ page }) => {
    await seed(page)
    const actions = ['move', 'tags', 'favourites', 'export', 'move to trash']
    for (const width of [320, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 })
      const head = browser(page).locator('.browser-head')
      const row = browser(page).getByRole('button', { name: /^Projects/ })
      await expect(row).toBeVisible()
      const before = { head: await head.boundingBox(), row: await row.boundingBox() }

      await browserCheck(page, 'Projects').click()
      await browserCheck(page, 'Loose').click()
      const toolbar = browserToolbar(page)
      await expect(toolbar).toContainText('2 items selected')
      // Showing the toolbar moves neither the header nor the rows.
      expect(await head.boundingBox()).toEqual(before.head)
      expect(await row.boundingBox()).toEqual(before.row)
      const fits = await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth)
      expect(fits, `toolbar fits at ${width}px`).toBe(true)

      // Every action is either a button or in the More menu.
      const reachable = (await toolbar.getByRole('button').allTextContents()).join(' ')
      const more = toolbar.getByRole('button', { name: 'More actions' })
      let menu = ''
      if (await more.count()) {
        await more.click()
        menu = (await page.getByRole('menuitem').allTextContents()).join(' ')
        await page.keyboard.press('Escape')
      }
      for (const action of actions)
        expect(`${reachable} ${menu}`.toLowerCase(), `${action} reachable at ${width}px`).toContain(
          action,
        )
      for (const box of await toolbar.getByRole('button').all()) {
        const size = await box.boundingBox()
        expect(Math.min(size!.width, size!.height)).toBeGreaterThanOrEqual(24)
      }
      await toolbar.getByRole('button', { name: 'Clear selection' }).click()
      await expect(toolbar).toHaveCount(0)
    }

    // In the tree, the checkbox takes the icon's place, so the title does not move.
    const title = treeRow(page, 'Alpha').locator('.tree-title')
    const before = await title.boundingBox()
    await treeCheck(page, 'Alpha').click()
    await expect(treeRow(page, 'Alpha')).toHaveAttribute('aria-selected', 'true')
    expect(await title.boundingBox()).toEqual(before)
  })

  test('the bottom selection bar never covers rows', async ({ page }) => {
    const rows: Row[] = Array.from({ length: 60 }, (_, i) => ({
      id: `n${i}`,
      title: `Note ${String(i).padStart(2, '0')}`,
    }))
    await seed(page, rows)
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 600 })
      await browserCheck(page, 'Note 00').click()
      const toolbar = browserToolbar(page)
      await expect(toolbar).toContainText('1 item selected')
      const body = browser(page).locator('.browser-body')
      await body.evaluate((el) => (el.scrollTop = el.scrollHeight))
      const last = browser(page).getByRole('button', { name: /^Note 59/ })
      await expect(last).toBeInViewport()
      const bar = (await toolbar.boundingBox())!
      const row = (await last.boundingBox())!
      expect(row.y + row.height, `last row above the bar at ${width}px`).toBeLessThanOrEqual(bar.y)
      // The row is what a pointer at its centre reaches, not the bar.
      const hit = await last.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        return !!top && el.contains(top)
      })
      expect(hit).toBe(true)
      await toolbar.getByRole('button', { name: 'Clear selection' }).click()
      await body.evaluate((el) => (el.scrollTop = 0))
    }
  })

  test('selected and active tree rows look different in both themes', async ({ page }) => {
    await seed(page)
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => {
        const settings = JSON.parse(localStorage.getItem('paperleaf.settings') ?? '{}')
        localStorage.setItem('paperleaf.settings', JSON.stringify({ ...settings, theme: t }))
      }, theme)
      await page.reload()
      await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark)/)
      await treeRow(page, 'Alpha').click()
      await expect(treeRow(page, 'Alpha')).toHaveAttribute('aria-current', 'page')
      await treeCheck(page, 'Beta').click()
      await expect(treeRow(page, 'Beta')).toHaveAttribute('aria-selected', 'true')
      // Hover changes the background, so read the colours with the pointer away.
      await page.mouse.move(1, 1)
      const look = (name: string) =>
        treeRow(page, name).evaluate((el) => {
          const style = getComputedStyle(el)
          return `${style.backgroundColor} ${style.boxShadow} ${style.fontWeight}`
        })
      const [active, selected, plain] = [
        await look('Alpha'),
        await look('Beta'),
        await look('Gamma'),
      ]
      expect(
        new Set([active, selected, plain]).size,
        `${theme}: ${active} | ${selected} | ${plain}`,
      ).toBe(3)
    }
  })
})

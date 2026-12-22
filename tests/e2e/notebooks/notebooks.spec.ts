import { expect, type Locator, type Page } from '@playwright/test'
import { test } from '@playwright/test'
import { createNote, openApp } from '../support/app'

async function palette(page: Page, command: string) {
  await page.keyboard.press('ControlOrMeta+k')
  const dialog = page.getByRole('dialog', { name: 'Search and commands' })
  await dialog.getByRole('textbox', { name: /Search documents/ }).fill(command)
  await expect(dialog.getByRole('option', { name: command }).first()).toBeVisible()
  await dialog.getByRole('option', { name: command }).first().click()
}

/** Opens the New Note dialog and picks a note type. */
async function newNote(page: Page, title: string, type: RegExp) {
  await palette(page, 'New note…')
  const dialog = page.getByRole('dialog', { name: 'New note' })
  await dialog.getByRole('textbox', { name: 'Note title' }).fill(title)
  await dialog.getByRole('radio', { name: type }).click()
  return dialog
}

/** Opens the New Notebook dialog and picks a template. */
async function newNotebook(page: Page, title: string, template: RegExp) {
  await palette(page, 'New notebook…')
  const dialog = page.getByRole('dialog', { name: 'New notebook' })
  await dialog.getByRole('textbox', { name: 'Notebook title' }).fill(title)
  await dialog.getByRole('radio', { name: template }).click()
  return dialog
}

async function scribble(page: Page, canvas: Locator, y = 160) {
  await canvas.evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await page.waitForTimeout(150)
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + 120, box.y + y)
  await page.mouse.down()
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + 120 + i * 18, box.y + y + (i % 2) * 8)
  await page.mouse.up()
}

const pageSection = (page: Page, n: number) => page.locator(`section.ink-page`).nth(n - 1)

test('standalone handwritten note: full ruled pages, strokes persist, Ctrl+Z', async ({ page }) => {
  await openApp(page)
  const dialog = await newNote(page, 'Field notes', /Handwritten note/)
  await expect(dialog.getByRole('radio', { name: 'Ruled' })).toHaveAttribute('aria-checked', 'true')
  await dialog.getByRole('button', { name: 'Create note' }).click()

  await expect(page.getByRole('toolbar', { name: 'Handwriting tools' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Bold' })).toHaveCount(0)
  await expect(page.getByRole('radio', { name: 'Write' })).toBeDisabled()
  const first = pageSection(page, 1)
  await expect(first.locator('.ink-surface')).toHaveAttribute('data-paper', 'ruled')

  // It lives at the library root, not inside a notebook.
  const tree = page.getByRole('tree')
  await expect(tree.getByRole('treeitem', { name: /Field notes/ })).toHaveAttribute(
    'aria-level',
    '1',
  )

  const canvas = page.getByRole('img', { name: /^Page 1 with/ })
  await scribble(page, canvas)
  await expect(canvas).toHaveAttribute('aria-label', /with 1 stroke\b/)
  await page.waitForTimeout(600)
  await scribble(page, canvas, 260)
  await expect(canvas).toHaveAttribute('aria-label', /with 2 strokes/)

  await page.keyboard.press('Control+z')
  await expect(canvas).toHaveAttribute('aria-label', /with 1 stroke\b/)
  await page.keyboard.press('Control+y')
  await expect(canvas).toHaveAttribute('aria-label', /with 2 strokes/)

  await expect(page.getByText('Saving…')).toBeVisible()
  await expect(page.getByText('Saved on this device')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('img', { name: /^Page 1 with 2 strokes/ })).toBeVisible()
})

test('version history lists and restores versions of each handwritten page', async ({ page }) => {
  await openApp(page)
  page.on('dialog', (dialog) => void dialog.accept())
  const dialog = await newNote(page, 'Versions', /Handwritten note/)
  await dialog.getByRole('button', { name: 'Create note' }).click()
  const canvas = page.getByRole('img', { name: /^Page 1 with/ })
  await scribble(page, canvas)
  await expect(canvas).toHaveAttribute('aria-label', /with 1 stroke\b/)
  await expect(page.getByText('Saved on this device')).toBeVisible()

  // History follows the page in view, not the (textless) note.
  await page.getByRole('button', { name: 'Outline and properties' }).click()
  await page.getByRole('tab', { name: 'History' }).click()
  const panel = page.getByRole('tabpanel', { name: 'History' })
  await expect(panel.getByRole('combobox', { name: 'Versions of' })).toContainText('Page 1')
  await panel.getByRole('button', { name: 'Save a version now' }).click()
  await expect(panel.getByText('Saved manually · 1 stroke')).toBeVisible()

  await page.waitForTimeout(600)
  await scribble(page, canvas, 260)
  await expect(canvas).toHaveAttribute('aria-label', /with 2 strokes/)
  await expect(page.getByText('Saved on this device')).toBeVisible()

  await panel
    .getByRole('button', { name: /^Restore version from/ })
    .first()
    .click()
  await expect(canvas).toHaveAttribute('aria-label', /with 1 stroke\b/)
  await expect(panel.getByText('Before restore · 2 strokes')).toBeVisible()

  // The note itself is one of the choices too.
  await panel.getByRole('combobox', { name: 'Versions of' }).click()
  await expect(page.getByRole('option', { name: 'This note' })).toBeVisible()

  // Wait until the restored page is in IndexedDB before reloading.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number[]>((resolve) => {
            const request = indexedDB.open('paperleaf')
            request.onsuccess = () => {
              const db = request.result
              const all = db.transaction('documents').objectStore('documents').getAll()
              all.onsuccess = () => {
                db.close()
                resolve(
                  (
                    all.result as {
                      content?: { content?: { type: string; attrs?: { strokes?: unknown[] } }[] }
                    }[]
                  )
                    .flatMap((doc) => doc.content?.content ?? [])
                    .filter((node) => node.type === 'inkBlock')
                    .map((node) => node.attrs?.strokes?.length ?? 0)
                    // Skip the sample library's blank handwritten page.
                    .filter((count) => count > 0),
                )
              }
            }
          }),
      ),
    )
    .toEqual([1])
  await page.reload()
  await expect(page.getByRole('img', { name: /^Page 1 with 1 stroke\b/ })).toBeVisible()
})

test('handwritten notebook: page, note and notebook paper inherit and override', async ({
  page,
}) => {
  await openApp(page)
  const dialog = await newNotebook(page, 'Sketches', /Handwritten notebook/)
  await dialog.getByRole('button', { name: 'Create notebook' }).click()
  // The template's first note is handwritten and opens straight away.
  await expect(pageSection(page, 1)).toBeVisible()

  // Notebook default: dotted.
  await page.getByRole('button', { name: 'Page settings' }).click()
  await page.getByRole('radio', { name: 'Notebook' }).click()
  await page.getByRole('radio', { name: 'Dotted' }).click()
  await expect(pageSection(page, 1).locator('.ink-surface')).toHaveAttribute('data-paper', 'dotted')

  // The note's own default beats the notebook's.
  await page.getByRole('radio', { name: 'This note' }).click()
  await page.getByRole('radio', { name: 'Wide' }).click()
  await expect(pageSection(page, 1).locator('.ink-surface')).toHaveAttribute('data-paper', 'wide')

  // An explicit page override wins, and can be reset to inherit again.
  await page.getByRole('radio', { name: 'This page' }).click()
  await page.getByRole('radio', { name: 'Grid' }).click()
  await expect(pageSection(page, 1).locator('.ink-surface')).toHaveAttribute('data-paper', 'grid')
  await page.getByRole('button', { name: 'Use note settings' }).click()
  await expect(pageSection(page, 1).locator('.ink-surface')).toHaveAttribute('data-paper', 'wide')
  await page.getByRole('radio', { name: 'Grid' }).click()
  await page.keyboard.press('Escape')

  // A page added after it inherits its paper.
  await page.getByRole('button', { name: 'Add page' }).click()
  await expect(page.locator('section.ink-page')).toHaveCount(2)
  await expect(pageSection(page, 2).locator('[data-paper]').first()).toHaveAttribute(
    'data-paper',
    'grid',
  )

  // Duplicate, reorder and delete pages.
  await scribble(page, page.getByRole('img', { name: /^Page 1 with/ }))
  await page.getByRole('button', { name: 'Actions for page 1', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Duplicate page' }).click()
  await expect(page.locator('section.ink-page')).toHaveCount(3)
  await expect(page.getByRole('img', { name: /^Page 2 with 1 stroke\b/ })).toBeAttached()
  const order = () =>
    page
      .locator('section.ink-page')
      .evaluateAll((list) => list.map((el) => el.getAttribute('data-page-id')))
  const [a, b, c] = await order()
  await page.getByRole('button', { name: 'Actions for page 3', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Move up' }).click()
  await expect.poll(order).toEqual([a, c, b])
  await page.getByRole('button', { name: 'Actions for page 3', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Delete page' }).click()
  await expect.poll(order).toEqual([a, c])
})

test('handwritten pages are virtualised: canvases only near the viewport', async ({ page }) => {
  await openApp(page)
  const dialog = await newNote(page, 'Long note', /Handwritten note/)
  await dialog.getByRole('button', { name: 'Create note' }).click()
  await expect(pageSection(page, 1)).toBeVisible()
  for (let i = 0; i < 7; i++) await page.getByRole('button', { name: 'Add page' }).click()
  await expect(page.locator('section.ink-page')).toHaveCount(8)
  await page.locator('.ink-desk').evaluate((el) => el.scrollTo({ top: 0 }))
  await page.waitForTimeout(300)
  const canvases = await page.locator('section.ink-page canvas').count()
  expect(canvases).toBeGreaterThan(0)
  expect(canvases / 2).toBeLessThanOrEqual(4)
  const sized = await page
    .locator('section.ink-page canvas.ink-live')
    .evaluateAll((list) => list.filter((c) => (c as HTMLCanvasElement).width > 0).length)
  expect(sized).toBeLessThanOrEqual(1)
})

test('manuscript: ordered chapters, contents, word count and settings', async ({ page }) => {
  await openApp(page)
  const dialog = await newNotebook(page, 'My Novel', /Manuscript/)
  await dialog.getByRole('textbox', { name: 'Author' }).fill('A. Writer')
  await dialog.getByRole('button', { name: 'Create notebook' }).click()
  const content = page.getByRole('textbox', { name: 'Document content' })
  await expect(content).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Document title' })).toHaveValue('Chapter 1')
  await content.click()
  await page.keyboard.type('It was a quiet harbour town.')

  for (const expected of ['Chapter 2', 'Chapter 3']) {
    await page.getByRole('button', { name: 'New', exact: true }).click()
    await page.getByRole('menuitem', { name: /^Chapter/ }).click()
    await expect(page.getByRole('textbox', { name: 'Document title' })).toHaveValue(expected)
  }

  const tree = page.getByRole('tree')
  const manuscript = tree.getByRole('treeitem', { name: /My Novel/ })
  await expect(manuscript).toBeVisible()
  const chapters = tree.getByRole('treeitem', { name: /^Chapter \d/ })
  await expect(chapters).toHaveText([/Chapter 1/, /Chapter 2/, /Chapter 3/])

  // Contents with a combined word count in the side panel.
  await page.keyboard.press('ControlOrMeta+Alt+o')
  await expect(page.getByRole('heading', { name: 'My Novel · contents' })).toBeVisible()
  await expect(page.getByText(/6 words in the manuscript/)).toBeVisible()

  // Settings stay editable after creation.
  await manuscript.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Manuscript settings…' }).click()
  const settings = page.getByRole('dialog', { name: 'Notebook settings' })
  await expect(settings.getByRole('radio', { name: /Manuscript/ })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await expect(settings.getByRole('textbox', { name: 'Author' })).toHaveValue('A. Writer')
  await settings.getByRole('switch', { name: 'Page numbers' }).click()
  await settings.getByRole('button', { name: 'Save' }).click()
  await expect(settings).toBeHidden()
})

test('handwritten manuscript chapters open as page stacks', async ({ page }) => {
  await openApp(page)
  const dialog = await newNotebook(page, 'Sketchbook novel', /Manuscript/)
  await dialog.getByRole('radio', { name: 'Handwritten', exact: true }).click()
  await expect(dialog.getByRole('radio', { name: 'Ruled' })).toHaveAttribute('aria-checked', 'true')
  await dialog.getByRole('button', { name: 'Create notebook' }).click()
  await expect(page.getByRole('toolbar', { name: 'Handwriting tools' })).toBeVisible()
  await expect(pageSection(page, 1)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Page settings' })).toBeVisible()
})

test('mixed notebook: typed note gains a handwritten page', async ({ page }) => {
  await openApp(page)
  const dialog = await newNotebook(page, 'Lab book', /Mixed notebook/)
  await dialog.getByRole('button', { name: 'Create notebook' }).click()
  await expect(page.getByRole('textbox', { name: 'Document content' })).toBeVisible()
  await page.getByRole('button', { name: 'New', exact: true }).click()
  await page.getByRole('menuitem', { name: /Handwritten page/ }).click()
  await expect(page.getByRole('toolbar', { name: 'Handwriting tools' })).toBeVisible()
  await expect(page.locator('section.ink-page')).toHaveCount(1)
})

test('a library from before notebooks and books were unified opens intact', async ({ page }) => {
  // Serve an empty page on the app's origin to write a version-2 database
  // (with a handwritten book) before the app opens and upgrades it.
  await page.route('**/__legacy-seed', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>seed</title>' }),
  )
  await page.goto('/__legacy-seed')
  await page.evaluate(async () => {
    localStorage.setItem('paperleaf.seeded', '1')
    const base = {
      favorite: false,
      tags: [] as string[],
      createdAt: 1,
      updatedAt: 1,
      lastOpenedAt: null,
      trashedAt: null,
    }
    const items = [
      {
        ...base,
        id: 'b1',
        kind: 'book',
        bookMode: 'handwritten',
        title: 'Old book',
        parentId: null,
        order: 1024,
        favorite: true,
      },
      { ...base, id: 'c1', kind: 'chapter', title: 'Chapter 1', parentId: 'b1', order: 1024 },
      {
        ...base,
        id: 'p1',
        kind: 'page',
        surface: 'ink',
        title: 'Page 1',
        parentId: 'c1',
        order: 1024,
      },
    ]
    const ink = {
      type: 'doc',
      content: [
        {
          type: 'inkBlock',
          attrs: { id: 'i1', height: 1123, strokes: [], conversions: [], paper: null },
        },
      ],
    }
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('paperleaf', 20) // Dexie stores version × 10.
      request.onupgradeneeded = () => {
        const db = request.result
        db.createObjectStore('documents', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt')
        const store = db.createObjectStore('items', { keyPath: 'id' })
        for (const key of ['parentId', 'kind', 'updatedAt', 'lastOpenedAt', 'trashedAt'])
          store.createIndex(key, key)
        const versions = db.createObjectStore('versions', { keyPath: 'id', autoIncrement: true })
        versions.createIndex('documentId', 'documentId')
        versions.createIndex('createdAt', 'createdAt')
        db.createObjectStore('models', { keyPath: 'id' })
      }
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction(['items', 'documents'], 'readwrite')
        for (const item of items) tx.objectStore('items').put(item)
        for (const id of ['c1', 'p1'])
          tx.objectStore('documents').put({
            id,
            title: id,
            content: id === 'p1' ? ink : { type: 'doc', content: [] },
            updatedAt: 1,
          })
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => reject(tx.error)
      }
      request.onerror = () => reject(request.error)
    })
  })

  await openApp(page)
  const tree = page.getByRole('tree')
  const notebook = tree.getByRole('treeitem', { name: /Old book/ })
  // The book is now a manuscript notebook; its favourite and chapter remain.
  await expect(notebook).toHaveAccessibleName('Old book, Manuscript, favourite')
  await notebook.click()
  await tree.getByRole('treeitem', { name: /Chapter 1/ }).click()
  await expect(page.getByRole('toolbar', { name: 'Handwriting tools' })).toBeVisible()
  await expect(pageSection(page, 1)).toBeVisible()
  await page.getByRole('button', { name: 'Favourites' }).click()
  await expect(page.getByRole('button', { name: 'Old book Manuscript' })).toBeVisible()
})

test('exporting a handwritten note to Markdown keeps the handwriting as images', async ({
  page,
}) => {
  await openApp(page)
  const dialog = await newNote(page, 'Sketch', /Handwritten note/)
  await dialog.getByRole('button', { name: 'Create note' }).click()
  await expect(pageSection(page, 1)).toBeVisible()
  const row = page.getByRole('tree').getByRole('treeitem', { name: /Sketch/ })
  await row.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Export' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Markdown' }).click()
  expect((await download).suggestedFilename()).toBe('Sketch.zip')
  await expect(page.getByText('Markdown downloaded as a .zip')).toBeVisible()
})

test('every + offers note, notebook and folder; manuscripts offer chapters', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await openApp(page)
  await page.getByRole('button', { name: 'Create in library' }).click()
  const menu = page.getByRole('menu')
  for (const name of [/^Note /, /^Notebook /, /^Folder /]) {
    await expect(menu.getByRole('menuitem', { name })).toBeVisible()
  }
  await expect(menu.getByRole('menuitem', { name: /^Book/ })).toHaveCount(0)
  await menu.getByRole('menuitem', { name: /^Notebook / }).click()
  await expect(page.getByRole('dialog', { name: 'New notebook' })).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByText('The Salt Archive').first().click()
  await page.getByRole('button', { name: 'Create in library' }).click()
  await expect(menu.getByRole('menuitem').first()).toHaveText(/^Chapter/)
  await page.keyboard.press('Escape')

  await createNote(page)
  await page.getByRole('button', { name: 'New document' }).click()
  await menu.getByRole('menuitem', { name: /^Note / }).click()
  const noteDialog = page.getByRole('dialog', { name: 'New note' })
  for (const type of [/Typed note/, /Handwritten note/, /Mixed note/]) {
    await expect(noteDialog.getByRole('radio', { name: type })).toBeVisible()
  }
})

test('narrow screens can reach every handwriting tool', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await openApp(page)
  const dialog = await newNote(page, 'Pocket notes', /Handwritten note/)
  await dialog.getByRole('button', { name: 'Create note' }).click()
  const toolbar = page.getByRole('toolbar', { name: 'Handwriting tools' })
  await expect(toolbar).toBeVisible()
  const dock = page.getByRole('button', { name: 'Dock handwriting toolbar' })
  const inView = async () => {
    const box = (await dock.boundingBox())!
    return box.x >= 0 && box.x + box.width <= 390
  }
  expect(await inView()).toBe(false)
  const strip = toolbar.locator('.ink-strip')
  while (await toolbar.locator('.ink-scroll.end').isVisible()) {
    await toolbar.locator('.ink-scroll.end').click()
    await page.waitForTimeout(350)
  }
  await expect.poll(inView).toBe(true)
  await strip.evaluate((el) => (el.scrollLeft = 0))
  await strip.hover()
  await page.mouse.wheel(0, 600)
  await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
})

import { expect, type Page, test } from '@playwright/test'
import {
  canvas,
  conflict,
  editor,
  flush,
  returnToTab,
  changeStored,
  openTab,
  recoveries,
  storedRows,
  saved,
  seedDocument,
  drawStroke,
  title,
  writeText,
} from '../support/documentTabs'
import { area, line, onSurface, openInk, penLine, penMove } from '../support/ink'
import { pointerInput, storedStrokes } from '../support/pointer'

test('library from an earlier version opens and saves', async ({ page }) => {
  await seedDocument(page)
  await writeText(page, 'modern')
  expect((await storedRows(page))[0]?.rev?.n).toBe(1)
})

test('legacy recovery journal is offered as a conflict', async ({ page }) => {
  await seedDocument(page, 0, true)
  await expect(recoveries(page)).toContainText('Conflicting edits')
  await recoveries(page).getByText('Review conflict').click()
  await expect(conflict(page)).toBeVisible()
  await expect(editor(page)).toHaveText('previous')
  expect(await page.evaluate(() => localStorage.getItem('paperleaf.recovery'))).toContain(
    'previous',
  )
})

test('idle tab refreshes when another tab saves and undo after a refresh does not restore the old text', async ({
  page,
}) => {
  await seedDocument(page)
  const b = await openTab(page)
  await writeText(b, 'before')
  await expect(editor(page)).toHaveText('before')
  const original = await editor(b).elementHandle()
  await writeText(page, 'after')
  await expect(editor(b)).toHaveText('after', { timeout: 1000 })
  expect(await original!.evaluate((node) => node.isConnected)).toBe(true)
  await editor(b).press('Control+z')
  await expect(editor(b)).toHaveText('after')
  await saved(b)
})

test('simultaneous saves commit exactly one', async ({ page }) => {
  await seedDocument(page)
  const b = await openTab(page)
  await Promise.all([editor(page).fill('alpha'), editor(b).fill('beta')])
  await Promise.all([flush(page), flush(b)])
  await expect
    .poll(
      async () => Number(await conflict(page).isVisible()) + Number(await conflict(b).isVisible()),
    )
    .toBe(1)
  const loser = (await conflict(page).isVisible()) ? page : b
  await saved(loser === page ? b : page)
  const [stored] = await storedRows(page)
  expect(stored?.rev?.n).toBe(1)
  const mine = await editor(loser).innerText()
  expect(JSON.stringify(stored?.content)).not.toContain(mine)
  expect(await loser.evaluate(() => JSON.stringify(localStorage))).toContain(mine)
})

async function openConflict(page: Page, fail?: string) {
  await seedDocument(page)
  const b = await openTab(page, { silent: true, fail })
  await writeText(page, 'alpha')
  await editor(b).fill('beta')
  await flush(b)
  await expect(conflict(b)).toBeVisible()
  return b
}

for (const keep of [true, false]) {
  test(
    keep
      ? 'keep my version keeps theirs in history'
      : 'use the other version keeps mine in history',
    async ({ page }) => {
      const b = await openConflict(page)
      b.on('dialog', (dialog) => void dialog.accept())
      await b.getByText(keep ? 'Keep my version' : 'Use the other version', { exact: true }).click()
      await saved(b)
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await expect(editor(page)).toHaveText(keep ? 'beta' : 'alpha')
      await expect(editor(b)).toHaveText(keep ? 'beta' : 'alpha')
      const versions = (await storedRows(page, 'versions')).filter(
        (row) => row.reason === 'conflict',
      )
      await b.getByRole('button', { name: 'Outline and properties' }).click()
      await b.getByRole('tab', { name: 'History' }).click()
      await expect(b.getByText(/Before conflict/)).toBeVisible()
      expect(versions).toHaveLength(1)
      expect(JSON.stringify(versions[0]?.content)).toContain(keep ? 'alpha' : 'beta')
    },
  )
}

test('conflict is detected with no messages and failed version write keeps the conflict', async ({
  page,
}) => {
  const b = await openConflict(page, 'versions')
  b.on('dialog', (dialog) => void dialog.accept())
  for (const name of ['Keep my version', 'Use the other version']) {
    await b.getByText(name, { exact: true }).click()
    await expect(b.getByText(/Could not save this choice/)).toBeVisible()
    await expect(conflict(b)).toBeVisible()
    expect(JSON.stringify(await storedRows(page))).toContain('alpha')
    expect(await storedRows(page, 'operations')).toHaveLength(0)
  }
})

test('presence shows a document open in another tab', async ({ page }) => {
  await seedDocument(page)
  const b = await openTab(page)
  await expect(page.getByText('Also open in another tab')).toBeVisible()
  await expect(b.getByText('Also open in another tab')).toBeVisible()
  await b.close()
  // A busy browser can need several seconds to really close a tab. Until then the tab is still open.
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const { held } = await navigator.locks.query()
          return held!.filter(({ name }) => name!.startsWith('paperleaf.tab.')).length
        }),
      { timeout: 20_000 },
    )
    .toBe(1)
  await expect(page.getByText('Also open in another tab')).toHaveCount(0)
})

test('older-build write is detected', async ({ page }) => {
  await seedDocument(page)
  await writeText(page, 'verified')
  const b = await openTab(page)
  await editor(b).fill('dirty')
  await changeStored(page, 'older')
  await Promise.all([returnToTab(page), flush(b)])
  await expect(editor(page)).toHaveText('older')
  await expect(conflict(b)).toBeVisible()
  for (const p of [page, b])
    await expect(p.getByRole('alert').filter({ hasText: 'older version' })).toBeVisible()
})

test('backup replacement during editing asks other tabs to reload without messages', async ({
  page,
}) => {
  await seedDocument(page)
  const b = await openTab(page, { silent: true })
  await changeStored(page, 'replace')
  await title(b).fill('pending title')
  await editor(b).fill('pending body')
  await flush(b)
  await expect(b.getByRole('alert')).toContainText('library was replaced')
  const journal = await b.evaluate(() => JSON.stringify(localStorage))
  expect(journal).toContain('pending title')
  expect(journal).toContain('pending body')
  expect(JSON.stringify(await storedRows(page))).not.toContain('pending')
})

test('concurrent title changes', async ({ page }) => {
  await seedDocument(page)
  const b = await openTab(page, { silent: true })
  await title(page).fill('First title')
  await saved(page)
  await title(b).fill('Second title')
  await returnToTab(b)
  await expect(b.getByText(/Renamed to/)).toBeVisible()
  await expect(title(b)).toHaveValue('Second title')
  await b.getByText('Keep mine', { exact: true }).click()
  await saved(b)
  await returnToTab(page)
  await expect(title(page)).toHaveValue('Second title')
  expect((await storedRows(page))[0]?.title).toBe('Second title')
})

test('unsaved title survives a reload and a remote rename', async ({ page }) => {
  await seedDocument(page)
  const b = await openTab(page, { fail: 'items' })
  await title(b).fill('My draft')
  await expect(b.getByText('Not saved: storage error')).toBeVisible()
  await changeStored(page, 'rename')
  await b.evaluate(() => sessionStorage.setItem('resume', '1'))
  await b.reload()
  await expect(recoveries(b)).toContainText('My draft')
  await recoveries(b).getByText('Keep mine').click()
  await expect(title(b)).toHaveValue('My draft')
})

test('deleting forever does not resurrect and save as a new note', async ({ page }) => {
  await seedDocument(page)
  const b = await openTab(page, { silent: true })
  await changeStored(page, 'delete')
  await editor(b).fill('survive')
  await flush(b)
  await expect(b.getByText('Save as a new note')).toBeVisible()
  b.once('dialog', (dialog) => void dialog.dismiss())
  await b.getByText('Discard', { exact: true }).click()
  await b.getByText('Save as a new note').click()
  await saved(b)
  await expect(editor(b)).toHaveText('survive')
  const docs = await storedRows(page)
  expect(docs).toHaveLength(1)
  expect(docs[0]?.id).not.toBe('note')
})

for (const deleted of [false, true]) {
  test(
    deleted
      ? 'deletion during IME composition keeps the text'
      : 'IME composition is not interrupted',
    async ({ page }) => {
      await seedDocument(page)
      const b = await openTab(page)
      const cdp = await b.context().newCDPSession(b)
      await editor(b).focus()
      await cdp.send('Input.imeSetComposition', {
        text: 'draft',
        selectionStart: 5,
        selectionEnd: 5,
      })
      if (deleted) {
        await changeStored(page, 'delete')
        await returnToTab(b)
      } else await writeText(page, 'another')
      await expect(
        b.getByText(/Finish what you are doing|It will update when you finish/),
      ).toBeVisible()
      await cdp.send('Input.insertText', { text: 'composed' })
      if (deleted) await b.getByText('Save as a new note').click()
      else await expect(conflict(b)).toBeVisible()
      await expect(editor(b)).toHaveText('composed')
    },
  )
}

for (const deleted of [false, true]) {
  test(
    deleted
      ? 'deletion during an active stroke keeps the stroke'
      : 'active stroke is not interrupted by another tab',
    async ({ page }) => {
      await seedDocument(page, 2)
      const b = await openTab(page, { pages: true })
      const original = await canvas(b).elementHandle()
      await drawStroke(b, 1, true)
      if (deleted) {
        await changeStored(page, 'delete', 'p1')
        await returnToTab(b)
      } else {
        await drawStroke(page)
        await expect(canvas(page)).toHaveAttribute('aria-label', /1 stroke/)
        await flush(page)
      }
      await expect(
        b.getByText(/Finish what you are doing|It will update when you finish/),
      ).toBeVisible()
      await b.mouse.up()
      await expect(canvas(b)).toHaveAttribute('aria-label', /1 stroke/)
      expect(await original!.evaluate((node) => node.isConnected)).toBe(true)
      if (deleted) {
        await b.getByText('Save as a new note').click()
        await expect
          .poll(async () =>
            JSON.stringify((await storedRows(page)).filter((row) => row.id.startsWith('note_'))),
          )
          .toContain('strokes')
      } else await expect(conflict(b)).toBeVisible()
    },
  )
}

test('recovery is offered only after the owning tab closes and two tabs recover the same entry once', async ({
  page,
}) => {
  await seedDocument(page)
  const b = await openTab(page, { fail: 'documents' })
  await editor(b).fill('rescue')
  await flush(b)
  await expect(b.getByText('Not saved: browser storage is full')).toBeVisible()
  const c = await openTab(page)
  await expect(c.getByText('Also open in another tab')).toBeVisible()
  await expect(recoveries(c)).toHaveCount(0)
  await b.close({ runBeforeUnload: false })
  for (const p of [page, c]) await expect(recoveries(p)).toBeVisible()
  await Promise.all(
    [page, c].map((p) => recoveries(p).getByText('Recover', { exact: true }).click()),
  )
  for (const p of [page, c]) await expect(editor(p)).toHaveText('rescue')
  expect(await storedRows(page, 'operations')).toHaveLength(1)
})

test('without Web Locks nothing is deleted or claimed closed', async ({ page }) => {
  await seedDocument(page)
  const b = await openTab(page, { fail: 'documents', noLocks: true, silent: true })
  await editor(b).fill('rescue')
  await flush(b)
  await expect(b.getByText('Not saved: browser storage is full')).toBeVisible()
  const c = await openTab(page, { noLocks: true })
  await expect(c.getByText('Also open in another tab')).toHaveCount(0)
  await expect(recoveries(c)).toContainText('may belong to another open tab')
  await recoveries(c).getByText('Recover', { exact: true }).click()
  await expect(editor(c)).toHaveText('rescue')
  expect(await c.evaluate(() => JSON.stringify(localStorage))).toContain('rescue')
})

test('concurrent resolution in two tabs preserves all three texts', async ({ page }) => {
  await seedDocument(page)
  const b = await openTab(page, { silent: true }),
    c = await openTab(page, { silent: true })
  await writeText(page, 'first')
  await Promise.all(
    [b, c].map(async (p, j) => {
      await editor(p).fill(j ? 'third' : 'second')
      await flush(p)
      await expect(conflict(p)).toBeVisible()
      p.on('dialog', (d) => void d.accept())
    }),
  )
  await Promise.all([b, c].map((p) => p.getByText('Keep my version', { exact: true }).click()))
  await expect
    .poll(async () => Number(await conflict(b).isVisible()) + Number(await conflict(c).isVisible()))
    .toBe(1)
  const versions = (await storedRows(page, 'versions')).filter((v) => v.reason === 'conflict')
  expect(versions).toHaveLength(1)
  expect(JSON.stringify(versions)).toContain('first')
  const loser = (await conflict(b).isVisible()) ? b : c
  const all = JSON.stringify(await storedRows(page)) + (await editor(loser).innerText())
  expect(all).toContain('second')
  expect(all).toContain('third')
})

test('handwritten pages conflict per page while other pages keep saving', async ({ page }) => {
  await seedDocument(page, 2)
  const b = await openTab(page, { pages: true, silent: true })
  await drawStroke(page)
  await flush(page)
  await saved(page)
  await drawStroke(b, 2)
  await flush(b)
  await saved(b)
  await drawStroke(b, 1, true)
  await b.mouse.up()
  await flush(b)
  await expect(conflict(b)).toBeVisible()
  await expect(b.getByRole('alert')).toContainText('Page 1 changed')
  await drawStroke(b, 2)
  await flush(b)
  await expect
    .poll(async () => (await storedRows(b)).find((row) => row.id === 'p2')?.rev?.n)
    .toBe(2)
})

test('undo after a page refresh does not restore removed strokes', async ({ page }) => {
  await seedDocument(page, 1)
  const b = await openTab(page, { pages: true })
  await drawStroke(b)
  await flush(b)
  await expect(canvas(page)).toHaveAttribute('aria-label', /1 stroke/)
  await drawStroke(page)
  await flush(page)
  await expect(canvas(b)).toHaveAttribute('aria-label', /2 strokes/)
  await b.keyboard.press('Control+z')
  await expect(canvas(b)).toHaveAttribute('aria-label', /2 strokes/)
})

test('merge restore keeps both versions of an existing document', async ({ page }) => {
  await seedDocument(page)
  const b = await openTab(page)
  await writeText(page, 'original')
  await expect(editor(b)).toHaveText('original')
  const backup = {
    format: 'paperleaf-backup',
    version: 1,
    createdAt: 1,
    items: await storedRows(page, 'items'),
    documents: [
      {
        ...(await storedRows(page))[0],
        content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'restored' }] }],
        },
      },
    ],
    versions: [],
  }
  await page.keyboard.press('Control+,')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByText('Storage and backup').click()
  for (let j = 0; j < 3; j++) {
    await settings.locator('input[type=file]').setInputFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(backup)),
    })
    const replace = settings.getByLabel(/Replace existing documents/)
    await expect(replace).toBeVisible()
    if (j === 2) await replace.check()
    await settings.getByRole('button', { name: 'Restore', exact: true }).click()
    await expect(replace).toHaveCount(0)
    expect(
      (await storedRows(page, 'items')).filter((row) => row.title === 'Shared (from backup)'),
    ).toHaveLength(1)
    await expect(editor(b)).toHaveText(j === 2 ? 'restored' : 'original')
  }
  expect((await storedRows(page, 'versions')).filter((v) => v.reason === 'restore')).toHaveLength(1)
})

test('large notebook revalidates only loaded pages', async ({ page }) => {
  await seedDocument(page, 300)
  const b = await openTab(page, { pages: true, silent: true })
  const last = page.locator('section.ink-page').last()
  await last.scrollIntoViewIfNeeded()
  await expect(canvas(page, 300)).toBeVisible()
  await drawStroke(page, 300)
  await expect(canvas(page, 300)).toHaveAttribute('aria-label', /1 stroke/)
  await flush(page)
  await saved(page)
  await changeStored(page, 'rename')
  await b.evaluate(() => {
    const original = IDBObjectStore.prototype.get
    const reads: string[] = []
    Object.assign(window, { reads })
    IDBObjectStore.prototype.get = function (key) {
      if (this.name === 'documents') reads.push(String(key))
      return original.call(this, key)
    }
    performance.mark('start')
    window.dispatchEvent(new Event('focus'))
  })
  await expect(b.getByRole('tab', { name: /Other title/ })).toBeVisible()
  const info = await b.evaluate(async () => ({
    reads: Reflect.get(window, 'reads') as string[],
    time: performance.measure('refresh', 'start').duration,
    locks: (await navigator.locks.query()).held?.filter((row) => row.name?.startsWith('paperleaf.'))
      .length,
  }))
  console.log('300 pages', info)
  expect(info.reads.length).toBeGreaterThan(0)
  expect(info.reads.length).toBeLessThan(20)
  expect(info.reads).not.toContain('p300')
  expect(info.locks).toBe(4)
  await b.locator('section.ink-page').last().scrollIntoViewIfNeeded()
  await expect(canvas(b, 300)).toHaveAttribute('aria-label', /1 stroke/)
})

test('Smart Pen preview converts only the unchanged selection', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('paperleaf.settings', JSON.stringify({ allowSimulation: true })),
  )
  await seedDocument(page, 1)
  await page.getByRole('button', { name: /Smart Pen: handwriting to text/ }).click()
  await drawStroke(page)
  const convert = page.getByRole('button', { name: 'Convert to text' })
  await expect(convert).toBeVisible()
  await flush(page)
  await saved(page)
  await page.evaluate(async () => {
    const path = '/src/storage/db.ts',
      repo = '/src/features/documents/documentRepository.ts',
      revision = '/src/features/documents/revision.ts'
    const { db } = (await import(path)) as typeof import('@/storage/db')
    const { saveBodyChecked } = (await import(
      repo
    )) as typeof import('@/features/documents/documentRepository')
    const { baseOf } = (await import(revision)) as typeof import('@/features/documents/revision')
    const record = (await db.documents.get('p1'))!
    const base = baseOf(record)
    record.content.content![0]!.attrs!.strokes = []
    await saveBodyChecked(record, base)
  })
  await returnToTab(page)
  await expect(canvas(page)).toHaveAttribute('aria-label', /0 strokes/)
  await convert.click()
  await expect(page.getByText(/Recognize it again/)).toBeVisible()
  await page.reload()
  await expect(canvas(page)).toBeVisible()
  await page.getByRole('button', { name: /Smart Pen: handwriting to text/ }).click()
  await drawStroke(page)
  await convert.click()
  await expect(page.getByText('Handwriting converted to text')).toBeVisible()
})

test('navigation back rechecks stored changes', async ({ page }) => {
  await seedDocument(page)
  const b = await openTab(page, { silent: true })
  await b.evaluate(() =>
    window.addEventListener('pageshow', (e) =>
      sessionStorage.setItem('restored', String(e.persisted)),
    ),
  )
  await b.goto('/fixture')
  await writeText(page, 'while away')
  await b.goBack()
  await expect(editor(b)).toHaveText('while away')
  console.log('BFCache persisted', await b.evaluate(() => sessionStorage.getItem('restored')))
})

test('replacing the library broadcasts reload and retains both pending parts', async ({ page }) => {
  await seedDocument(page)
  const b = await openTab(page, { fail: 'documents' })
  const backup = {
    format: 'paperleaf-backup',
    version: 1,
    createdAt: 1,
    items: await storedRows(page, 'items'),
    documents: await storedRows(page),
    versions: [],
  }
  await page.keyboard.press('Control+,')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByText('Storage and backup').click()
  await settings.locator('input[type=file]').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  })
  await settings.getByLabel('Replace everything').check()
  await b.clock.install()
  await b.clock.pauseAt(new Date(Date.now() + 1000))
  await title(b).fill('held draft')
  await editor(b).fill('held body')
  page.once('dialog', (dialog) => void dialog.accept())
  await settings.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(b.getByRole('alert')).toContainText('library was replaced')
  const journal = await b.evaluate(() => JSON.stringify(localStorage))
  expect(journal).toContain('held draft')
  expect(journal).toContain('held body')
})

test('a deleted document merged back conflicts with its old editor', async ({ page }) => {
  await seedDocument(page)
  const b = await openTab(page)
  const backup = {
    format: 'paperleaf-backup',
    version: 1,
    createdAt: 1,
    items: await storedRows(page, 'items'),
    documents: await storedRows(page),
    versions: [],
  }
  await changeStored(page, 'delete')
  await editor(b).fill('local edits')
  await flush(b)
  await expect(b.getByText('Save as a new note')).toBeVisible()
  await page.keyboard.press('Control+,')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByText('Storage and backup').click()
  await settings.locator('input[type=file]').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  })
  await settings.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(conflict(b)).toBeVisible()
  await expect(editor(b)).toHaveText('local edits')
  expect(JSON.stringify(await storedRows(page))).not.toContain('local edits')
})

for (const action of ['trash', 'replace'] as const) {
  test(action + ' during a stroke preserves its final points', async ({ page }) => {
    await seedDocument(page, 1)
    const b = await openTab(page, { pages: true })
    await drawStroke(b, 1, true)
    await changeStored(page, action)
    await returnToTab(b)
    await expect(b.getByText(/Finish what you are doing/)).toBeVisible()
    await b.mouse.up()
    if (action === 'trash') {
      await expect(canvas(b)).toHaveCount(0)
      const record = (await storedRows(page)).find((row) => row.id === 'p1')
      expect(JSON.stringify(record?.content)).toContain('"p":[')
    } else {
      await expect(b.getByRole('alert').filter({ hasText: 'library was replaced' })).toBeVisible()
      await expect
        .poll(() =>
          b.evaluate(() =>
            Object.keys(localStorage)
              .filter((key) => key.endsWith('.p1'))
              .map((key) => localStorage.getItem(key))
              .join(''),
          ),
        )
        .toContain('"p":[')
    }
  })
}

/** Another tab saves `strokes` on page 1. This one is told only when it checks. */
async function remoteStrokes(page: Page, strokes: object[]) {
  await page.evaluate(
    (strokes) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('paperleaf')
        request.onsuccess = () => {
          const tx = request.result.transaction('documents', 'readwrite')
          const documents = tx.objectStore('documents')
          const read = documents.get('p1')
          read.onsuccess = () => {
            const record = read.result
            record.content.content[0].attrs.strokes = strokes
            record.updatedAt++
            record.rev = { n: (record.rev?.n ?? 0) + 1, token: 'remote', hash: undefined }
            documents.put(record)
          }
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error)
          request.result.close()
        }
      }),
    strokes,
  )
  await returnToTab(page)
}
const waiting = (page: Page) => page.getByText(/when you finish|Finish what you are doing/)

test('a palm that lifts does not end protection', async ({ page }) => {
  const surface = await openInk(page)
  const input = await pointerInput(page)
  const { at, finger } = await onSurface(surface)
  await input.pen('down', ...at(100, 100))
  await penMove(input, at(100, 100), at(150, 100))
  await remoteStrokes(page, [line('remote', 100, 300, 200, 300)])
  await expect(waiting(page)).toBeVisible()
  await input.touch('start', [finger(1, 400, 400)])
  await input.touch('end', [])
  await penMove(input, at(150, 100), at(200, 100))
  await expect(waiting(page)).toBeVisible()
  await expect(conflict(page)).toHaveCount(0)
  await input.pen('up', ...at(200, 100))
  await expect(conflict(page)).toBeVisible()
})

test('a remote change during an interrupted stroke gives a conflict with both versions', async ({
  page,
}) => {
  const surface = await openInk(page, { pages: 6 })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await input.pen('down', ...at(100, 100))
  await penMove(input, at(100, 100), at(200, 100))
  await remoteStrokes(page, [line('remote', 100, 300, 200, 300)])
  await expect(waiting(page)).toBeVisible()
  await page.locator('[data-scroll-root]').evaluate((el) => (el.scrollTop = el.scrollHeight))
  await expect(surface).toHaveCount(0)
  await input.pen('up', ...at(200, 100))
  await expect(conflict(page).or(page.getByRole('alert')).first()).toBeVisible()
  expect(await storedStrokes(page, 'p1')).toEqual([line('remote', 100, 300, 200, 300)])
  expect(
    await page.evaluate(() =>
      Object.entries(localStorage)
        .filter(([key]) => key.endsWith('.p1'))
        .map(([, value]) => value)
        .join(''),
    ),
  ).toContain('"p":[100,100')
})

test('a remote change during a discarded move simply refreshes the page', async ({ page }) => {
  const surface = await openInk(page, { strokes: [line('a', 100, 80, 200, 120)] })
  const input = await pointerInput(page)
  const { at, finger } = await onSurface(surface)
  await page.keyboard.press('l')
  await input.pen('down', ...at(80, 60))
  for (const to of [at(220, 60), at(220, 140), at(80, 140)]) await input.pen('move', ...to)
  await input.pen('up', ...at(80, 140))
  await input.touch('start', [finger(1, 150, 100)])
  await input.touch('move', [finger(1, 150, 200)])
  const remote = [line('a', 100, 80, 200, 120), line('b', 100, 300, 200, 300)]
  await remoteStrokes(page, remote)
  await expect(waiting(page)).toBeVisible()
  await input.touch('cancel', [])
  await expect(surface).toHaveAttribute('aria-label', /with 2 strokes/)
  await expect(conflict(page)).toHaveCount(0)
  expect(await storedStrokes(page, 'p1')).toEqual(remote)
})

test('a remote deletion during an interrupted stroke offers to keep it', async ({ page }) => {
  const surface = await openInk(page, { pages: 6 })
  const input = await pointerInput(page)
  const { at } = await onSurface(surface)
  await input.pen('down', ...at(100, 100))
  await penMove(input, at(100, 100), at(200, 100))
  await changeStored(page, 'delete', 'p1')
  await returnToTab(page)
  await expect(waiting(page)).toBeVisible()
  await page.locator('[data-scroll-root]').evaluate((el) => (el.scrollTop = el.scrollHeight))
  await input.pen('up', ...at(200, 100))
  await expect(page.getByRole('button', { name: /Save as a new/i })).toBeVisible()
})

/** Puts the text cursor below the handwriting area, which composing would replace otherwise. */
const placeCursor = (page: Page) => editor(page).press('Control+End')

/** Starts or ends composing text, as an input method does. */
const compose = (page: Page, type: 'compositionstart' | 'compositionend') =>
  editor(page).evaluate((el, type) => {
    el.dispatchEvent(new CompositionEvent(type, { bubbles: true }))
  }, type)

test('a stroke during text composition keeps the text protected', async ({ page }) => {
  await openInk(page, { pages: 0 })
  await placeCursor(page)
  await area(page).evaluate((el) => el.scrollIntoView({ block: 'start' }))
  const input = await pointerInput(page)
  const { at } = await onSurface(area(page))
  await compose(page, 'compositionstart')
  await penLine(input, at(100, 100), at(200, 100))
  await expect(area(page)).toHaveAttribute('aria-label', /with 1 stroke\b/)
  await changeStored(page, 'older')
  await returnToTab(page)
  await expect(waiting(page)).toBeVisible()
  await expect(conflict(page)).toHaveCount(0)
  await compose(page, 'compositionend')
  await expect(conflict(page)).toBeVisible()
})

test('closing the editor during composition does not leave the note protected', async ({
  page,
}) => {
  await openInk(page, { pages: 0 })
  await placeCursor(page)
  await compose(page, 'compositionstart')
  await page
    .locator('[role="tab"][data-tab-id="note"] .tab-close')
    .evaluate((el: HTMLElement) => el.click())
  await page.getByRole('treeitem', { name: /^Shared,/ }).click()
  await expect(editor(page)).toBeVisible()
  await changeStored(page, 'older')
  await returnToTab(page)
  await expect(editor(page)).toHaveText('older')
  await expect(waiting(page)).toHaveCount(0)
})

import { expect, test, type Page } from '@playwright/test'
import { openApp } from './helpers'

const editor = (page: Page) => page.getByRole('textbox', { name: 'Document content' })
const title = (page: Page) => page.getByRole('textbox', { name: 'Document title' })
const saved = (page: Page) =>
  expect(page.getByText('Saved on this device', { exact: true })).toBeVisible()
const conflict = (page: Page) =>
  page.getByText('Not saved: changed in another tab', { exact: true })
const recoveries = (page: Page) => page.getByRole('region', { name: 'Unsaved work' })
const canvas = (page: Page, n = 1) =>
  page.getByRole('img', { name: new RegExp('^Page ' + n + ' with') })
async function seed(page: Page, pages = 0, legacy = false) {
  await page.route('**/fixture', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
  )
  await page.goto('/fixture')
  await page.evaluate(
    async ({ pages, legacy }) => {
      localStorage.setItem(
        'paperleaf.session',
        JSON.stringify({ activeId: 'note', tabs: ['note'] }),
      )
      if (legacy)
        localStorage.setItem(
          'paperleaf.recovery',
          JSON.stringify([
            {
              id: 'note',
              content: {
                type: 'doc',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'previous' }] }],
              },
              title: 'old',
              updatedAt: 0,
            },
          ]),
        )
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('paperleaf', 30)
        req.onupgradeneeded = () => {
          const db = req.result
          const items = db.createObjectStore('items', { keyPath: 'id' })
          const docs = db.createObjectStore('documents', { keyPath: 'id' })
          const versions = db.createObjectStore('versions', { keyPath: 'id', autoIncrement: true })
          db.createObjectStore('models', { keyPath: 'id' })
          for (const key of ['parentId', 'kind', 'updatedAt', 'lastOpenedAt', 'trashedAt'])
            items.createIndex(key, key)
          for (const key of ['documentId', 'createdAt']) versions.createIndex(key, key)
          docs.createIndex('updatedAt', 'updatedAt')
          for (let n = 0; n <= pages; n++) {
            const id = n ? 'p' + n : 'note',
              title = n ? 'Page ' + n : 'Shared'
            items.add({
              id,
              title,
              kind: n ? 'page' : 'note',
              surface: n ? 'ink' : undefined,
              writing: pages ? 'handwritten' : 'typed',
              parentId: n ? 'note' : null,
              order: n,
              updatedAt: 1,
              createdAt: 1,
              trashedAt: null,
              lastOpenedAt: null,
              favorite: false,
              tags: [],
            })
            docs.add({
              id,
              title,
              updatedAt: 1,
              content: {
                type: 'doc',
                content: [
                  n
                    ? { type: 'inkBlock', attrs: { id, strokes: [], conversions: [] } }
                    : { type: 'paragraph' },
                ],
              },
            })
          }
        }
        req.onsuccess = () => {
          req.result.close()
          resolve()
        }
        req.onerror = () => reject(req.error)
      })
    },
    { pages, legacy },
  )
  await openApp(page)
  await expect(pages ? canvas(page) : editor(page)).toBeVisible()
}
async function next(
  page: Page,
  options: { silent?: boolean; pages?: boolean; fail?: string; noLocks?: boolean } = {},
) {
  const other = await page.context().newPage()
  await other.addInitScript(({ silent, fail, noLocks }) => {
    if (noLocks) Object.defineProperty(navigator, 'locks', { value: undefined })
    if (silent) {
      Object.defineProperty(window, 'BroadcastChannel', { value: undefined })
      window.addEventListener('storage', (event) => event.stopImmediatePropagation(), true)
    }
    if (fail)
      for (const method of ['add', 'put'] as const) {
        const original = IDBObjectStore.prototype[method]
        IDBObjectStore.prototype[method] = function (
          this: IDBObjectStore,
          ...args: Parameters<typeof original>
        ) {
          if (this.name === fail && !sessionStorage.getItem('resume'))
            throw new DOMException('Full', 'QuotaExceededError')
          return original.apply(this, args)
        }
      }
  }, options)
  await openApp(other)
  await expect(options.pages ? canvas(other) : editor(other)).toBeVisible()
  return other
}
async function flush(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  })
}
async function rows(page: Page, store = 'documents') {
  return page.evaluate(
    (store) =>
      new Promise<
        Array<{ id: string; title: string; rev?: { n: number }; content: unknown; reason?: string }>
      >((resolve, reject) => {
        const req = indexedDB.open('paperleaf')
        req.onsuccess = () => {
          const read = req.result.transaction(store).objectStore(store).getAll()
          read.onsuccess = () => resolve(read.result)
          read.onerror = () => reject(read.error)
          req.result.close()
        }
      }),
    store,
  )
}
async function write(page: Page, value: string) {
  await editor(page).fill(value)
  await flush(page)
  await saved(page)
}
test('pre-F001 library opens and saves', async ({ page }) => {
  await seed(page)
  await write(page, 'modern')
  expect((await rows(page))[0]?.rev?.n).toBe(1)
})
test('legacy recovery journal is offered as a conflict', async ({ page }) => {
  await seed(page, 0, true)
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
  await seed(page)
  const b = await next(page)
  await write(b, 'before')
  await expect(editor(page)).toHaveText('before')
  const original = await editor(b).elementHandle()
  await write(page, 'after')
  await expect(editor(b)).toHaveText('after', { timeout: 1000 })
  expect(await original!.evaluate((node) => node.isConnected)).toBe(true)
  await editor(b).press('Control+z')
  await expect(editor(b)).toHaveText('after')
  await saved(b)
})
test('simultaneous saves commit exactly one', async ({ page }) => {
  await seed(page)
  const b = await next(page)
  await Promise.all([editor(page).fill('alpha'), editor(b).fill('beta')])
  await Promise.all([flush(page), flush(b)])
  await expect
    .poll(
      async () => Number(await conflict(page).isVisible()) + Number(await conflict(b).isVisible()),
    )
    .toBe(1)
  const loser = (await conflict(page).isVisible()) ? page : b
  await saved(loser === page ? b : page)
  const [stored] = await rows(page)
  expect(stored?.rev?.n).toBe(1)
  const mine = await editor(loser).innerText()
  expect(JSON.stringify(stored?.content)).not.toContain(mine)
  expect(await loser.evaluate(() => JSON.stringify(localStorage))).toContain(mine)
})
async function race(page: Page, fail?: string) {
  await seed(page)
  const b = await next(page, { silent: true, fail })
  await write(page, 'alpha')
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
      const b = await race(page)
      b.on('dialog', (dialog) => void dialog.accept())
      await b.getByText(keep ? 'Keep my version' : 'Use the other version', { exact: true }).click()
      await saved(b)
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await expect(editor(page)).toHaveText(keep ? 'beta' : 'alpha')
      await expect(editor(b)).toHaveText(keep ? 'beta' : 'alpha')
      const versions = (await rows(page, 'versions')).filter((row) => row.reason === 'conflict')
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
  const b = await race(page, 'versions')
  b.on('dialog', (dialog) => void dialog.accept())
  for (const name of ['Keep my version', 'Use the other version']) {
    await b.getByText(name, { exact: true }).click()
    await expect(b.getByText(/Could not save this choice/)).toBeVisible()
    await expect(conflict(b)).toBeVisible()
    expect(JSON.stringify(await rows(page))).toContain('alpha')
    expect(await rows(page, 'operations')).toHaveLength(0)
  }
})
test('presence shows a document open in another tab', async ({ page }) => {
  await seed(page)
  const b = await next(page)
  await expect(page.getByText('Also open in another tab')).toBeVisible()
  await expect(b.getByText('Also open in another tab')).toBeVisible()
  await b.close()
  await expect(page.getByText('Also open in another tab')).toHaveCount(0)
})

async function mutate(
  page: Page,
  action: 'delete' | 'older' | 'replace' | 'rename' | 'trash',
  id = 'note',
) {
  await page.evaluate(
    ({ action, id }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('paperleaf')
        req.onsuccess = () => {
          const tx = req.result.transaction(['documents', 'items', 'meta'], 'readwrite')
          const docs = tx.objectStore('documents'),
            items = tx.objectStore('items')
          if (action === 'delete') {
            docs.delete(id)
            items.delete(id)
          }
          if (action === 'replace')
            tx.objectStore('meta').put({
              key: 'database',
              generation: 'next',
              coordinationVersion: 1,
            })
          if (action === 'older') {
            const read = docs.get(id)
            read.onsuccess = () =>
              docs.put({
                ...read.result,
                updatedAt: read.result.updatedAt + 1,
                content: {
                  type: 'doc',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'older' }] }],
                },
              })
          }
          if (action === 'trash') {
            const read = items.get(id)
            read.onsuccess = () => items.put({ ...read.result, trashedAt: Date.now() })
          }
          if (action === 'rename') {
            const read = items.get(id)
            read.onsuccess = () => items.put({ ...read.result, title: 'Other title' })
          }
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error)
          req.result.close()
        }
      }),
    { action, id },
  )
}
async function focus(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}
test('older-build write is detected', async ({ page }) => {
  await seed(page)
  await write(page, 'verified')
  const b = await next(page)
  await editor(b).fill('dirty')
  await mutate(page, 'older')
  await Promise.all([focus(page), flush(b)])
  await expect(editor(page)).toHaveText('older')
  await expect(conflict(b)).toBeVisible()
  for (const p of [page, b])
    await expect(p.getByRole('alert').filter({ hasText: 'older version' })).toBeVisible()
})
test('backup replacement during editing asks other tabs to reload without messages', async ({
  page,
}) => {
  await seed(page)
  const b = await next(page, { silent: true })
  await mutate(page, 'replace')
  await title(b).fill('pending title')
  await editor(b).fill('pending body')
  await flush(b)
  await expect(b.getByRole('alert')).toContainText('library was replaced')
  const journal = await b.evaluate(() => JSON.stringify(localStorage))
  expect(journal).toContain('pending title')
  expect(journal).toContain('pending body')
  expect(JSON.stringify(await rows(page))).not.toContain('pending')
})
test('concurrent title changes', async ({ page }) => {
  await seed(page)
  const b = await next(page, { silent: true })
  await title(page).fill('First title')
  await saved(page)
  await title(b).fill('Second title')
  await focus(b)
  await expect(b.getByText(/Renamed to/)).toBeVisible()
  await expect(title(b)).toHaveValue('Second title')
  await b.getByText('Keep mine', { exact: true }).click()
  await saved(b)
  await focus(page)
  await expect(title(page)).toHaveValue('Second title')
  expect((await rows(page))[0]?.title).toBe('Second title')
})
test('unsaved title survives a reload and a remote rename', async ({ page }) => {
  await seed(page)
  const b = await next(page, { fail: 'items' })
  await title(b).fill('My draft')
  await expect(b.getByText('Not saved: storage error')).toBeVisible()
  await mutate(page, 'rename')
  await b.evaluate(() => sessionStorage.setItem('resume', '1'))
  await b.reload()
  await expect(recoveries(b)).toContainText('My draft')
  await recoveries(b).getByText('Keep mine').click()
  await expect(title(b)).toHaveValue('My draft')
})
test('deleting forever does not resurrect and save as a new note', async ({ page }) => {
  await seed(page)
  const b = await next(page, { silent: true })
  await mutate(page, 'delete')
  await editor(b).fill('survive')
  await flush(b)
  await expect(b.getByText('Save as a new note')).toBeVisible()
  b.once('dialog', (dialog) => void dialog.dismiss())
  await b.getByText('Discard', { exact: true }).click()
  await b.getByText('Save as a new note').click()
  await saved(b)
  await expect(editor(b)).toHaveText('survive')
  const docs = await rows(page)
  expect(docs).toHaveLength(1)
  expect(docs[0]?.id).not.toBe('note')
})
for (const deleted of [false, true]) {
  test(
    deleted
      ? 'deletion during IME composition keeps the text'
      : 'IME composition is not interrupted',
    async ({ page }) => {
      await seed(page)
      const b = await next(page)
      const cdp = await b.context().newCDPSession(b)
      await editor(b).focus()
      await cdp.send('Input.imeSetComposition', {
        text: 'draft',
        selectionStart: 5,
        selectionEnd: 5,
      })
      if (deleted) {
        await mutate(page, 'delete')
        await focus(b)
      } else await write(page, 'another')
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
async function stroke(page: Page, n = 1, hold = false) {
  await page
    .locator('section.ink-page')
    .nth(n - 1)
    .evaluate((el) => el.scrollIntoView({ block: 'start' }))
  const surface = canvas(page, n)
  await surface.evaluate((node) => node.scrollIntoView({ block: 'start' }))
  const box = (await surface.boundingBox())!
  await page.mouse.move(box.x + 100, box.y + 150)
  await page.mouse.down()
  await page.mouse.move(box.x + 220, box.y + (hold ? 200 : 170), { steps: 6 })
  if (!hold) await page.mouse.up()
}
for (const deleted of [false, true]) {
  test(
    deleted
      ? 'deletion during an active stroke keeps the stroke'
      : 'active stroke is not interrupted by another tab',
    async ({ page }) => {
      await seed(page, 2)
      const b = await next(page, { pages: true })
      const original = await canvas(b).elementHandle()
      await stroke(b, 1, true)
      if (deleted) {
        await mutate(page, 'delete', 'p1')
        await focus(b)
      } else {
        await stroke(page)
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
            JSON.stringify((await rows(page)).filter((row) => row.id.startsWith('note_'))),
          )
          .toContain('strokes')
      } else await expect(conflict(b)).toBeVisible()
    },
  )
}
test('recovery is offered only after the owning tab closes and two tabs recover the same entry once', async ({
  page,
}) => {
  await seed(page)
  const b = await next(page, { fail: 'documents' })
  await editor(b).fill('rescue')
  await flush(b)
  await expect(b.getByText('Not saved: browser storage is full')).toBeVisible()
  const c = await next(page)
  await expect(c.getByText('Also open in another tab')).toBeVisible()
  await expect(recoveries(c)).toHaveCount(0)
  await b.close({ runBeforeUnload: false })
  for (const p of [page, c]) await expect(recoveries(p)).toBeVisible()
  await Promise.all(
    [page, c].map((p) => recoveries(p).getByText('Recover', { exact: true }).click()),
  )
  for (const p of [page, c]) await expect(editor(p)).toHaveText('rescue')
  expect(await rows(page, 'operations')).toHaveLength(1)
})
test('without Web Locks nothing is deleted or claimed closed', async ({ page }) => {
  await seed(page)
  const b = await next(page, { fail: 'documents', noLocks: true, silent: true })
  await editor(b).fill('rescue')
  await flush(b)
  await expect(b.getByText('Not saved: browser storage is full')).toBeVisible()
  const c = await next(page, { noLocks: true })
  await expect(c.getByText('Also open in another tab')).toHaveCount(0)
  await expect(recoveries(c)).toContainText('may belong to another open tab')
  await recoveries(c).getByText('Recover', { exact: true }).click()
  await expect(editor(c)).toHaveText('rescue')
  expect(await c.evaluate(() => JSON.stringify(localStorage))).toContain('rescue')
})

test('concurrent resolution in two tabs preserves all three texts', async ({ page }) => {
  await seed(page)
  const b = await next(page, { silent: true }),
    c = await next(page, { silent: true })
  await write(page, 'first')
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
  const versions = (await rows(page, 'versions')).filter((v) => v.reason === 'conflict')
  expect(versions).toHaveLength(1)
  expect(JSON.stringify(versions)).toContain('first')
  const loser = (await conflict(b).isVisible()) ? b : c
  const all = JSON.stringify(await rows(page)) + (await editor(loser).innerText())
  expect(all).toContain('second')
  expect(all).toContain('third')
})
test('handwritten pages conflict per page while other pages keep saving', async ({ page }) => {
  await seed(page, 2)
  const b = await next(page, { pages: true, silent: true })
  await stroke(page)
  await flush(page)
  await saved(page)
  await stroke(b, 2)
  await flush(b)
  await saved(b)
  await stroke(b, 1, true)
  await b.mouse.up()
  await flush(b)
  await expect(conflict(b)).toBeVisible()
  await expect(b.getByRole('alert')).toContainText('Page 1 changed')
  await stroke(b, 2)
  await flush(b)
  await expect.poll(async () => (await rows(b)).find((row) => row.id === 'p2')?.rev?.n).toBe(2)
})
test('undo after a page refresh does not restore removed strokes', async ({ page }) => {
  await seed(page, 1)
  const b = await next(page, { pages: true })
  await stroke(b)
  await flush(b)
  await expect(canvas(page)).toHaveAttribute('aria-label', /1 stroke/)
  await stroke(page)
  await flush(page)
  await expect(canvas(b)).toHaveAttribute('aria-label', /2 strokes/)
  await b.keyboard.press('Control+z')
  await expect(canvas(b)).toHaveAttribute('aria-label', /2 strokes/)
})
test('merge restore keeps both versions of an existing document', async ({ page }) => {
  await seed(page)
  const b = await next(page)
  await write(page, 'original')
  await expect(editor(b)).toHaveText('original')
  const backup = {
    format: 'paperleaf-backup',
    version: 1,
    createdAt: 1,
    items: await rows(page, 'items'),
    documents: [
      {
        ...(await rows(page))[0],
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
      (await rows(page, 'items')).filter((row) => row.title === 'Shared (from backup)'),
    ).toHaveLength(1)
    await expect(editor(b)).toHaveText(j === 2 ? 'restored' : 'original')
  }
  expect((await rows(page, 'versions')).filter((v) => v.reason === 'restore')).toHaveLength(1)
})
test('large notebook revalidates only loaded pages', async ({ page }) => {
  await seed(page, 300)
  const b = await next(page, { pages: true, silent: true })
  const last = page.locator('section.ink-page').last()
  await last.scrollIntoViewIfNeeded()
  await expect(canvas(page, 300)).toBeVisible()
  await stroke(page, 300)
  await expect(canvas(page, 300)).toHaveAttribute('aria-label', /1 stroke/)
  await flush(page)
  await saved(page)
  await mutate(page, 'rename')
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
test('measure local autosave and two-tab contention', async ({ page }) => {
  test.setTimeout(120000)
  await seed(page)
  const b = await next(page)
  async function measure(
    p: Page,
    id: string,
    size: number,
    mode: 'baseline' | 'verified' | 'unverified',
  ) {
    return p.evaluate(
      async ({ id, size, mode }) => {
        const path = '/src/storage/db.ts',
          repo = '/src/features/documents/documentRepository.ts',
          revision = '/src/features/documents/revision.ts'
        const { db } = (await import(path)) as typeof import('../../src/storage/db')
        const { saveBodyChecked } = (await import(
          repo
        )) as typeof import('../../src/features/documents/documentRepository')
        const { describe, withFreshRevision } = (await import(
          revision
        )) as typeof import('../../src/features/documents/revision')
        const source = { id, title: 'measure', content: { text: 'a'.repeat(size) }, updatedAt: 1 }
        const record = withFreshRevision(source)
        const legacy = describe(source)
        await db.documents.put(record)
        const times: number[] = []
        for (let j = 0; j < 24; j++) {
          if (mode === 'unverified') await db.documents.put(source)
          const start = performance.now()
          if (mode === 'baseline') await db.documents.put(record)
          else
            record.rev = await saveBodyChecked(
              record,
              mode === 'verified' ? describe(record) : legacy,
            )
          if (j >= 4) times.push(performance.now() - start)
        }
        await db.documents.delete(id)
        times.sort((a, b) => a - b)
        return { size, mode, p50: times[9], p95: times[18] }
      },
      { id, size, mode },
    )
  }
  for (const size of [10000, 1000000, 5000000])
    for (const mode of ['baseline', 'verified', 'unverified'] as const)
      console.log('save ms', await measure(page, 'timing', size, mode))
  console.log(
    'concurrent ms',
    await Promise.all([
      measure(page, 'one', 1000000, 'verified'),
      measure(b, 'two', 1000000, 'verified'),
    ]),
  )
})

test('Smart Pen preview converts only the unchanged selection', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('paperleaf.settings', JSON.stringify({ allowSimulation: true })),
  )
  await seed(page, 1)
  await page.getByRole('button', { name: /Smart Pen: handwriting to text/ }).click()
  await stroke(page)
  const convert = page.getByRole('button', { name: 'Convert to text' })
  await expect(convert).toBeVisible()
  await flush(page)
  await saved(page)
  await page.evaluate(async () => {
    const path = '/src/storage/db.ts',
      repo = '/src/features/documents/documentRepository.ts',
      revision = '/src/features/documents/revision.ts'
    const { db } = (await import(path)) as typeof import('../../src/storage/db')
    const { saveBodyChecked } = (await import(
      repo
    )) as typeof import('../../src/features/documents/documentRepository')
    const { describe } = (await import(
      revision
    )) as typeof import('../../src/features/documents/revision')
    const record = (await db.documents.get('p1'))!
    const base = describe(record)
    record.content.content![0]!.attrs!.strokes = []
    await saveBodyChecked(record, base)
  })
  await focus(page)
  await expect(canvas(page)).toHaveAttribute('aria-label', /0 strokes/)
  await convert.click()
  await expect(page.getByText(/Recognize it again/)).toBeVisible()
  await page.reload()
  await expect(canvas(page)).toBeVisible()
  await page.getByRole('button', { name: /Smart Pen: handwriting to text/ }).click()
  await stroke(page)
  await convert.click()
  await expect(page.getByText('Handwriting converted to text')).toBeVisible()
})
test('navigation back rechecks stored changes', async ({ page }) => {
  await seed(page)
  const b = await next(page, { silent: true })
  await b.evaluate(() =>
    window.addEventListener('pageshow', (e) =>
      sessionStorage.setItem('restored', String(e.persisted)),
    ),
  )
  await b.goto('/fixture')
  await write(page, 'while away')
  await b.goBack()
  await expect(editor(b)).toHaveText('while away')
  console.log('BFCache persisted', await b.evaluate(() => sessionStorage.getItem('restored')))
})

test('replacing the library broadcasts reload and retains both pending parts', async ({ page }) => {
  await seed(page)
  const b = await next(page, { fail: 'documents' })
  const backup = {
    format: 'paperleaf-backup',
    version: 1,
    createdAt: 1,
    items: await rows(page, 'items'),
    documents: await rows(page),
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
  await seed(page)
  const b = await next(page)
  const backup = {
    format: 'paperleaf-backup',
    version: 1,
    createdAt: 1,
    items: await rows(page, 'items'),
    documents: await rows(page),
    versions: [],
  }
  await mutate(page, 'delete')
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
  expect(JSON.stringify(await rows(page))).not.toContain('local edits')
})

for (const action of ['trash', 'replace'] as const) {
  test(action + ' during a stroke preserves its final points', async ({ page }) => {
    await seed(page, 1)
    const b = await next(page, { pages: true })
    await stroke(b, 1, true)
    await mutate(page, action)
    await focus(b)
    await expect(b.getByText(/Finish what you are doing/)).toBeVisible()
    await b.mouse.up()
    if (action === 'trash') {
      await expect(canvas(b)).toHaveCount(0)
      const record = (await rows(page)).find((row) => row.id === 'p1')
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

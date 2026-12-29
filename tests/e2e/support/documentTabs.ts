import { expect, type Page } from '@playwright/test'
import { openApp } from './app'

export const editor = (page: Page) => page.getByRole('textbox', { name: 'Document content' })

export const title = (page: Page) => page.getByRole('textbox', { name: 'Document title' })

export const saved = (page: Page) =>
  expect(page.getByText('Saved on this device', { exact: true })).toBeVisible()

export const conflict = (page: Page) =>
  page.getByText('Not saved: changed in another tab', { exact: true })

export const recoveries = (page: Page) => page.getByRole('region', { name: 'Unsaved work' })

export const canvas = (page: Page, n = 1) =>
  page.getByRole('img', { name: new RegExp('^Page ' + n + ' with') })

/** Writes a library in the format of an earlier version, so opening it also runs the upgrade. */
export async function seedDocument(page: Page, pages = 0, legacy = false) {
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

/** Opens another tab of the same profile. `silent` tabs get no messages; `fail` makes writes to that store fail. */
export async function openTab(
  page: Page,
  options: { silent?: boolean; pages?: boolean; fail?: string; noLocks?: boolean } = {},
  prepare?: (other: Page) => Promise<unknown>,
) {
  const other = await page.context().newPage()
  await prepare?.(other)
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

/** Hides the page for a moment, which makes the app save at once. */
export async function flush(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  })
}

export async function storedRows(page: Page, store = 'documents') {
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

export async function writeText(page: Page, value: string) {
  await editor(page).fill(value)
  await flush(page)
  await saved(page)
}

/** Changes stored data directly, as another tab or an older app version would. */
export async function changeStored(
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

/** Makes the app check for changes, as when the user comes back to the tab. */
export async function returnToTab(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}

export async function drawStroke(page: Page, n = 1, hold = false) {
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

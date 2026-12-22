import { expect, type Locator, type Page } from '@playwright/test'
import { openApp } from './helpers'

export interface Row {
  id: string
  title?: string
  kind?: 'folder' | 'notebook' | 'note' | 'chapter' | 'page'
  parentId?: string | null
  order?: number
  tags?: string[]
  favorite?: boolean
  text?: string
}

export interface StoredItem {
  id: string
  title: string
  parentId: string | null
  order: number
  tags: string[]
  favorite: boolean
  trashedAt: number | null
}

// Projects
// ├─ Alpha  (draft, keep; has a saved version)
// ├─ Beta   (draft, review)
// └─ Archive
//    └─ Gamma
// Ideas
// ├─ Delta  (favourite)
// ├─ Epsilon
// └─ Interlude (chapter)
// Novel (notebook)
// └─ Chapter One
// Loose
export const library: Row[] = [
  { id: 'F1', title: 'Projects', kind: 'folder' },
  { id: 'n1', title: 'Alpha', parentId: 'F1', tags: ['draft', 'keep'], text: 'alpha text' },
  { id: 'n2', title: 'Beta', parentId: 'F1', tags: ['draft', 'review'] },
  { id: 'F1a', title: 'Archive', kind: 'folder', parentId: 'F1' },
  { id: 'n3', title: 'Gamma', parentId: 'F1a' },
  { id: 'F2', title: 'Ideas', kind: 'folder' },
  { id: 'n4', title: 'Delta', parentId: 'F2', favorite: true },
  { id: 'n5', title: 'Epsilon', parentId: 'F2' },
  { id: 'c2', title: 'Interlude', kind: 'chapter', parentId: 'F2' },
  { id: 'NB', title: 'Novel', kind: 'notebook' },
  { id: 'c1', title: 'Chapter One', kind: 'chapter', parentId: 'NB' },
  { id: 'n6', title: 'Loose' },
]
export const allExpanded = ['F1', 'F1a', 'F2', 'NB']

/**
 * Replaces the sample library with `rows` (and one saved version of Alpha),
 * then reloads so the app reads them. Other pages of the context share it.
 */
export async function seed(
  page: Page,
  rows: Row[] = library,
  options: { expanded?: string[]; confirmTrash?: boolean; documents?: boolean } = {},
) {
  await openApp(page)
  await page.evaluate(
    async ({ rows, expanded, confirmTrash, documents }) => {
      localStorage.setItem('paperleaf.libraryUi', JSON.stringify({ expanded, view: 'list' }))
      localStorage.setItem('paperleaf.session', JSON.stringify({ tabs: [], activeId: null }))
      if (confirmTrash) {
        const settings = JSON.parse(localStorage.getItem('paperleaf.settings') ?? '{}')
        localStorage.setItem('paperleaf.settings', JSON.stringify({ ...settings, confirmTrash }))
      }
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('paperleaf')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const tx = db.transaction(['items', 'documents', 'versions'], 'readwrite')
      for (const name of ['items', 'documents', 'versions']) tx.objectStore(name).clear()
      const paragraph = (text?: string) => ({
        type: 'doc',
        content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }],
      })
      rows.forEach((row, index) => {
        const kind = row.kind ?? 'note'
        const title = row.title ?? row.id
        const order = row.order ?? (index + 1) * 1024
        tx.objectStore('items').put({
          id: row.id,
          title,
          kind,
          parentId: row.parentId ?? null,
          order,
          // The app sets this on its own writes; these rows bypass it.
          ...(row.parentId ? {} : { rootOrder: order }),
          favorite: !!row.favorite,
          tags: row.tags ?? [],
          createdAt: 1,
          updatedAt: 1,
          lastOpenedAt: null,
          trashedAt: null,
        })
        if (documents && (kind === 'note' || kind === 'chapter' || kind === 'page'))
          tx.objectStore('documents').put({
            id: row.id,
            title,
            updatedAt: 1,
            content: paragraph(row.text),
          })
      })
      if (rows.some((row) => row.id === 'n1'))
        tx.objectStore('versions').add({
          documentId: 'n1',
          title: 'Alpha',
          content: paragraph('alpha text'),
          createdAt: 1000,
          reason: 'manual',
          words: 2,
        })
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onerror = () => reject(tx.error)
      })
      db.close()
    },
    {
      rows,
      expanded: options.expanded ?? allExpanded,
      confirmTrash: !!options.confirmTrash,
      documents: options.documents ?? true,
    },
  )
  await page.reload()
  await expect(tree(page)).toBeVisible()
  await expect(treeRow(page, rows[0]!.title ?? rows[0]!.id)).toBeVisible()
}

/** Another tab of the same profile. `silent` tabs get no messages from other tabs. */
export async function secondTab(page: Page, options: { silent?: boolean } = {}) {
  const other = await page.context().newPage()
  if (options.silent)
    await other.addInitScript(() => {
      Object.defineProperty(window, 'BroadcastChannel', { value: undefined })
      window.addEventListener('storage', (event) => event.stopImmediatePropagation(), true)
    })
  await openApp(other)
  await expect(tree(other)).toBeVisible()
  return other
}

export async function stored(page: Page): Promise<Record<string, StoredItem>> {
  return page.evaluate(
    () =>
      new Promise<Record<string, StoredItem>>((resolve, reject) => {
        const request = indexedDB.open('paperleaf')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const all = db.transaction('items').objectStore('items').getAll()
          all.onsuccess = () => {
            db.close()
            resolve(Object.fromEntries(all.result.map((item: StoredItem) => [item.id, item])))
          }
        }
      }),
  )
}

export const tree = (page: Page) => page.getByRole('tree', { name: 'Library' })
export const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const treeRow = (page: Page, title: string) =>
  tree(page).getByRole('treeitem', { name: new RegExp(`^${escape(title)},`) })
export const browser = (page: Page) => page.locator('section.browser')
export const browserToolbar = (page: Page) =>
  page.getByRole('toolbar', { name: 'Selection', exact: true })
export const treeToolbar = (page: Page) =>
  page.getByRole('toolbar', { name: 'Selected items in the library tree' })
export const browserCheck = (page: Page, title: string) =>
  browser(page).getByRole('checkbox', { name: `Select ${title}`, exact: true })
export const treeCheck = (page: Page, title: string) =>
  treeRow(page, title).getByRole('checkbox', { name: `Select ${title}`, exact: true })
export const toast = (page: Page, text: string | RegExp) =>
  page.locator('[data-sonner-toast]').filter({ hasText: text })

export async function treeAction(page: Page, name: string | RegExp) {
  await treeToolbar(page).getByRole('button', { name: 'Actions for selected items' }).click()
  await page.getByRole('menuitem', { name }).click()
}

export async function moveWith(toolbar: Locator, page: Page, destination: string) {
  await toolbar.getByRole('button', { name: 'Move…' }).click()
  const dialog = page.getByRole('dialog', { name: /^Move/ })
  await dialog.getByRole('option', { name: new RegExp(`^${escape(destination)}`) }).click()
  await expect(dialog).toHaveCount(0)
}

export async function itemMenu(page: Page, title: string, action: string | RegExp) {
  await treeRow(page, title).click({ button: 'right' })
  await page.getByRole('menuitem', { name: action }).click()
}

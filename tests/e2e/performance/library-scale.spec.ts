import { expect, test, type Page } from '@playwright/test'
import {
  browser,
  browserCheck,
  browserToolbar,
  seed,
  stored,
  treeRow,
  type Row,
} from '../support/library'

// The trace recorder copies the whole page after each step on the page's own
// thread, which would be counted in the in-page timings below.
test.use({ trace: 'off' })
// One at a time: benchmarks running side by side would slow each other down.
test.describe.configure({ mode: 'default' })

/**
 * Time from the next click or key press until `done` holds, plus one frame so
 * the result is painted. Measured inside the page, so test-runner overhead is
 * not counted. `done` is checked after every DOM change.
 */
async function timed(page: Page, done: Done, act: () => Promise<unknown>): Promise<number> {
  await page.evaluate((done) => {
    const w = window as unknown as { perf: { start: number; end: number } }
    w.perf = { start: 0, end: 0 }
    const start = () => (w.perf.start ||= performance.now())
    document.addEventListener('click', start, { capture: true, once: true })
    document.addEventListener('keydown', start, { capture: true, once: true })
    // Counting matches lets an earlier toast with the same text stay on screen.
    const matches = () =>
      [...document.querySelectorAll(done.selector)].filter(
        (el) => done.text === null || el.textContent?.includes(done.text),
      ).length
    const before = matches()
    const holds = () => (done.text === null ? matches() === 0 : matches() > before)
    const observer = new MutationObserver(() => {
      if (!w.perf.start || !holds()) return
      observer.disconnect()
      requestAnimationFrame(() => (w.perf.end = performance.now()))
    })
    observer.observe(document.body, { subtree: true, childList: true, characterData: true })
  }, done)
  await act()
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { perf: { end: number } }).perf.end), {
      timeout: 30_000,
    })
    .toBeGreaterThan(0)
  return page.evaluate(() => {
    const { perf } = window as unknown as { perf: { start: number; end: number } }
    return Math.round(perf.end - perf.start)
  })
}
/** `text: null` means: until no element matches the selector. */
interface Done {
  selector: string
  text: string | null
}
const browserCount = (text: string | null): Done => ({
  selector: '[role="toolbar"][aria-label="Selection"] p',
  text,
})
const toastText = (text: string): Done => ({ selector: '[data-sonner-toast]', text })

/** 10,010 items. Big holds 2,000 notes; eight more folders hold 1,000 each; Target is empty. */
function largeLibrary(): Row[] {
  const rows: Row[] = [{ id: 'big', title: 'Big', kind: 'folder' }]
  for (let i = 0; i < 2000; i++) rows.push({ id: `b${i}`, title: `Big note ${i}`, parentId: 'big' })
  for (let f = 0; f < 8; f++) {
    rows.push({ id: `f${f}`, title: `Folder ${f}`, kind: 'folder' })
    for (let i = 0; i < 1000; i++)
      rows.push({ id: `f${f}n${i}`, title: `Note ${f}-${i}`, parentId: `f${f}` })
  }
  rows.push({ id: 'target', title: 'Target', kind: 'folder' })
  return rows
}

test('large library selection and bulk operations', async ({ page }) => {
  test.setTimeout(240_000)
  const rows = largeLibrary()
  const expanded = rows.filter((row) => row.kind === 'folder').map((row) => row.id)
  await seed(page, rows, { expanded, documents: false })
  const samples: Record<string, number[]> = {}
  const record = async (key: string, run: () => Promise<number>) =>
    (samples[key] ??= []).push(await run())

  // Selection in a folder of 2,000 items, with the whole tree expanded.
  await browser(page).getByRole('button', { name: /^Big/ }).click()
  await expect(browserCheck(page, 'Big note 0')).toBeAttached()
  // Large folders render only the rows near the viewport.
  expect(await browser(page).locator('tr[data-row]').count()).toBeLessThan(100)
  const body = browser(page).locator('.browser-body')
  const clear = () =>
    record('clear', () =>
      timed(page, browserCount(null), () =>
        browserToolbar(page).getByRole('button', { name: 'Clear selection' }).click(),
      ),
    )
  for (let i = 0; i < 5; i++) {
    await record('toggle', () =>
      timed(page, browserCount('1 item selected'), () =>
        browserCheck(page, `Big note ${i}`).click(),
      ),
    )
    await clear()
  }
  for (let i = 0; i < 3; i++) {
    await body.evaluate((el) => (el.scrollTop = 0))
    await browserCheck(page, `Big note ${i}`).click()
    await body.evaluate((el) => (el.scrollTop = el.scrollHeight))
    await expect(browserCheck(page, 'Big note 1999')).toBeVisible()
    await record('range', () =>
      timed(page, browserCount(`${(2000 - i).toLocaleString('en')} items selected`), () =>
        browserCheck(page, 'Big note 1999').click({ modifiers: ['Shift'] }),
      ),
    )
    await clear()
  }
  for (let i = 0; i < 3; i++) {
    await body.focus()
    await record('selectAllFolder', () =>
      timed(page, browserCount('2,000 items selected'), () =>
        page.keyboard.press('ControlOrMeta+a'),
      ),
    )
    await clear()
    await treeRow(page, 'Big').focus()
    await record('selectAllTree', () =>
      timed(page, browserCount(`${rows.length.toLocaleString('en')} items selected`), () =>
        page.keyboard.press('ControlOrMeta+a'),
      ),
    )
    await clear()
  }

  // Operations over the 1,000 notes of Folder 0.
  await browser(page).getByRole('button', { name: 'Library', exact: true }).click()
  await browser(page)
    .getByRole('button', { name: /^Folder 0/ })
    .click()
  await expect(browserCheck(page, 'Note 0-0')).toBeAttached()
  await body.focus()
  await page.keyboard.press('ControlOrMeta+a')
  await expect(browserToolbar(page)).toContainText('1,000 items selected')

  for (let i = 0; i < 3; i++) {
    await browserToolbar(page).getByRole('button', { name: 'Tags…' }).click()
    await page.getByRole('textbox', { name: 'Add a tag' }).fill(`perf${i}`)
    await page.keyboard.press('Enter')
    await record('tags', () =>
      timed(page, toastText('Updated tags on 1,000 items'), () =>
        page.getByRole('button', { name: 'Save tags' }).click(),
      ),
    )
  }

  const dialog = page.getByRole('dialog', { name: 'Move 1,000 items' })
  for (let i = 0; i < 3; i++) {
    await browserToolbar(page).getByRole('button', { name: 'Move…' }).click()
    // The picker renders at most 100 rows however many places there are.
    if (i === 0) await expect(dialog.getByRole('option')).toHaveCount(10)
    await dialog.getByRole('textbox', { name: 'Search destinations' }).fill('Target')
    await record('moveIntoFolder', () =>
      timed(page, toastText('Moved 1,000 items to “Target”'), () =>
        dialog.getByRole('option', { name: /^Target/ }).click(),
      ),
    )
    await browserToolbar(page).getByRole('button', { name: 'Move…' }).click()
    await record('moveToRoot', () =>
      timed(page, toastText('Moved 1,000 items to “Library”'), () =>
        dialog.getByRole('option', { name: /^Library/ }).click(),
      ),
    )
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }

  // The browser still shows Folder 0, now empty, so Trash asks first.
  await browserToolbar(page).getByRole('button', { name: 'Move to Trash' }).click()
  const confirm = page.getByRole('alertdialog')
  await record('trash', () =>
    timed(page, toastText('Moved 1,000 items to Trash'), () =>
      confirm.getByRole('button', { name: 'Move to Trash' }).click(),
    ),
  )
  const items = await stored(page)
  expect(Object.values(items).filter((item) => item.trashedAt).length).toBe(1000)

  const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!
  const summary = Object.fromEntries(
    Object.entries(samples).map(([key, list]) => [
      key,
      { median: median(list), max: Math.max(...list), samples: list },
    ]),
  )
  console.log(`Library timings (ms): ${JSON.stringify(summary)}`)
  test.info().annotations.push({ type: 'timings', description: JSON.stringify(summary) })
  for (const key of ['toggle', 'range', 'clear', 'selectAllFolder', 'selectAllTree'])
    expect(summary[key]!.median, `${key} within 50 ms`).toBeLessThanOrEqual(50)
  // Three samples per operation: the slowest stands in for the 95th percentile.
  for (const key of ['tags', 'moveIntoFolder', 'moveToRoot', 'trash'])
    expect(summary[key]!.max, `${key} within 1 s`).toBeLessThanOrEqual(1000)
})

interface Timed {
  mode: string
  stores: string[]
  begin: number
  end: number
}
type Probe = Window & { press: number; transactions: Timed[] }

/**
 * 10,000 notes in one list, at the root or in one folder. Like files imported
 * together, they have consecutive positions as large as a timestamp, which
 * leaves little room between neighbours. A few share one position.
 */
const FIRST = 1_766_000_000_000
function longList(parentId: string | null): Row[] {
  const rows: Row[] = [
    { id: 'big', title: 'Big folder', kind: 'folder' },
    { id: 'f0', title: 'Folder 0', kind: 'folder' },
  ]
  for (let i = 0; i < 10_008; i++) {
    const order = FIRST + (i > 16 && i < 20 ? 16 : i)
    rows.push({ id: `r${i}`, title: `Loose ${i}`, parentId, order })
  }
  for (let i = 0; i < 60; i++) rows.push({ id: `f0n${i}`, title: `Note 0-${i}`, parentId: 'f0' })
  return rows
}

for (const [layout, build] of [
  ['nested', largeLibrary],
  ['flat', () => longList(null)],
  ['folder', () => longList('big')],
] as const) {
  test(`single-item moves in a large ${layout} library`, async ({ page }) => {
    test.setTimeout(180_000)
    // Installed before the app loads: Dexie keeps the function it finds on opening.
    await page.addInitScript(() => {
      const w = window as unknown as Probe
      w.press = 0
      w.transactions = []
      document.addEventListener('pointerdown', () => (w.press = performance.now()), true)
      const original = IDBDatabase.prototype.transaction
      IDBDatabase.prototype.transaction = function (stores, mode, options) {
        const tx = original.call(this, stores as string[], mode, options)
        const timing = {
          mode: tx.mode,
          stores: [...tx.objectStoreNames],
          begin: performance.now(),
          end: 0,
        }
        w.transactions.push(timing)
        tx.addEventListener('complete', () => (timing.end = performance.now()))
        return tx
      }
    })
    // Tall enough to drag between rows without scrolling.
    await page.setViewportSize({ width: 1280, height: 1600 })
    await seed(page, build(), { expanded: layout === 'folder' ? ['big'] : [], documents: false })
    await browser(page)
      .getByRole('button', { name: /^Folder 0/ })
      .click()

    const dialog = page.getByRole('dialog')
    const commit: Record<string, number[]> = {}
    const press: Record<string, number[]> = {}
    /** Runs one move and records its transaction, from opening to completion. */
    const measure = async (key: string, title: string, act: () => Promise<unknown>) => {
      await page.evaluate(() => ((window as unknown as Probe).transactions.length = 0))
      await act()
      const find = () =>
        page.evaluate(() => {
          const { press, transactions } = window as unknown as Probe
          const move = transactions.find(
            (tx) => tx.mode === 'readwrite' && tx.stores.includes('items') && tx.end,
          )
          return move ? { commit: move.end - move.begin, press: move.end - press } : null
        })
      await expect.poll(find, { message: `${title} is moved` }).not.toBeNull()
      const move = (await find())!
      ;(commit[key] ??= []).push(Math.round(move.commit))
      ;(press[key] ??= []).push(Math.round(move.press))
    }
    for (let i = 0; i < 60; i++) {
      // The last 20 follow a root item added by another tab that this one has not seen.
      const key = i >= 40 ? 'rootStale' : i % 2 ? 'root' : 'folder'
      const place = key !== 'folder' ? 'Library' : layout === 'nested' ? 'Target' : 'Big folder'
      if (key === 'rootStale')
        await page.evaluate(async (id) => {
          const open = indexedDB.open('paperleaf')
          const database = await new Promise<IDBDatabase>((resolve, reject) => {
            open.onsuccess = () => resolve(open.result)
            open.onerror = () => reject(open.error)
          })
          const tx = database.transaction('items', 'readwrite')
          const store = tx.objectStore('items')
          const read = store.get('f0')
          read.onsuccess = () =>
            store.put({ ...read.result, id, title: id, order: 2e12, rootOrder: 2e12 })
          await new Promise((resolve) => (tx.oncomplete = resolve))
          database.close()
        }, `unseen${i}`)
      await browserCheck(page, `Note 0-${i}`).click()
      await browserToolbar(page).getByRole('button', { name: 'Move…' }).click()
      await dialog.getByRole('textbox', { name: 'Search destinations' }).fill(place)
      await measure(key, `Note 0-${i}`, () =>
        dialog.getByRole('option', { name: new RegExp(`^${place}`) }).click(),
      )
      await expect(dialog).toHaveCount(0)
      if (await browserToolbar(page).count())
        await browserToolbar(page).getByRole('button', { name: 'Clear selection' }).click()
    }

    const items = await stored(page)
    // Every stale move still went after the item this tab had not seen.
    for (let i = 40; i < 60; i++) {
      expect(items[`f0n${i}`]!.parentId).toBeNull()
      expect(items[`f0n${i}`]!.order).toBeGreaterThan(2e12)
    }
    if (layout !== 'nested') {
      const drop = (key: string, from: number, before: number) =>
        measure(key, `Loose ${from}`, async () => {
          const to = treeRow(page, `Loose ${before}`)
          const box = (await to.boundingBox())!
          await treeRow(page, `Loose ${from}`).dragTo(to, {
            targetPosition: { x: 40, y: Math.max(1, box.height * 0.1) },
          })
        })
      // Only rows near the viewport exist. The tree learns its height when it scrolls.
      await treeRow(page, 'Loose 0').hover()
      await page.mouse.wheel(0, 60)
      await page.mouse.wheel(0, -60)
      await expect(treeRow(page, 'Loose 28')).toBeAttached()
      for (let i = 1; i <= 8; i++) await drop('betweenConsecutive', 20 + i, i)
      // Each drop halves the space left, until it runs out.
      for (let i = 0; i < 16; i++) await drop('sameSpot', 9 + (i % 2), 12)
      await drop('identical', 11, 18)
      const after = Object.values(await stored(page)).filter((r) => /^Loose/.test(r.title))
      const titles = after.sort((a, b) => a.order - b.order).map((r) => r.title.slice(6))
      expect(titles.slice(0, 28).join(' ')).toBe(
        '0 21 1 22 2 23 3 24 4 25 5 26 6 27 7 28 8 9 10 12 13 14 15 16 17 11 18 19',
      )
    }

    const timings = JSON.stringify({ commit, press })
    console.log(`Single-item move timings, ${layout} (ms): ${timings}`)
    test.info().annotations.push({ type: 'timings', description: timings })
    for (const [key, list] of Object.entries(commit))
      expect(Math.max(...list), `${key} commits within 100 ms`).toBeLessThanOrEqual(100)
  })
}

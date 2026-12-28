import { expect, type Locator, type Page } from '@playwright/test'
import type { EncodedStroke } from '../../../src/features/ink/types'
import { canvas, flush, seedDocument } from './documentTabs'
import { expectWebgl, isWatched, RUNS_WITH_WEBGL, useWebgl, waitForWebgl } from './inkRenderer'
import { storedStrokes, type PointerInput } from './pointer'

export const desk = (page: Page) => page.locator('[data-scroll-root]:visible')
export const area = (page: Page) => page.getByRole('img', { name: /^Handwriting area with/ })
export const scrollTop = (page: Page) => desk(page).evaluate((el) => el.scrollTop)

/** Settings of the app that differ from the defaults, set before it loads. */
export const useSettings = (page: Page, settings: object) =>
  page.addInitScript((settings) => {
    if (!localStorage.getItem('paperleaf.settings'))
      localStorage.setItem('paperleaf.settings', JSON.stringify(settings))
  }, settings)

/**
 * Opens a handwritten note with `pages` pages, or a typed note with one handwriting area if
 * `pages` is 0. The strokes go on the first page or area. A second, empty note is open in
 * another tab.
 */
export async function openInk(
  page: Page,
  { pages = 1, strokes = [], height = 760 }: InkOptions = {},
): Promise<Locator> {
  // A test that turned it on itself also checks what draws.
  const turnsOnWebgl = RUNS_WITH_WEBGL && !isWatched(page)
  if (turnsOnWebgl) await useWebgl(page)
  await seedDocument(page, pages)
  await page.evaluate(
    async ({ target, strokes, height }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('paperleaf')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const tx = db.transaction(['items', 'documents'], 'readwrite')
      const documents = tx.objectStore('documents')
      const ink = {
        type: 'inkBlock',
        attrs: { id: target, height, strokes, conversions: [], paper: null },
      }
      const content = target === 'note' ? [ink, { type: 'paragraph' }] : [ink]
      documents.put({ id: target, title: '', updatedAt: 1, content: { type: 'doc', content } })
      documents.put({
        id: 'other',
        title: 'Other',
        updatedAt: 1,
        content: { type: 'doc', content: [{ type: 'paragraph' }] },
      })
      tx.objectStore('items').put({
        id: 'other',
        title: 'Other',
        kind: 'note',
        writing: 'typed',
        parentId: null,
        order: 100,
        rootOrder: 100,
        createdAt: 1,
        updatedAt: 1,
        lastOpenedAt: null,
        trashedAt: null,
        favorite: false,
        tags: [],
      })
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error)
      })
      db.close()
      localStorage.setItem(
        'paperleaf.session',
        JSON.stringify({ activeId: 'note', tabs: ['note', 'other'] }),
      )
    },
    { target: pages ? 'p1' : 'note', strokes, height },
  )
  await page.reload()
  if (!pages) await page.getByRole('radio', { name: 'Handwriting' }).click()
  const surface = pages ? canvas(page) : area(page)
  await expectStrokes(surface, strokes.length)
  if (turnsOnWebgl) await (strokes.length ? expectWebgl(page) : waitForWebgl(page))
  if (!pages) await surface.evaluate((el) => el.scrollIntoView({ block: 'start' }))
  return surface
}
interface InkOptions {
  pages?: number
  strokes?: EncodedStroke[]
  height?: number
}

export const expectStrokes = (surface: Locator, count: number) =>
  expect(surface).toHaveAttribute('aria-label', new RegExp(` with ${count} strokes?\\b`))

/** Turns positions on a surface into positions in the window. */
export async function onSurface(surface: Locator) {
  const box = (await surface.boundingBox())!
  return {
    box,
    at: (x: number, y: number) => [box.x + x, box.y + y] as const,
    finger: (id: number, x: number, y: number) => ({ id, x: box.x + x, y: box.y + y }),
  }
}

/** Draws a straight pen line between two window positions. */
export async function penLine(
  input: PointerInput,
  from: readonly [number, number],
  to: readonly [number, number],
  steps = 5,
) {
  await input.pen('down', ...from)
  await penMove(input, from, to, steps)
  await input.pen('up', ...to)
}

export async function penMove(
  input: PointerInput,
  from: readonly [number, number],
  to: readonly [number, number],
  steps = 5,
) {
  for (let i = 1; i <= steps; i++)
    await input.pen(
      'move',
      from[0] + ((to[0] - from[0]) * i) / steps,
      from[1] + ((to[1] - from[1]) * i) / steps,
    )
}

/** Saves at once and returns the stored strokes when there are `count`. */
export async function savedStrokes(page: Page, id: string, count: number) {
  await flush(page)
  await expect.poll(async () => (await storedStrokes(page, id)).length).toBe(count)
  return storedStrokes(page, id)
}

/** First and last position of a stored stroke. */
export function ends({ p }: EncodedStroke) {
  return { from: [p[0]!, p[1]!] as const, to: [p.at(-4)!, p.at(-3)!] as const }
}

export function expectNear(actual: readonly number[], expected: readonly number[], limit = 1) {
  for (const [i, value] of expected.entries())
    expect(Math.abs(actual[i]! - value), `${actual} near ${expected}`).toBeLessThanOrEqual(limit)
}

/** A straight stored pen stroke. */
export const line = (id: string, x1: number, y1: number, x2: number, y2: number) =>
  ({
    i: id,
    c: 'ink',
    w: 2.4,
    pr: 1,
    p: [x1, y1, 50, 0, x2, y2, 50, 16],
    t0: 1000,
  }) satisfies EncodedStroke

/** The window area covered by finished strokes, as they are painted. Null without any. */
export const inkBox = (surface: Locator) =>
  surface.evaluate((live) => {
    const canvas = live.parentElement!.querySelector<HTMLCanvasElement>('canvas:not(.ink-live)')!
    const { data, width, height } = canvas
      .getContext('2d')!
      .getImageData(0, 0, canvas.width, canvas.height)
    let [left, top, right, bottom] = [Infinity, Infinity, -1, -1]
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (data[(y * width + x) * 4 + 3]! > 100) {
          left = Math.min(left, x)
          right = Math.max(right, x + 1)
          top = Math.min(top, y)
          bottom = Math.max(bottom, y + 1)
        }
    if (right < 0) return null
    const rect = canvas.getBoundingClientRect()
    const scaleX = rect.width / width
    const scaleY = rect.height / height
    return {
      left: rect.left + left * scaleX,
      right: rect.left + right * scaleX,
      top: rect.top + top * scaleY,
      bottom: rect.top + bottom * scaleY,
    }
  })

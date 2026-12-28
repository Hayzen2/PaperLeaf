import { expect, test, type Page } from '@playwright/test'
import type { EncodedStroke } from '../../../src/features/ink/types'
import { expectStrokes, onSurface, openInk, savedStrokes } from '../support/ink'
import { changeSince, expectComplete, keepPicture } from '../support/inkPixels'
import {
  changeContext,
  drawnBy,
  expectWebgl,
  useWebgl,
  waitForFailedStart,
} from '../support/inkRenderer'

// Uses only the mouse, which works in every browser. `PLAYWRIGHT_BROWSER=firefox` or `webkit` runs
// it there, if that browser is installed. Playwright's WebKit is not Safari on a real Mac or iPad.
test.use({
  browserName: (process.env.PLAYWRIGHT_BROWSER ?? 'chromium') as 'chromium' | 'firefox' | 'webkit',
})

const tools: Partial<EncodedStroke>[] = [
  { pr: 1 },
  { t: 'highlighter', w: 14, c: '#f2d65c' },
  { t: 'pencil', w: 1.4, pr: 1 },
  { c: '#b76e72', w: 5 },
]
const strokes: EncodedStroke[] = Array.from({ length: 40 }, (_, n) => ({
  i: `s${n}`,
  c: 'ink',
  w: 2.4,
  t0: 1000,
  p: Array.from({ length: 12 }, (_, k) => [
    60 + (n % 10) * 45 + k * 9,
    Math.round(150 + Math.floor(n / 10) * 40 + 17 * Math.sin(k / 2 + n)),
    30 + ((k * 17 + n) % 70),
    k * 8,
  ]).flat(),
  ...tools[n % tools.length],
}))

const drag = async (page: Page, points: (readonly [number, number])[]) => {
  await page.mouse.move(...points[0]!)
  await page.mouse.down()
  for (const point of points.slice(1)) await page.mouse.move(...point, { steps: 4 })
  await page.mouse.up()
}

test('WebGL draws, edits and falls back without losing ink', async ({ page }) => {
  test.slow()
  await useWebgl(page)
  const surface = await openInk(page, { strokes })
  await expectWebgl(page)
  const { at } = await onSurface(surface)

  await page.keyboard.press('e')
  await drag(page, [at(150, 140), at(280, 230)])
  await expect(surface).not.toHaveAttribute('aria-label', / with 40 strokes/)
  await expectComplete(surface, 'erase')
  await page.keyboard.press('Control+z')
  await expectStrokes(surface, 40)
  await expectComplete(surface, 'undo erase')

  await page.keyboard.press('l')
  await drag(page, [at(50, 100), at(330, 100), at(330, 260), at(50, 260)])
  await expect(page.getByRole('toolbar', { name: 'Selected strokes' })).toBeVisible()
  await drag(page, [at(200, 180), at(260, 330)])
  await expectComplete(surface, 'move')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Escape')
  await expectWebgl(page)

  await keepPicture(surface, 'webgl')
  await changeContext(page, 'loseContext')
  await expect.poll(async () => (await drawnBy(page)).lines).toBeGreaterThan(0)
  const { largest, inkRatio } = await changeSince(surface, 'webgl')
  console.log(`Canvas 2D against WebGL: largest ${largest.toFixed(0)}, ink ${inkRatio.toFixed(3)}`)
  expect(inkRatio).toBeCloseTo(1, 1)
  await page.keyboard.press('p')
  await drag(page, [at(100, 60), at(300, 60)])
  await expectStrokes(surface, 41)
  await expectComplete(surface, 'without WebGL')

  await changeContext(page, 'restoreContext')
  await expectWebgl(page)
  await expectComplete(surface, 'after it is back')
  expect((await savedStrokes(page, 'p1', 41)).slice(0, 40)).toEqual(strokes)
})

test('without WebGL the ink is complete', async ({ page }) => {
  await useWebgl(page, { offers: 'nothing' })
  const surface = await openInk(page, { strokes })
  await waitForFailedStart(page)
  expect(await drawnBy(page)).toMatchObject({ tiles: 0 })
  await expectComplete(surface)
})

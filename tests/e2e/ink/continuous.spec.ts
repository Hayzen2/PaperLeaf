import { expect, test, type Locator } from '@playwright/test'
import type { EncodedStroke } from '../../../src/features/ink/types'
import {
  expectStrokes,
  onSurface,
  openInk,
  penMove,
  savedStrokes,
  useSettings,
} from '../support/ink'
import { expectComplete } from '../support/inkPixels'
import { pointerInput } from '../support/pointer'

// Watches every frame while a user writes, zooms, moves, and uses Undo and Redo without a break.
// Ink that flickers, is missing or shows twice for a single frame changes how much ink there is.

/** Rows of wavy lines of every tool, with free paper on the right and below. */
const strokes: EncodedStroke[] = Array.from({ length: 40 }, (_, n) => ({
  i: `s${n}`,
  c: n % 5 === 3 ? '#b76e72' : 'ink',
  w: 3,
  t0: 1000,
  p: Array.from({ length: 14 }, (_, k) => [
    50 + (n % 8) * 40 + k * 2,
    130 + Math.floor(n / 8) * 30 + Math.round(60 * Math.sin(k / 2 + n)) / 10,
    50,
    k * 8,
  ]).flat(),
  ...(n % 5 === 1 ? { t: 'highlighter' as const, w: 10, c: '#f2d65c' } : {}),
  ...(n % 5 === 2 ? { t: 'pencil' as const, w: 2 } : {}),
}))

interface Frame {
  step: string
  /** Average cover of the page, so that it does not change with the zoom. */
  ink: number
}
type WatchedWindow = Window & { step: string; seen: Frame[] }

const watchFrames = (surface: Locator) =>
  surface.evaluate((live: HTMLCanvasElement) => {
    const base = live.parentElement!.querySelector('canvas')!
    const copy = document.createElement('canvas')
    const reader = copy.getContext('2d', { willReadFrequently: true })!
    const watched = window as unknown as WatchedWindow
    watched.step = 'start'
    watched.seen = []
    const look = () => {
      copy.width = base.width
      copy.height = base.height
      reader.drawImage(base, 0, 0)
      if (live.width) {
        // Dragged ink is on the canvas in front, which CSS moves.
        const { e, f } = new DOMMatrix(getComputedStyle(live).transform)
        const ratio = live.width / live.clientWidth
        reader.drawImage(live, Math.round(e * ratio), Math.round(f * ratio))
      }
      const { data } = reader.getImageData(0, 0, copy.width, copy.height)
      let ink = 0
      for (let i = 3; i < data.length; i += 4) ink += data[i]!
      watched.seen.push({ step: watched.step, ink: ink / data.length })
    }
    // The browser reports new sizes after all drawing of a frame and before it is shown. Earlier, a
    // finished stroke can still be on both canvases.
    const probe = document.body.appendChild(document.createElement('div'))
    probe.style.cssText = 'position: fixed; height: 0; width: 1px'
    let frame = 0
    const resize = () => {
      requestAnimationFrame(resize)
      probe.style.width = `${1 + (++frame % 2)}px`
    }
    new ResizeObserver(look).observe(probe)
    resize()
  })

for (const theme of ['light', 'dark'])
  test(`ink stays steady in every frame of continuous work: ${theme}`, async ({ page }) => {
    test.slow()
    await useSettings(page, { theme })
    const surface = await openInk(page, { strokes })
    const input = await pointerInput(page)
    const { at } = await onSurface(surface)
    await page.waitForTimeout(300)
    await watchFrames(surface)
    const step = async (name: string, act: () => Promise<unknown>) => {
      await page.evaluate((name) => ((window as unknown as WatchedWindow).step = name), name)
      await act()
      await page.waitForTimeout(250)
    }

    await page.keyboard.press('p')
    await step('writing', async () => {
      for (let row = 0; row < 6; row++) {
        const y = 320 + row * 30
        await input.pen('down', ...at(60, y))
        for (let n = 1; n <= 20; n++)
          await input.pen('move', ...at(60 + n * 12, y + 8 * Math.sin(n / 2)))
        await input.pen('up', ...at(300, y))
      }
    })
    await expectStrokes(surface, 46)

    await step('zooming', async () => {
      for (const key of ['Equal', 'Equal', 'Equal', 'Minus', '0'])
        await page.keyboard.press(`Control+${key}`)
    })

    // Its dashed line is on the canvas too, so these frames are not compared.
    await step('selecting', async () => {
      await page.keyboard.press('l')
      await input.pen('down', ...at(244, 110))
      for (const corner of [at(400, 110), at(400, 290), at(244, 290)])
        await input.pen('move', ...corner)
      await input.pen('up', ...at(244, 290))
      await expect(page.getByRole('toolbar', { name: 'Selected strokes' })).toBeVisible()
    })
    // Over free paper, because ink on top of other ink would hide it.
    await step('moving', async () => {
      await input.pen('down', ...at(300, 200))
      await penMove(input, at(300, 200), at(550, 215), 25)
      await input.pen('up', ...at(550, 215))
    })
    await step('undo and redo', async () => {
      for (const key of ['z', 'y', 'z', 'y', 'z']) {
        await page.keyboard.press(`Control+${key}`)
        await page.waitForTimeout(80)
      }
    })

    const frames = await page.evaluate(() => (window as unknown as WatchedWindow).seen)
    const of = (name: string) => frames.filter((f) => f.step === name).map(({ ink }) => ink)
    const written = of('writing')
    expect(written.length, 'frames were watched').toBeGreaterThan(20)
    let most = written[0]!
    for (const ink of written) {
      expect(ink / most, 'written ink never disappears').toBeGreaterThan(0.995)
      most = Math.max(most, ink)
    }
    expect(most / written[0]!, 'something was written').toBeGreaterThan(1.1)
    const settled = written.at(-1)!
    expect(settled / most, 'nothing shows twice before the pen lifts').toBeGreaterThan(0.995)
    for (const name of ['zooming', 'moving', 'undo and redo']) {
      const all = of(name)
      expect(all.length, name).toBeGreaterThan(5)
      const [least, greatest] = [Math.min(...all) / settled, Math.max(...all) / settled]
      test.info().annotations.push({ type: name, description: `${least} to ${greatest}` })
      // The selection is about a third of all ink, so a frame without it or with two would show.
      expect(least, `${name}: least ink`).toBeGreaterThan(0.97)
      expect(greatest, `${name}: most ink`).toBeLessThan(1.03)
    }
    await expectComplete(surface)
    expect((await savedStrokes(page, 'p1', 46)).slice(0, 40)).toEqual(strokes)
  })

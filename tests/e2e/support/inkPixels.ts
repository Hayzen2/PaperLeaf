import { expect, test, type Locator } from '@playwright/test'

/**
 * Compares the canvas with a complete drawing of the same strokes, as seen on white paper. The app
 * draws one after the browser reports that it lost the canvas. With graphics acceleration, as in a
 * run with `--headed`, every pixel must be equal. Without it the browser cuts curves at the edge of
 * the redrawn area, which changes the soft edges of the ink a little.
 */
export async function expectComplete(surface: Locator, what = 'pixels') {
  const { largest, visible } = await difference(surface)
  if (test.info().project.use.headless === false) expect(largest, what).toBe(0)
  // A missing or doubled pen stroke changes values by over 100, and a highlighter changes many.
  expect(largest, what).toBeLessThan(96)
  expect(visible, what).toBeLessThan(400)
}

const difference = (surface: Locator) =>
  surface.evaluate(async (live) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const base = live.parentElement!.querySelector('canvas')!
    // Read from a copy, because reading a canvas often makes the browser draw it differently.
    const copy = document.createElement('canvas')
    copy.width = base.width
    copy.height = base.height
    const context = copy.getContext('2d', { willReadFrequently: true })!
    const read = () => {
      context.clearRect(0, 0, copy.width, copy.height)
      context.drawImage(base, 0, 0)
      return context.getImageData(0, 0, copy.width, copy.height).data
    }
    const before = read()
    base.dispatchEvent(new Event('contextrestored'))
    const after = read()
    if (!after.some((value) => value > 0)) throw new Error('Nothing is drawn.')
    const onPaper = (data: Uint8ClampedArray, i: number) =>
      255 + ((data[i]! - 255) * data[i | 3]!) / 255
    let largest = 0
    let visible = 0
    for (let i = 0; i < after.length; i++) {
      if (i % 4 === 3 || (before[i] === after[i] && before[i | 3] === after[i | 3])) continue
      const change = Math.abs(onPaper(before, i) - onPaper(after, i))
      largest = Math.max(largest, change)
      if (change > 8) visible++
    }
    return { largest, visible }
  })

type Pictures = Record<string, Uint8ClampedArray>

/** Reads the ink on the screen without changing anything. Compares it with a picture kept before. */
const look = (surface: Locator, name: string, keep: boolean) =>
  surface.evaluate(
    async (live, { name, keep }) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const base = live.parentElement!.querySelector('canvas')!
      const front = live as HTMLCanvasElement
      const copy = document.createElement('canvas')
      copy.width = base.width
      copy.height = base.height
      const context = copy.getContext('2d', { willReadFrequently: true })!
      context.drawImage(base, 0, 0)
      if (front.width && front.height) {
        // Strokes that are being moved are on the canvas in front, which CSS moves.
        const { e, f } = new DOMMatrix(getComputedStyle(front).transform)
        const ratio = front.width / front.clientWidth
        context.drawImage(front, Math.round(e * ratio), Math.round(f * ratio))
      }
      const { data } = context.getImageData(0, 0, copy.width, copy.height)
      const pictures = ((window as unknown as { pictures?: Pictures }).pictures ??= {})
      if (keep) pictures[name] = data
      const known = pictures[name]!
      let [largest, visible, ink, inkBefore] = [0, 0, 0, 0]
      for (let i = 3; i < data.length; i += 4) {
        const seen = (all: Uint8ClampedArray, k: number) => 255 + ((all[k]! - 255) * all[i]!) / 255
        let change = 0
        for (let k = i - 3; k < i; k++)
          change = Math.max(change, Math.abs(seen(data, k) - seen(known, k)))
        largest = Math.max(largest, change)
        if (change > 8) visible++
        ink += data[i]!
        inkBefore += known[i]!
      }
      return { largest, visible, inkRatio: ink / inkBefore }
    },
    { name, keep },
  )

export const keepPicture = (surface: Locator, name: string) => look(surface, name, true)
/** How much the ink differs from the picture kept as `name`, as seen on white paper. */
export const changeSince = (surface: Locator, name: string) => look(surface, name, false)

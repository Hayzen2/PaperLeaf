import { expect, test, type Page } from '@playwright/test'

/** `INK_RENDERER=webgl` runs the ink specs with the experimental renderer instead of Canvas 2D. */
export const RUNS_WITH_WEBGL = process.env.INK_RENDERER === 'webgl'

/** Leaves out tests of how Canvas 2D reaches its result, not of the result. */
export const onlyForCanvas = (reason: string) => test.skip(RUNS_WITH_WEBGL, reason)

/** Pages that are watched already. Some tests turn WebGL on themselves, with other options. */
const watchedPages = new WeakSet<Page>()
export const isWatched = (page: Page) => watchedPages.has(page)

interface Watched {
  /** Tiles copied from WebGL and lines drawn by Canvas 2D on canvases of finished strokes. */
  tiles: number
  lines: number
  /** True once the shaders are ready, so the next ink is drawn with WebGL. */
  ready: boolean
  /** How often the app wanted a WebGL context, and how often the browser gave none. */
  asked: number
  refused: number
  /** How long the last request for a context stopped the page, in ms. */
  blockedMs: number
  surfaces: HTMLCanvasElement[]
  /** Extensions by context. A lost context does not give them out any more. */
  losers: WEBGL_lose_context[]
}
type WatchedWindow = Window & { inkRenderer: Watched }

export interface WebglOptions {
  /** What the browser offers. Some computers have no graphics card, others no WebGL at all. */
  offers?: 'webgl' | 'only slow webgl' | 'nothing' | 'broken shaders'
}

/**
 * Turns the experimental renderer on and watches it. Call it before the page loads. Automated
 * browsers often have no graphics card. The app refuses the slow replacement, so it is allowed
 * here, which changes the speed but not the drawing. A run with `--headed` must use the real one.
 */
export async function useWebgl(page: Page, { offers = 'webgl' }: WebglOptions = {}) {
  watchedPages.add(page)
  const allowSlow = offers !== 'only slow webgl' && test.info().project.use.headless !== false
  await page.addInitScript(
    ({ offers, allowSlow }) => {
      localStorage.setItem('paperleaf.experimental.inkRenderer', 'webgl')
      const watched: Watched = {
        tiles: 0,
        lines: 0,
        ready: false,
        asked: 0,
        refused: 0,
        blockedMs: 0,
        surfaces: [],
        losers: [],
      }
      Object.assign(window, { inkRenderer: watched })

      const getContext = HTMLCanvasElement.prototype.getContext as (
        this: HTMLCanvasElement,
        type: string,
        options?: WebGLContextAttributes,
      ) => RenderingContext | null
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        type: string,
        options?: WebGLContextAttributes,
      ) {
        if (type !== 'webgl2') return getContext.call(this, type, options)
        const isSlow = offers === 'only slow webgl' && options?.failIfMajorPerformanceCaveat
        watched.asked++
        if (offers === 'nothing' || isSlow) {
          watched.refused++
          return null
        }
        const changed = allowSlow ? { ...options, failIfMajorPerformanceCaveat: false } : options
        const start = performance.now()
        const gl = getContext.call(this, type, changed) as WebGL2RenderingContext | null
        watched.blockedMs = performance.now() - start
        if (!gl) watched.refused++
        if (gl && !watched.surfaces.includes(this)) {
          // The app asks for this only after the shaders are ready.
          const { getUniformLocation } = gl
          gl.getUniformLocation = (...args) => {
            watched.ready = true
            return getUniformLocation.apply(gl, args)
          }
          watched.surfaces.push(this)
          watched.losers.push(gl.getExtension('WEBGL_lose_context')!)
          if (offers === 'broken shaders') gl.shaderSource = () => {}
        }
        return gl
      } as typeof HTMLCanvasElement.prototype.getContext

      const proto = CanvasRenderingContext2D.prototype
      const { drawImage } = proto
      const isBase = (ctx: CanvasRenderingContext2D) => ctx.canvas.classList.contains('ink-base')
      proto.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
        if (isBase(this) && watched.surfaces.includes(args[0] as HTMLCanvasElement)) watched.tiles++
        return (drawImage as (...args: unknown[]) => void).apply(this, args)
      } as typeof drawImage
      for (const name of ['stroke', 'fill'] as const) {
        const original = proto[name] as (...args: unknown[]) => void
        proto[name] = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
          if (isBase(this)) watched.lines++
          return original.apply(this, args)
        }
      }
    },
    { offers, allowSlow },
  )
}

/** What has drawn finished strokes since the last call. */
export const drawnBy = (page: Page) =>
  page.evaluate(() => {
    const watched = (window as unknown as WatchedWindow).inkRenderer
    const { tiles, lines } = watched
    watched.tiles = watched.lines = 0
    return { tiles, lines }
  })

/** Waits until the app has tried to use WebGL, which must fail. Before that it always uses Canvas 2D. */
export async function waitForFailedStart(page: Page) {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as WatchedWindow).inkRenderer.asked), {
      message: 'The app has asked for WebGL',
    })
    .toBeGreaterThan(0)
  await page.waitForTimeout(500)
}

/** How long the request for a WebGL context stopped the page. */
export const blockedByStart = (page: Page) =>
  page.evaluate(() => (window as unknown as WatchedWindow).inkRenderer.blockedMs)

/** Waits until WebGL draws, also on pages without ink. It starts only after the page has opened. */
export const waitForWebgl = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => (window as unknown as WatchedWindow).inkRenderer.ready), {
      message: 'WebGL has started',
    })
    .toBe(true)

/** Waits until WebGL has drawn, so that a test cannot pass with Canvas 2D by mistake. */
export async function expectWebgl(page: Page) {
  try {
    await expect
      .poll(async () => (await drawnBy(page)).tiles, { message: 'WebGL draws the ink' })
      .toBeGreaterThan(0)
  } catch (error) {
    // Tells a slow start from a refused or lost context.
    const start = await page.evaluate(() => {
      const { asked, refused, surfaces, losers } = (window as unknown as WatchedWindow).inkRenderer
      return {
        asked,
        refused,
        contexts: surfaces.length,
        withoutExtension: losers.filter((l) => !l).length,
      }
    })
    throw new Error(`${String(error)}\nWebGL start: ${JSON.stringify(start)}`)
  }
}

/** Pixels of all WebGL surfaces, how many were made, and how many contexts still work. */
export const webglSurfaces = (page: Page) =>
  page.evaluate(() => {
    const { surfaces } = (window as unknown as WatchedWindow).inkRenderer
    const live = surfaces.filter(
      (surface) =>
        !(surface.getContext('webgl2') as WebGL2RenderingContext | null)?.isContextLost(),
    )
    return {
      made: surfaces.length,
      live: live.length,
      pixels: surfaces.reduce((sum, { width, height }) => sum + width * height, 0),
    }
  })

/** Takes the newest graphics context away, as a driver restart does, or gives it back. */
export const changeContext = (page: Page, change: 'loseContext' | 'restoreContext') =>
  page.evaluate(
    (change) => (window as unknown as WatchedWindow).inkRenderer.losers.at(-1)![change](),
    change,
  )

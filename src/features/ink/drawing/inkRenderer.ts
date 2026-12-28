import type { AreaPainter } from './areaPainter'
import type { WebglPainter } from './webgl/webglPainter'

/**
 * Chooses what draws finished ink. Canvas 2D is the default and always works. The WebGL renderer is
 * an experiment: normal production builds do not contain it, and elsewhere it must be turned on
 * with `localStorage.setItem('paperleaf.experimental.inkRenderer', 'webgl')`.
 */
const SETTING = 'paperleaf.experimental.inkRenderer'

/**
 * Asking for a WebGL context blocks the page until the graphics process has finished its work. While
 * it still draws a full page that just opened, that takes up to half a second. Canvas 2D shows the
 * ink until then.
 */
export const START_DELAY_MS = 1_000
/** The renderer stays this long without a surface, so that changing documents does not rebuild it. */
export const IDLE_MS = 10_000
/** A context that is lost this often will be lost again, and every time redraws all pages. */
export const MAX_LOSSES = 3

/** One renderer serves all surfaces, so its memory does not grow with open pages. */
let shared: WebglPainter | null = null
let isLost = false
let losses = 0
let state: 'none' | 'waiting' | 'loading' | 'ready' | 'failed' = 'none'
let idleTimer: ReturnType<typeof setTimeout> | null = null
/** What to call when the renderer changes, and whether the surface is being written on. */
const surfaces = new Map<() => void, () => boolean>()

const tellSurfaces = () => surfaces.forEach((_, changed) => changed())
const isAnyBusy = () => [...surfaces.values()].some((isBusy) => isBusy())

function isTurnedOn() {
  try {
    return localStorage.getItem(SETTING) === 'webgl'
  } catch {
    return false
  }
}

function release(next: 'none' | 'failed') {
  shared?.dispose()
  shared = null
  state = next
}

const events = {
  lost() {
    isLost = true
    if (++losses >= MAX_LOSSES) release('failed')
    tellSurfaces()
  },
  restored() {
    isLost = false
    tellSurfaces()
  },
}

/** Starts the renderer in a quiet moment. */
function waitToLoad() {
  state = 'waiting'
  setTimeout(() => {
    // Not every browser can tell when it is idle.
    if (typeof requestIdleCallback === 'function') requestIdleCallback(loadUnlessBusy)
    else loadUnlessBusy()
  }, START_DELAY_MS)
}

function loadUnlessBusy() {
  if (!surfaces.size) state = 'none'
  else if (isAnyBusy()) waitToLoad()
  else void load()
}

async function load() {
  state = 'loading'
  isLost = false
  try {
    const { createWebglPainter } = await import('./webgl/webglPainter')
    shared = await createWebglPainter(events)
  } catch {
    shared = null
  }
  state = shared ? 'ready' : 'failed'
  if (!shared) return
  if (surfaces.size) tellSurfaces()
  else if (!idleTimer) release('none')
}

export interface InkRendererConnection {
  /** Null means Canvas 2D. Ask again for every drawing, because it can change at any time. */
  painter(): AreaPainter | null
  release(): void
}

/**
 * Connects a surface. `changed` runs when the surface must draw its ink with another renderer.
 * The renderer does not start while `isBusy`, so that it never interrupts writing.
 */
export function connectInkRenderer(
  changed: () => void,
  isBusy = () => false,
): InkRendererConnection {
  // Fixed at build time, so the bundler leaves the WebGL code out of normal builds.
  if (!import.meta.env.DEV && import.meta.env.VITE_EXPERIMENTAL_INK !== 'webgl')
    return { painter: () => null, release: () => {} }
  // A new function for every surface, even if two pass the same one.
  const listener = () => changed()
  surfaces.set(listener, isBusy)
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = null
  if (state === 'none' && isTurnedOn()) waitToLoad()
  return {
    painter: () => (isLost ? null : shared),
    release() {
      if (!surfaces.delete(listener) || surfaces.size) return
      idleTimer = setTimeout(() => {
        idleTimer = null
        if (state === 'ready') release('none')
      }, IDLE_MS)
    },
  }
}

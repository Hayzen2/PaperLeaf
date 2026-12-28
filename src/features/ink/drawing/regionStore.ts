import type { InkStroke } from '../types'
import { inkExtent, pixelArea, type PixelArea } from './changedAreas'
import { overlaps } from './geometry'
import type { SurfaceView } from './surfaceCanvas'

/** All stored regions in this window together, which is about 8 MB of canvas memory. */
export const MAX_STORED_PIXELS = 2_000_000
/** Regions are compared and copied in squares of this size, so that parts of them can be used. */
const TILE = 32
/** How much larger than its parts a stored region can be, so that there are not too many. */
const MAX_WASTE = 1.15

interface Region extends PixelArea {
  owner: object
  /** Every stroke that reached into the region, in order. */
  strokes: InkStroke[]
  picture: OffscreenCanvas
}

type Box = Pick<PixelArea, 'x' | 'y' | 'width' | 'height'>

/** Oldest first. Shared by all surfaces, so that many open pages cannot add up. */
const regions: Region[] = []

export const storedPixels = () =>
  regions.reduce((sum, { width, height }) => sum + width * height, 0)

/** Frees the memory at once instead of at the next garbage collection. */
function empty({ picture }: Region) {
  picture.width = picture.height = 0
}

/** Pictures that `find` chose. They must stay until they are shown. */
export interface FoundRegions {
  used: ReadonlySet<Region>
  show(ctx: CanvasRenderingContext2D): void
}

function release(region: Region) {
  regions.splice(regions.indexOf(region), 1)
  empty(region)
}

const touching = (strokes: readonly InkStroke[], { paper }: PixelArea) =>
  strokes.filter((stroke) => overlaps(inkExtent(stroke), paper))

const isSameList = (a: readonly InkStroke[], b: readonly InkStroke[]) =>
  a.length === b.length && a.every((stroke, n) => stroke === b[n])

const contains = (a: Box, b: Box) =>
  a.x <= b.x && a.y <= b.y && a.x + a.width >= b.x + b.width && a.y + a.height >= b.y + b.height

/** Whether the region holds this tile with exactly these strokes. */
function holds(region: Region, tile: PixelArea, strokes: readonly InkStroke[]) {
  if (!contains(region, tile)) return false
  let n = 0
  for (const stroke of region.strokes)
    if (overlaps(inkExtent(stroke), tile.paper) && stroke !== strokes[n++]) return false
  return n === strokes.length
}

interface ChangedTile extends PixelArea {
  before: InkStroke[]
  after: InkStroke[]
}

/** The tiles of an area on which the two lists of strokes look different, row by row. */
function changedTiles(
  canvas: HTMLCanvasElement,
  view: SurfaceView,
  area: Box,
  before: readonly InkStroke[],
  after: readonly InkStroke[],
) {
  const left = Math.floor(area.x / TILE) * TILE
  const top = Math.floor(area.y / TILE) * TILE
  const right = Math.min(canvas.width, Math.ceil((area.x + area.width) / TILE) * TILE)
  const bottom = Math.min(canvas.height, Math.ceil((area.y + area.height) / TILE) * TILE)
  const all = pixelArea(canvas, view, left, top, right, bottom)
  const nearBefore = touching(before, all)
  const nearAfter = touching(after, all)
  const tiles: ChangedTile[] = []
  for (let y = top; y < bottom; y += TILE)
    for (let x = left; x < right; x += TILE) {
      const end = Math.min(x + TILE, right)
      const tile = pixelArea(canvas, view, x, y, end, Math.min(y + TILE, bottom))
      const lists = { before: touching(nearBefore, tile), after: touching(nearAfter, tile) }
      if (!isSameList(lists.before, lists.after)) tiles.push({ ...tile, ...lists })
    }
  return tiles
}

const around = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  }
}

/** Makes room by releasing the oldest regions. Without enough room nothing may be stored. */
function makeRoom(pixels: number, keep?: ReadonlySet<Region>) {
  const free = () => MAX_STORED_PIXELS - storedPixels()
  const kept = keep ? [...keep].reduce((sum, { width, height }) => sum + width * height, 0) : 0
  if (pixels + kept > MAX_STORED_PIXELS) return false
  for (const region of [...regions]) {
    if (free() >= pixels) break
    if (!keep?.has(region)) release(region)
  }
  return free() >= pixels
}

/** Joins tiles to a few boxes, as long as these contain little else. */
function boxesOf(tiles: readonly Box[]) {
  const rows = new Map<number, Box>()
  for (const tile of tiles) rows.set(tile.y, around(rows.get(tile.y) ?? tile, tile))
  const boxes: Box[] = []
  const size = ({ width, height }: Box) => width * height
  for (const row of rows.values()) {
    const last = boxes.at(-1)
    const joined = last && around(last, row)
    if (joined && size(joined) <= (size(last) + size(row)) * MAX_WASTE)
      boxes[boxes.length - 1] = joined
    else boxes.push(row)
  }
  return boxes
}

/**
 * Keeps pictures of parts of a canvas from before they changed. Undo and Redo then copy them back,
 * because browsers need long to paint many curves. A picture is only used where exactly the same
 * strokes, in the same order, must be shown again. The strokes stay the only source of truth, and
 * everything here can be dropped at any time.
 */
export function createRegionStore() {
  const owner = {}
  const own = () => regions.filter((region) => region.owner === owner)

  return {
    /**
     * Keeps what the canvas shows in the area and what changing it from `before` to `after` will
     * remove. Empty parts and parts that are stored already are left out. The limit holds at every
     * moment, so older pictures go first, but never those of `found`.
     */
    save(
      canvas: HTMLCanvasElement,
      view: SurfaceView,
      area: PixelArea,
      before: readonly InkStroke[],
      after: readonly InkStroke[],
      found?: FoundRegions | null,
    ) {
      if (typeof OffscreenCanvas === 'undefined') return
      const known = own()
      const missing = changedTiles(canvas, view, area, before, after).filter(
        (tile) => tile.before.length && !known.some((region) => holds(region, tile, tile.before)),
      )
      for (const { x, y, width, height } of boxesOf(missing)) {
        if (!makeRoom(width * height, found?.used)) continue
        const picture = new OffscreenCanvas(width, height)
        const ctx = picture.getContext('2d')
        if (!ctx) {
          picture.width = picture.height = 0
          return
        }
        ctx.drawImage(canvas, -x, -y)
        const box = pixelArea(canvas, view, x, y, x + width, y + height)
        regions.push({ ...box, owner, strokes: touching(before, box), picture })
      }
    },

    /**
     * Finds stored pictures that change the area from `before` to `after`, or null if a part is
     * missing. `show` copies them. Its context must have no transform.
     */
    find(
      canvas: HTMLCanvasElement,
      view: SurfaceView,
      area: PixelArea,
      before: readonly InkStroke[],
      after: readonly InkStroke[],
    ): FoundRegions | null {
      const newest = own().reverse()
      if (!newest.length) return null
      /** Without a region the part only becomes empty. */
      const copies: (Box & { from: Region | null })[] = []
      for (const tile of changedTiles(canvas, view, area, before, after)) {
        const { x, y, width, height } = tile
        const from = newest.find((region) => holds(region, tile, tile.after)) ?? null
        if (!from && tile.after.length) return null
        const last = copies.at(-1)
        if (last?.from === from && last.y === y && last.x + last.width === x) last.width += width
        else copies.push({ x, y, width, height, from })
      }
      const used = new Set(copies.flatMap(({ from }) => from ?? []))
      // What the canvas will show itself needs no second copy. It is stored again when it changes.
      const spent = [...used].filter((region) =>
        isSameList(touching(after, region), region.strokes),
      )
      return {
        used,
        show(ctx) {
          for (const { x, y, width, height, from } of copies) {
            ctx.clearRect(x, y, width, height)
            if (!from) continue
            const { picture } = from
            ctx.drawImage(picture, x - from.x, y - from.y, width, height, x, y, width, height)
          }
          spent.forEach(release)
        },
      }
    },

    clear() {
      own().forEach(release)
    },
  }
}

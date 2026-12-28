import type { StrokeTracer } from '../strokeShape'

/** Start x and y, control point x and y, end x and y, width, and kind. */
export const PIECE_VALUES = 8
export const ROUND = 0
/** A rectangle from start to end. It makes the end of a line square. */
export const SQUARE_END = 1

export interface PieceWriter extends StrokeTracer {
  readonly values: Float32Array<ArrayBuffer>
  /** Pieces that were written and not yet drawn. The owner sets it to 0 after drawing them. */
  count: number
  squareEnds: boolean
}

/**
 * Collects strokes as curves that a graphics card can draw. The memory is fixed: `full` must draw
 * the pieces and set `count` to 0 when there is no room for the next one.
 */
export function createPieceWriter(capacity: number, full: () => void): PieceWriter {
  const values = new Float32Array(capacity * PIECE_VALUES)
  let [x, y, width] = [0, 0, 0]
  /** The first and last position with the point the line goes to or comes from. */
  let start: [number, number, number, number] | null = null
  let end: [number, number, number, number] | null = null

  function add(controlX: number, controlY: number, toX: number, toY: number, kind = ROUND) {
    if (writer.count === capacity) full()
    const at = writer.count++ * PIECE_VALUES
    values[at] = x
    values[at + 1] = y
    values[at + 2] = controlX
    values[at + 3] = controlY
    values[at + 4] = toX
    values[at + 5] = toY
    values[at + 6] = width
    values[at + 7] = kind
  }

  function addSquareEnd([endX, endY, fromX, fromY]: [number, number, number, number]) {
    const reach = width / 2 / Math.hypot(endX - fromX, endY - fromY)
    x = endX
    y = endY
    add(x, y, x + (x - fromX) * reach, y + (y - fromY) * reach, SQUARE_END)
  }

  const writer: PieceWriter = {
    values,
    count: 0,
    squareEnds: false,
    dot(atX, atY, radius) {
      x = atX
      y = atY
      width = radius * 2
      add(x, y, x, y)
    },
    begin(lineWidth, atX, atY) {
      width = lineWidth
      x = atX
      y = atY
      start = end = null
    },
    curve(controlX, controlY, toX, toY) {
      if (writer.squareEnds && (toX !== x || toY !== y || controlX !== x || controlY !== y)) {
        // At an end, a curve points to its control point, unless that is at the end itself.
        const bendsAtStart = controlX !== x || controlY !== y
        start ??= bendsAtStart ? [x, y, controlX, controlY] : [x, y, toX, toY]
        const bendsAtEnd = controlX !== toX || controlY !== toY
        end = bendsAtEnd ? [toX, toY, controlX, controlY] : [toX, toY, x, y]
      }
      add(controlX, controlY, toX, toY)
      x = toX
      y = toY
    },
    line(toX, toY) {
      writer.curve((x + toX) / 2, (y + toY) / 2, toX, toY)
    },
    end() {
      if (!start || !end) return
      addSquareEnd(start)
      addSquareEnd(end)
    },
  }
  return writer
}

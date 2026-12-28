import { describe, expect, it, vi } from 'vitest'
import { traceStroke } from '@/features/ink/drawing/strokeShape'
import { createPieceWriter, PIECE_VALUES } from '@/features/ink/drawing/webgl/strokePieces'
import type { InkStroke } from '@/features/ink/types'

const stroke = (positions: [number, number][], more: Partial<InkStroke> = {}): InkStroke => ({
  id: 'a',
  color: 'ink',
  width: 4,
  points: positions.map(([x, y]) => ({ x, y, pressure: 0.5, timestamp: 0 })),
  ...more,
})

function write(value: InkStroke, squareEnds = false) {
  const writer = createPieceWriter(20, () => {})
  writer.squareEnds = squareEnds
  traceStroke(value, writer)
  return Array.from({ length: writer.count }, (_, n) =>
    [...writer.values.subarray(n * PIECE_VALUES, (n + 1) * PIECE_VALUES)].map(
      (number) => Math.round(number * 1000) / 1000,
    ),
  )
}

describe('pieces for the graphics card', () => {
  it('keep every curve of a stroke, with its width', () => {
    const pieces = write(
      stroke([
        [0, 0],
        [10, 0],
        [20, 10],
      ]),
    )
    // Start, control point, end, width, and 0 for a round piece.
    expect(pieces).toEqual([
      [0, 0, 10, 0, 15, 5, 4, 0],
      [15, 5, 17.5, 7.5, 20, 10, 4, 0],
    ])
  })

  it('are a single point for a dot', () => {
    expect(write(stroke([[3, 4]]))).toEqual([[3, 4, 3, 4, 3, 4, 4, 0]])
  })

  it('add square ends in the direction of the line, also after repeated points', () => {
    const pieces = write(
      stroke([
        [0, 0],
        [0, 0],
        [10, 0],
        [10, 0],
      ]),
      true,
    )
    const ends = pieces.filter((piece) => piece[7] === 1)
    expect(ends).toEqual([
      [0, 0, 0, 0, -2, 0, 4, 1],
      [10, 0, 10, 0, 12, 0, 4, 1],
    ])
  })

  it('never need more memory than was given, and lose nothing', () => {
    const drawn: number[] = []
    const writer = createPieceWriter(4, () => {
      drawn.push(writer.count)
      writer.count = 0
    })
    const positions = Array.from({ length: 12 }, (_, n) => [n, n % 2] as [number, number])
    const size = writer.values.byteLength
    traceStroke(stroke(positions), writer)
    expect(writer.values.byteLength).toBe(size)
    expect(Math.max(...drawn)).toBeLessThanOrEqual(4)
    expect(drawn.reduce((sum, count) => sum + count, writer.count)).toBe(11)
  })

  it('are not drawn when there is nothing to draw', () => {
    const flush = vi.fn()
    traceStroke(stroke([]), createPieceWriter(4, flush))
    expect(flush).not.toHaveBeenCalled()
  })
})

export interface StrokePoint {
  x: number
  y: number
  pressure: number
  timestamp: number
}

export type StrokeTool = 'pen' | 'pencil' | 'highlighter' | 'shape'
export type ShapeKind = 'line' | 'arrow' | 'rect' | 'ellipse'

export interface InkStroke {
  id: string
  color: string
  width: number
  points: StrokePoint[]
  /** Missing on strokes from an older app version, which are pen strokes. */
  tool?: StrokeTool
  shape?: ShapeKind
  /** Whether width follows pressure. */
  pressure?: boolean
}

export type InkTool = 'pen' | 'pencil' | 'highlighter' | 'eraser' | 'lasso' | 'shape' | 'smart'

/**
 * Stored form of a stroke: rounded [x, y, pressure*100, dt] numbers per point. Undo steps share
 * these objects, so a change always makes a new one.
 */
export interface EncodedStroke {
  readonly i: string
  readonly c: string
  readonly w: number
  readonly t?: StrokeTool
  readonly s?: ShapeKind
  readonly pr?: 0 | 1
  readonly p: readonly number[]
  /** Start time; point times are stored as deltas from it. */
  readonly t0?: number
}

export interface InkConversion {
  id: string
  text: string
  strokes: EncodedStroke[]
  at: number
  /** Handwritten pages: where the text sits on the page (page pixels) and its font. */
  box?: { x: number; y: number; w: number; h: number }
  font?: string
}

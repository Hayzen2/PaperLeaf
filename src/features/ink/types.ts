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
  /** Defaults to "pen" for strokes saved before tools existed. */
  tool?: StrokeTool
  shape?: ShapeKind
  /** Whether width follows pressure. */
  pressure?: boolean
}

export type InkTool = 'pen' | 'pencil' | 'highlighter' | 'eraser' | 'lasso' | 'shape' | 'smart'

/**
 * Compact stroke encoding stored in the document: flat rounded numbers
 * [x, y, pressure*100, dt] per point. Strokes remain editable vectors.
 */
export interface EncodedStroke {
  i: string
  c: string
  w: number
  t?: StrokeTool
  s?: ShapeKind
  pr?: 0 | 1
  p: number[]
  /** Start time; point times are stored as deltas from it. */
  t0?: number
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

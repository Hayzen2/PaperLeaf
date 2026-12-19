export interface StrokePoint {
  x: number
  y: number
  pressure: number
  timestamp: number
}

export interface InkStroke {
  id: string
  color: string
  width: number
  points: StrokePoint[]
}

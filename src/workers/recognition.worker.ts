/// <reference lib="webworker" />
import { decodeStroke, strokeBounds, unionBounds } from '../features/ink/geometry'
import type { RecognitionRequest, RecognitionResponse } from './recognitionProtocol'

/**
 * Recognition worker. It owns line preprocessing (vector ink rendered to a
 * normalised greyscale image off the UI thread) and is where an approved model
 * session would run. No model is bundled or downloaded, so "model" requests
 * report that no model is installed. The "preview" engine returns fixed,
 * clearly labelled sample text so the interface can be evaluated; it never
 * claims to have read the handwriting.
 */

const TARGET_HEIGHT = 64
const cancelled = new Set<number>()

function post(message: RecognitionResponse) {
  ;(self as unknown as DedicatedWorkerGlobalScope).postMessage(message)
}

function prepareLine(request: Extract<RecognitionRequest, { type: 'recognize' }>) {
  const strokes = request.strokes.map(decodeStroke)
  const bounds = unionBounds(strokes.map(strokeBounds))
  if (!bounds) return null
  const scale = TARGET_HEIGHT / Math.max(1, bounds.maxY - bounds.minY)
  const width = Math.max(8, Math.min(2048, Math.ceil((bounds.maxX - bounds.minX) * scale)))
  if (typeof OffscreenCanvas === 'undefined') return { width, height: TARGET_HEIGHT }
  const canvas = new OffscreenCanvas(width, TARGET_HEIGHT)
  const ctx = canvas.getContext('2d')
  if (!ctx) return { width, height: TARGET_HEIGHT }
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, TARGET_HEIGHT)
  ctx.strokeStyle = '#000'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = Math.max(1.5, 2.2 * scale)
  for (const stroke of strokes) {
    ctx.beginPath()
    stroke.points.forEach((p, i) => {
      const x = (p.x - bounds.minX) * scale
      const y = (p.y - bounds.minY) * scale
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
    ctx.stroke()
  }
  // The greyscale buffer an approved model would consume.
  ctx.getImageData(0, 0, width, TARGET_HEIGHT)
  return { width, height: TARGET_HEIGHT }
}

self.onmessage = (event: MessageEvent<RecognitionRequest>) => {
  const message = event.data
  if (message.type === 'cancel') {
    cancelled.add(message.requestId)
    return
  }
  if (message.type === 'dispose') {
    self.close()
    return
  }
  const { requestId } = message
  const prepared = prepareLine(message)
  if (!prepared) {
    post({
      type: 'error',
      requestId,
      code: 'empty',
      message: 'There is no handwriting to recognise.',
    })
    return
  }
  if (cancelled.delete(requestId)) {
    post({ type: 'error', requestId, code: 'cancelled', message: 'Recognition cancelled.' })
    return
  }
  if (message.engine === 'model') {
    post({
      type: 'error',
      requestId,
      code: 'no-model',
      message: 'No approved recognition model is installed on this device.',
    })
    return
  }
  post({
    type: 'result',
    requestId,
    text: 'Sample recognised line',
    alternatives: ['Sample recognized line', 'Simple recognised line', 'Sample recognised lines'],
    simulated: true,
    prepared,
  })
}

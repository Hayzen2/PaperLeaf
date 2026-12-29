import type { InkStroke } from '../../types'
import type { AreaPainter } from '../areaPainter'
import { inkExtent, pixelArea } from '../changedAreas'
import { overlaps } from '../geometry'
import { strokeStyle, traceStroke, type StrokeStyle } from '../strokeShape'
import { viewTransform } from '../surfaceCanvas'
import { FILL_FRAGMENT, FILL_VERTEX, PIECE_FRAGMENT, PIECE_VERTEX } from './shaders'
import { createPieceWriter, PIECE_VALUES } from './strokePieces'

/** Width and height of the drawing surface. Larger areas are drawn in several tiles. */
const TILE = 1024
/** About 0.25 MB. Longer strokes are drawn in several parts. */
const MAX_PIECES = 8_192
const MAX_COLORS = 64

export interface WebglPainterEvents {
  /** The browser took the graphics context away. Everything must be drawn with Canvas 2D. */
  lost(): void
  /** The painter works again. */
  restored(): void
}

export interface WebglPainter extends AreaPainter {
  dispose(): void
}

type Color = [red: number, green: number, blue: number]

/** Lets the browser read colors, which can be stored in any CSS notation. */
function createColorReader() {
  const known = new Map<string, Color>()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  return (color: string): Color => {
    let value = known.get(color)
    if (!value) {
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
      const [red, green, blue] = ctx.getImageData(0, 0, 1, 1).data
      value = [red! / 255, green! / 255, blue! / 255]
      if (known.size >= MAX_COLORS) known.clear()
      known.set(color, value)
    }
    return value
  }
}

/** Compiles without blocking the page, where the browser can do that. Null if it fails. */
async function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const program = gl.createProgram()
  const shaders = [gl.createShader(gl.VERTEX_SHADER), gl.createShader(gl.FRAGMENT_SHADER)]
  for (const [n, source] of [vertex, fragment].entries()) {
    const shader = shaders[n]
    if (!program || !shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program!)
  const parallel = gl.getExtension('KHR_parallel_shader_compile')
  while (
    parallel &&
    !gl.isContextLost() &&
    !gl.getProgramParameter(program!, parallel.COMPLETION_STATUS_KHR)
  )
    await new Promise((resolve) => setTimeout(resolve, 10))
  // The program keeps what it needs of them.
  for (const shader of shaders) gl.deleteShader(shader)
  return gl.getProgramParameter(program!, gl.LINK_STATUS) ? program : null
}

/** Everything that lives on the graphics card. A lost context takes all of it away. */
async function createResources(gl: WebGL2RenderingContext) {
  const [pieces, fill] = await Promise.all([
    createProgram(gl, PIECE_VERTEX, PIECE_FRAGMENT),
    createProgram(gl, FILL_VERTEX, FILL_FRAGMENT),
  ])
  if (!pieces || !fill || gl.isContextLost()) return null

  const buffer = gl.createBuffer()
  const pieceLayout = gl.createVertexArray()
  const noLayout = gl.createVertexArray()
  gl.bindVertexArray(pieceLayout)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  const pieceBytes = PIECE_VALUES * Float32Array.BYTES_PER_ELEMENT
  for (const n of [0, 1]) {
    gl.enableVertexAttribArray(n)
    gl.vertexAttribDivisor(n, 1)
    gl.vertexAttribPointer(n, 4, gl.FLOAT, false, pieceBytes, (n * pieceBytes) / 2)
  }

  const coveredTexture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, coveredTexture)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, TILE, TILE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  const covered = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, covered)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, coveredTexture, 0)
  const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)

  gl.viewport(0, 0, TILE, TILE)
  gl.clearColor(0, 0, 0, 0)
  gl.enable(gl.BLEND)
  gl.enable(gl.SCISSOR_TEST)
  for (const program of [pieces, fill]) {
    gl.useProgram(program)
    gl.uniform1f(gl.getUniformLocation(program, 'size'), TILE)
  }
  const resources = {
    pieces,
    pieceLayout,
    view: gl.getUniformLocation(pieces, 'view'),
    pieceColor: gl.getUniformLocation(pieces, 'color'),
    fill,
    noLayout,
    box: gl.getUniformLocation(fill, 'box'),
    fillColor: gl.getUniformLocation(fill, 'color'),
    asFactor: gl.getUniformLocation(fill, 'asFactor'),
    covered,
    release() {
      gl.deleteProgram(pieces)
      gl.deleteProgram(fill)
      gl.deleteBuffer(buffer)
      gl.deleteVertexArray(pieceLayout)
      gl.deleteVertexArray(noLayout)
      gl.deleteFramebuffer(covered)
      gl.deleteTexture(coveredTexture)
    },
  }
  if (complete) return resources
  resources.release()
  return null
}
type Resources = NonNullable<Awaited<ReturnType<typeof createResources>>>

/** Pixels of a tile, from its top left corner. */
interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/**
 * Draws ink on the graphics card, one tile after another, and copies each tile to the canvas of the
 * page. Tiles have fixed places on the page, so a pixel is computed the same way for every area.
 *
 * Null if the browser has no WebGL, or only a slow one without graphics card.
 */
export async function createWebglPainter(events: WebglPainterEvents): Promise<WebglPainter | null> {
  // Never part of the page. Not every browser can use WebGL on an `OffscreenCanvas`.
  const surface = document.createElement('canvas')
  surface.width = surface.height = TILE
  const context = surface.getContext('webgl2', {
    // The shaders make soft edges themselves.
    antialias: false,
    depth: false,
    stencil: false,
    failIfMajorPerformanceCaveat: true,
  })
  if (!context) return null
  const gl = context
  let resources = await createResources(gl)
  if (!resources) {
    freeSurface()
    return null
  }
  let disposed = false
  const readColor = createColorReader()
  const writer = createPieceWriter(MAX_PIECES, drawPieces)

  function freeSurface() {
    // Otherwise the memory stays until the next garbage collection.
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    surface.width = surface.height = 1
  }

  /** Sends the collected pieces to the current target. */
  function drawPieces() {
    if (!writer.count) return
    gl.bufferData(gl.ARRAY_BUFFER, writer.values, gl.STREAM_DRAW, 0, writer.count * PIECE_VALUES)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, writer.count)
    writer.count = 0
  }

  function setScissor({ left, top, right, bottom }: Box) {
    gl.scissor(left, TILE - bottom, Math.max(0, right - left), Math.max(0, bottom - top))
  }

  /** Draws a stroke that is one shape: first where it is, then its color, once for each pixel. */
  function drawShape(gpu: Resources, stroke: InkStroke, style: StrokeStyle, box: Box) {
    const [red, green, blue] = readColor(style.color)
    const { alpha } = style
    setScissor(box)
    gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.covered)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.blendEquation(gl.MAX)
    gl.uniform4f(gpu.pieceColor, 1, 1, 1, 1)
    writer.squareEnds = style.squareEnds
    traceStroke(stroke, writer)
    drawPieces()
    gl.blendEquation(gl.FUNC_ADD)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)

    gl.useProgram(gpu.fill)
    gl.bindVertexArray(gpu.noLayout)
    gl.uniform4f(gpu.box, box.left, box.top, box.right, box.bottom)
    gl.uniform4f(gpu.fillColor, red * alpha, green * alpha, blue * alpha, alpha)
    const fill = (asFactor: boolean) => {
      gl.uniform1i(gpu.asFactor, Number(asFactor))
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    if (style.blend === 'multiply') {
      // Two steps: darken the ink below, then add color where there is none.
      gl.blendFuncSeparate(gl.ZERO, gl.SRC_COLOR, gl.ZERO, gl.ONE)
      fill(true)
      gl.blendFuncSeparate(gl.ONE_MINUS_DST_ALPHA, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    } else if (style.blend === 'screen')
      gl.blendFuncSeparate(gl.ONE_MINUS_DST_COLOR, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    fill(false)
    gl.useProgram(gpu.pieces)
    gl.bindVertexArray(gpu.pieceLayout)
  }

  /** `view` has the scale and offset from paper to the pixels of the tile. */
  function drawTile(
    gpu: Resources,
    strokes: readonly InkStroke[],
    view: readonly [scale: number, x: number, y: number],
    box: Box,
    dark: boolean,
  ) {
    const [scale, offsetX, offsetY] = view
    setScissor(box)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(gpu.pieces)
    gl.bindVertexArray(gpu.pieceLayout)
    gl.uniform3f(gpu.view, ...view)
    // Layered strokes of the same look that follow each other are sent together.
    let batch = ''
    for (const stroke of strokes) {
      const style = strokeStyle(stroke, dark)
      const look = style.layered ? `${style.color} ${style.alpha}` : ''
      if (look !== batch) drawPieces()
      if (!style.layered) {
        const { minX, minY, maxX, maxY } = inkExtent(stroke)
        drawShape(gpu, stroke, style, {
          left: Math.max(box.left, Math.floor(minX * scale + offsetX) - 1),
          top: Math.max(box.top, Math.floor(minY * scale + offsetY) - 1),
          right: Math.min(box.right, Math.ceil(maxX * scale + offsetX) + 1),
          bottom: Math.min(box.bottom, Math.ceil(maxY * scale + offsetY) + 1),
        })
      } else {
        if (look !== batch) {
          const [red, green, blue] = readColor(style.color)
          const { alpha } = style
          setScissor(box)
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
          gl.uniform4f(gpu.pieceColor, red * alpha, green * alpha, blue * alpha, alpha)
          writer.squareEnds = style.squareEnds
        }
        traceStroke(stroke, writer)
      }
      batch = look
    }
    drawPieces()
  }

  function onLost(event: Event) {
    // Without this the browser would never give the context back.
    event.preventDefault()
    resources = null
    events.lost()
  }
  async function onRestored() {
    const next = await createResources(gl).catch(() => null)
    if (!next || disposed || gl.isContextLost()) return
    resources = next
    events.restored()
  }
  surface.addEventListener('webglcontextlost', onLost)
  surface.addEventListener('webglcontextrestored', onRestored)

  return {
    paint(ctx, canvas, view, area, strokes, dark) {
      const gpu = resources
      if (!gpu || gl.isContextLost()) return false
      const [scale, , , , panX, panY] = viewTransform(canvas, view)
      const right = area.x + area.width
      const bottom = area.y + area.height
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      for (let tileY = Math.floor(area.y / TILE) * TILE; tileY < bottom; tileY += TILE)
        for (let tileX = Math.floor(area.x / TILE) * TILE; tileX < right; tileX += TILE) {
          const x = Math.max(tileX, area.x)
          const y = Math.max(tileY, area.y)
          const endX = Math.min(tileX + TILE, right)
          const endY = Math.min(tileY + TILE, bottom)
          const { paper, width, height } = pixelArea(canvas, view, x, y, endX, endY)
          ctx.clearRect(x, y, width, height)
          const inTile = strokes.filter((stroke) => overlaps(inkExtent(stroke), paper))
          if (!inTile.length) continue
          const box = {
            left: x - tileX,
            top: y - tileY,
            right: endX - tileX,
            bottom: endY - tileY,
          }
          drawTile(gpu, inTile, [scale, panX - tileX, panY - tileY], box, dark)
          ctx.drawImage(surface, box.left, box.top, width, height, x, y, width, height)
        }
      ctx.restore()
      return !gl.isContextLost()
    },
    dispose() {
      disposed = true
      surface.removeEventListener('webglcontextlost', onLost)
      surface.removeEventListener('webglcontextrestored', onRestored)
      resources?.release()
      resources = null
      freeSurface()
    },
  }
}

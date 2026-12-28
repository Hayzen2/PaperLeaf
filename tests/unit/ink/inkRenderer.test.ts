import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebglPainterEvents } from '@/features/ink/drawing/webgl/webglPainter'

const create = vi.hoisted(() => vi.fn())
vi.mock('@/features/ink/drawing/webgl/webglPainter', () => ({ createWebglPainter: create }))

const SETTING = 'paperleaf.experimental.inkRenderer'

/** A renderer that can be lost and brought back like a real one. */
function fakePainter() {
  const painter = { paint: vi.fn(() => true), dispose: vi.fn() }
  let events!: WebglPainterEvents
  create.mockImplementation(async (given: WebglPainterEvents) => {
    events = given
    return painter
  })
  return { painter, lose: () => events.lost(), restore: () => events.restored() }
}

/** Everything starts new for each test, because the renderer is shared by the window. */
async function start(setting: string | null = 'webgl') {
  vi.resetModules()
  vi.stubGlobal('localStorage', { getItem: (key: string) => (key === SETTING ? setting : null) })
  vi.stubGlobal('requestIdleCallback', (run: () => void) => run())
  return await import('@/features/ink/drawing/inkRenderer')
}
/** Lets the delayed start happen, and everything that follows from it at once. */
const settled = () => vi.advanceTimersByTimeAsync(1000)

beforeEach(() => {
  vi.useFakeTimers()
  create.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the choice of the renderer', () => {
  it.each([[null], ['canvas'], ['anything']])(
    'is Canvas 2D when the setting is %s',
    async (value) => {
      const { connectInkRenderer } = await start(value)
      const connection = connectInkRenderer(() => {})
      await settled()
      expect(create).not.toHaveBeenCalled()
      expect(connection.painter()).toBeNull()
    },
  )

  it('is Canvas 2D when settings cannot be read', async () => {
    const { connectInkRenderer } = await start()
    vi.stubGlobal('localStorage', undefined)
    const connection = connectInkRenderer(() => {})
    await settled()
    expect(connection.painter()).toBeNull()
  })

  it('is WebGL once it is ready, and surfaces hear of it', async () => {
    const { painter } = fakePainter()
    const { connectInkRenderer } = await start()
    const changed = vi.fn()
    const connection = connectInkRenderer(changed)
    expect(connection.painter()).toBeNull()
    await settled()
    expect(connection.painter()).toBe(painter)
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['is not supported', () => create.mockResolvedValue(null)],
    ['throws', () => create.mockRejectedValue(new Error('No shader'))],
  ])('stays Canvas 2D without another attempt when WebGL %s', async (_, prepare) => {
    prepare()
    const { connectInkRenderer } = await start()
    const changed = vi.fn()
    const first = connectInkRenderer(changed)
    await settled()
    connectInkRenderer(changed)
    await settled()
    expect(first.painter()).toBeNull()
    expect(changed).not.toHaveBeenCalled()
    expect(create).toHaveBeenCalledTimes(1)
  })
})

describe('a lost graphics context', () => {
  it('means Canvas 2D for every surface until it is back', async () => {
    const { painter, lose, restore } = fakePainter()
    const { connectInkRenderer } = await start()
    const [one, two] = [vi.fn(), vi.fn()]
    const connection = connectInkRenderer(one)
    connectInkRenderer(two)
    await settled()
    lose()
    expect(connection.painter()).toBeNull()
    expect([one, two].map(({ mock }) => mock.calls.length)).toEqual([2, 2])
    restore()
    expect(connection.painter()).toBe(painter)
    expect(two).toHaveBeenCalledTimes(3)
  })
})

describe('the shared renderer', () => {
  it('is given up when its context is lost again and again', async () => {
    const { painter, lose, restore } = fakePainter()
    const { connectInkRenderer, MAX_LOSSES } = await start()
    const connection = connectInkRenderer(() => {})
    await settled()
    for (let n = 1; n < MAX_LOSSES; n++) {
      lose()
      restore()
      expect(connection.painter()).toBe(painter)
    }
    lose()
    expect(painter.dispose).toHaveBeenCalledTimes(1)
    connectInkRenderer(() => {})
    await settled()
    expect(connection.painter()).toBeNull()
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('is made once for all surfaces', async () => {
    fakePainter()
    const { connectInkRenderer } = await start()
    connectInkRenderer(() => {})
    connectInkRenderer(() => {})
    await settled()
    connectInkRenderer(() => {})
    await settled()
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('stays for a moment after the last surface, then gives its memory back', async () => {
    const { painter } = fakePainter()
    const { connectInkRenderer, IDLE_MS } = await start()
    const first = connectInkRenderer(() => {})
    await settled()
    first.release()
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1)
    const second = connectInkRenderer(() => {})
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2)
    expect(painter.dispose).not.toHaveBeenCalled()
    second.release()
    await vi.advanceTimersByTimeAsync(IDLE_MS)
    expect(painter.dispose).toHaveBeenCalledTimes(1)
    connectInkRenderer(() => {})
    await settled()
    expect(create).toHaveBeenCalledTimes(2)
  })

  it('is given back when no surface is left before it is ready', async () => {
    const { painter } = fakePainter()
    let ready!: () => void
    create.mockImplementation(() => new Promise((resolve) => (ready = () => resolve(painter))))
    const { connectInkRenderer, IDLE_MS } = await start()
    const only = connectInkRenderer(() => {})
    await settled()
    only.release()
    await vi.advanceTimersByTimeAsync(IDLE_MS)
    ready()
    await settled()
    expect(painter.dispose).toHaveBeenCalledTimes(1)
  })

  it('does not tell surfaces that are gone', async () => {
    const { lose } = fakePainter()
    const { connectInkRenderer } = await start()
    const gone = vi.fn()
    connectInkRenderer(() => {})
    connectInkRenderer(gone).release()
    await settled()
    lose()
    expect(gone).not.toHaveBeenCalled()
  })
})

describe('the start', () => {
  it('waits until the opened page is drawn', async () => {
    fakePainter()
    const { connectInkRenderer, START_DELAY_MS } = await start()
    connectInkRenderer(() => {})
    await vi.advanceTimersByTimeAsync(START_DELAY_MS - 1)
    expect(create).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('waits until the browser is idle', async () => {
    fakePainter()
    const { connectInkRenderer, START_DELAY_MS } = await start()
    let idle!: () => void
    vi.stubGlobal('requestIdleCallback', (run: () => void) => (idle = run))
    connectInkRenderer(() => {})
    await vi.advanceTimersByTimeAsync(START_DELAY_MS * 3)
    expect(create).not.toHaveBeenCalled()
    idle()
    await settled()
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('works in browsers that cannot tell when they are idle', async () => {
    fakePainter()
    const { connectInkRenderer } = await start()
    vi.stubGlobal('requestIdleCallback', undefined)
    connectInkRenderer(() => {})
    await settled()
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('never interrupts writing', async () => {
    fakePainter()
    const { connectInkRenderer, START_DELAY_MS } = await start()
    let writing = true
    connectInkRenderer(
      () => {},
      () => writing,
    )
    connectInkRenderer(() => {})
    await vi.advanceTimersByTimeAsync(START_DELAY_MS * 5)
    expect(create).not.toHaveBeenCalled()
    writing = false
    await vi.advanceTimersByTimeAsync(START_DELAY_MS)
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('does not happen when the handwriting was closed before', async () => {
    fakePainter()
    const { connectInkRenderer, START_DELAY_MS, IDLE_MS } = await start()
    connectInkRenderer(() => {}).release()
    await vi.advanceTimersByTimeAsync(IDLE_MS * 2)
    expect(create).not.toHaveBeenCalled()
    connectInkRenderer(() => {})
    await vi.advanceTimersByTimeAsync(START_DELAY_MS)
    expect(create).toHaveBeenCalledTimes(1)
  })
})

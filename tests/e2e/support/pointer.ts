import type { Page } from '@playwright/test'
import type { EncodedStroke } from '../../../src/features/ink/types'

export interface PenOptions {
  pressure?: number
  button?: 'tip' | 'barrel'
}

export interface Finger {
  id: number
  x: number
  y: number
}

/**
 * Simulated pen and touch. Input goes through Chromium's own event handling, unlike events
 * created by a page script. It says nothing about how a real device behaves, and it cannot
 * simulate the eraser end of a pen.
 */
export async function pointerInput(page: Page) {
  const session = await page.context().newCDPSession(page)
  let pressed: 'left' | 'right' | null = null

  return {
    async pen(
      type: 'down' | 'move' | 'up' | 'hover',
      x: number,
      y: number,
      { pressure = 0.5, button = 'tip' }: PenOptions = {},
    ): Promise<void> {
      if (type === 'down') pressed = button === 'barrel' ? 'right' : 'left'
      const active = type === 'hover' ? null : pressed
      if (type === 'up') pressed = null
      const held = active === 'right' ? 2 : active === 'left' ? 1 : 0
      await session.send('Input.dispatchMouseEvent', {
        type: type === 'down' ? 'mousePressed' : type === 'up' ? 'mouseReleased' : 'mouseMoved',
        x,
        y,
        button: active ?? 'none',
        buttons: type === 'up' ? 0 : held,
        clickCount: type === 'down' || type === 'up' ? 1 : 0,
        force: held && type !== 'up' ? pressure : 0,
        pointerType: 'pen',
      })
    },

    /** `fingers` is the full list of fingers on the screen after this change. */
    async touch(type: 'start' | 'move' | 'end' | 'cancel', fingers: Finger[]): Promise<void> {
      const types = {
        start: 'touchStart',
        move: 'touchMove',
        // Chromium accepts an end only without fingers. It lifts a finger that is missing
        // from a move while others stay down.
        end: fingers.length ? 'touchMove' : 'touchEnd',
        cancel: 'touchCancel',
      } as const
      await session.send('Input.dispatchTouchEvent', {
        type: types[type],
        touchPoints: type === 'cancel' ? [] : fingers.map(({ id, x, y }) => ({ id, x, y })),
      })
    },
  }
}

export type PointerInput = Awaited<ReturnType<typeof pointerInput>>

/** The strokes of a page or typed note as they are in IndexedDB. */
export async function storedStrokes(page: Page, pageId: string): Promise<EncodedStroke[]> {
  return page.evaluate(
    (id) =>
      new Promise<EncodedStroke[]>((resolve, reject) => {
        const request = indexedDB.open('paperleaf')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const read = db.transaction('documents').objectStore('documents').get(id)
          read.onerror = () => reject(read.error)
          read.onsuccess = () => {
            db.close()
            const nodes: { type: string; attrs?: { strokes?: EncodedStroke[] } }[] =
              read.result?.content?.content ?? []
            resolve(nodes.find((node) => node.type === 'inkBlock')?.attrs?.strokes ?? [])
          }
        }
      }),
    pageId,
  )
}

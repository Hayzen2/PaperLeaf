import { describe, expect, it } from 'vitest'
import { contactOf } from '@/features/ink/pointerInput'
import {
  createGestureOwner,
  resultOf,
  type ActionKind,
  type Contact,
  type Device,
  type EndReason,
} from '@/features/ink/gestures'

describe('how an action ends', () => {
  const kinds: ActionKind[] = ['draw', 'erase', 'shape', 'select', 'move']
  const table: [EndReason, Device, (kind: ActionKind) => 'save' | 'discard'][] = [
    ['lifted', 'pen', () => 'save'],
    ['lifted', 'mouse', () => 'save'],
    ['lifted', 'touch', () => 'save'],
    ['cancelled', 'pen', (kind) => (kind === 'draw' ? 'save' : 'discard')],
    ['cancelled', 'mouse', (kind) => (kind === 'draw' ? 'save' : 'discard')],
    ['cancelled', 'touch', () => 'discard'],
    ['replaced', 'touch', () => 'discard'],
    ['interrupted', 'pen', (kind) => (kind === 'draw' ? 'save' : 'discard')],
    ['interrupted', 'mouse', (kind) => (kind === 'draw' ? 'save' : 'discard')],
    ['interrupted', 'touch', (kind) => (kind === 'draw' ? 'save' : 'discard')],
  ]
  for (const [reason, device, expected] of table)
    for (const kind of kinds)
      it(`${kind} by ${device}, ${reason}`, () =>
        expect(resultOf(kind, device, reason)).toBe(expected(kind)))
})

describe('which contacts can act', () => {
  const at = (pointerType: string, button: number, buttons: number) =>
    contactOf({ pointerType, button, buttons })
  it.each([
    ['main mouse button', 'mouse', 0, 1, { device: 'mouse', eraser: false }],
    ['finger', 'touch', 0, 1, { device: 'touch', eraser: false }],
    ['pen tip', 'pen', 0, 1, { device: 'pen', eraser: false }],
    ['eraser end', 'pen', 5, 32, { device: 'pen', eraser: true }],
    ['eraser end reported as buttons only', 'pen', 0, 32, { device: 'pen', eraser: true }],
    ['unknown device', '', 0, 1, { device: 'mouse', eraser: false }],
    ['right mouse button', 'mouse', 2, 2, null],
    ['middle mouse button', 'mouse', 1, 4, null],
    ['barrel button', 'pen', 2, 2, null],
    ['tip with the barrel button held', 'pen', 0, 3, null],
  ] as const)('%s', (_, type, button, buttons, expected) =>
    expect(at(type, button, buttons)).toEqual(expected),
  )
})

function setup() {
  const calls: string[] = []
  const owner = createGestureOwner((id, active) => calls.push(`protect ${id} ${active}`))
  const down = (
    pointerId: number,
    device: Device,
    surfaceId = 'p1',
    extra: Partial<Contact> = {},
    end?: () => void,
  ) =>
    owner.down(
      {
        pointerId,
        device,
        surfaceId,
        isPrimary: true,
        documentId: surfaceId,
        kind: 'draw',
        x: 0,
        y: 0,
        ...extra,
      },
      (gesture) => {
        calls.push(`begin ${gesture.kind} ${surfaceId}`)
        return {
          move: (event) => calls.push(`move ${event.pointerId}`),
          end: (result) => {
            calls.push(`end ${result} ${surfaceId}`)
            end?.()
          },
        }
      },
    )
  const second = { isPrimary: false }
  const move = (pointerId: number, buttons = 1, x = 0, y = 0) =>
    owner.move({ pointerId, buttons, clientX: x, clientY: y } as PointerEvent)
  return { owner, calls, down, move, second, take: () => calls.splice(0) }
}

describe('overlapping input', () => {
  it('a pen replaces touch on another page and releases it first', () => {
    const { down, take } = setup()
    down(1, 'touch')
    take()
    expect(down(2, 'pen', 'p2')).not.toBeNull()
    expect(take()).toEqual([
      'end discard p1',
      'protect p1 false',
      'protect p2 true',
      'begin draw p2',
    ])
  })

  it.each(['pen', 'mouse'] as const)('%s ignores other contacts on any page', (device) => {
    const { owner, down, move, take, second } = setup()
    const id = down(1, device)
    take()
    expect(down(2, 'touch', 'p2')).toBeNull()
    expect(down(3, 'touch', 'p1', second)).toBeNull()
    expect(down(4, 'pen', 'p2')).toBeNull()
    expect(down(5, 'mouse', 'p2')).toBeNull()
    move(2)
    owner.up(2)
    owner.cancel(3)
    owner.up(4)
    expect(take()).toEqual([])
    expect(owner.isActive(id!)).toBe(true)
  })

  it.each(['draw', 'erase', 'shape', 'select', 'move'] as const)(
    'a second finger discards %s and starts a pinch, also on another page',
    (kind) => {
      const { owner, down, take, second } = setup()
      const first = down(1, 'touch', 'p1', { kind, x: 10, y: 20 })
      take()
      const pinch = down(2, 'touch', 'p2', { ...second, x: 30, y: 40 })
      expect(pinch).not.toBe(first)
      expect(take()).toEqual(['end discard p1', 'protect p1 false', 'begin pinch p2'])
      expect(owner.active).toMatchObject({ kind: 'pinch', pointers: [1, 2], documentId: null })
      expect([...owner.active!.positions]).toEqual([
        [1, { x: 10, y: 20 }],
        [2, { x: 30, y: 40 }],
      ])
    },
  )

  it('panning becomes a pinch with a new id', () => {
    const { owner, down, second } = setup()
    const pan = down(1, 'touch', 'p1', { kind: 'pan', documentId: null })
    const pinch = down(2, 'touch', 'p1', { ...second, kind: 'pan', documentId: null })
    expect(owner.active!.kind).toBe('pinch')
    expect(pinch).not.toBe(pan)
  })

  it('a third finger, and the finger left after a pinch, do nothing', () => {
    const { owner, down, move, take, second } = setup()
    down(1, 'touch')
    down(2, 'touch', 'p1', second)
    take()
    expect(down(3, 'touch', 'p1', second)).toBeNull()
    move(3)
    expect(take()).toEqual([])
    owner.up(1)
    expect(take()).toEqual(['end save p1'])
    move(2)
    move(3)
    expect(down(4, 'touch', 'p1', second)).toBeNull()
    expect(take()).toEqual([])
    for (const id of [2, 3, 4]) owner.up(id)
    expect(down(5, 'touch')).not.toBeNull()
  })

  it.each(['pan', 'pinch'] as const)('a pen starts during a %s', (kind) => {
    const { owner, down, take, second } = setup()
    down(1, 'touch', 'p1', { kind: 'pan', documentId: null })
    if (kind === 'pinch') down(2, 'touch', 'p1', second)
    take()
    down(9, 'pen', 'p2')
    expect(take().slice(1)).toEqual(['protect p2 true', 'begin draw p2'])
    expect(owner.active!.device).toBe('pen')
  })

  it('an ignored touch stays ignored after the pen lifts, but a pen can start', () => {
    const { owner, down, move, take, second } = setup()
    down(1, 'pen')
    down(2, 'touch')
    owner.up(1)
    take()
    move(2)
    expect(down(3, 'touch', 'p1', second)).toBeNull()
    expect(take()).toEqual([])
    expect(down(1, 'pen')).not.toBeNull()
  })

  it('a primary touch, a reused number and a reset each forget old touches', () => {
    for (const forget of ['primary', 'reused', 'reset'] as const) {
      const { owner, down, second } = setup()
      down(1, 'pen')
      down(2, 'touch')
      owner.up(1)
      if (forget === 'reset') owner.reset()
      const id =
        forget === 'primary'
          ? down(3, 'touch')
          : down(forget === 'reused' ? 2 : 3, 'touch', 'p1', second)
      expect(id, forget).not.toBeNull()
    }
  })

  it('a touch action whose end was never reported does not turn the next touch into a pinch', () => {
    const { owner, down, take } = setup()
    down(1, 'touch')
    take()
    down(2, 'touch')
    expect(take()).toEqual([
      'end discard p1',
      'protect p1 false',
      'protect p1 true',
      'begin draw p1',
    ])
    expect(owner.active!.pointers).toEqual([2])
  })
})

describe('ending once', () => {
  it('ends and releases protection once', () => {
    const { owner, down, take } = setup()
    const id = down(1, 'pen')!
    take()
    owner.up(1)
    owner.up(1)
    owner.cancel(1)
    owner.captureLost(id, 1)
    owner.interrupt(id)
    expect(take()).toEqual(['end save p1', 'protect p1 false'])
    expect(owner.active).toBeNull()
  })

  it('ends when a pen or mouse moves with nothing pressed, but not for touch', () => {
    const { down, move, take, owner } = setup()
    down(1, 'pen')
    take()
    move(1, 0)
    expect(take()).toEqual(['end save p1', 'protect p1 false'])
    down(2, 'touch')
    move(2, 0)
    expect(owner.active).not.toBeNull()
  })

  it('late events of an old gesture do not touch a newer one with the same pointer', () => {
    const { owner, down, take } = setup()
    const old = down(1, 'mouse')!
    owner.up(1)
    const current = down(1, 'mouse')!
    take()
    owner.captureLost(old, 1)
    owner.interrupt(old)
    expect(take()).toEqual([])
    expect(owner.isActive(old)).toBe(false)
    expect(owner.isActive(current)).toBe(true)
    owner.captureLost(current, 2)
    expect(owner.isActive(current)).toBe(true)
    owner.captureLost(current, 1)
    expect(owner.isActive(current)).toBe(false)
  })

  it('never reuses an id, also after a reset', () => {
    const { owner, down } = setup()
    const ids = [down(1, 'pen')]
    owner.reset()
    expect(owner.active).toBeNull()
    ids.push(down(1, 'pen'))
    owner.interrupt()
    expect(owner.active).toBeNull()
    ids.push(down(1, 'pen'))
    expect(new Set(ids).size).toBe(3)
  })

  it('releases protection when an ending or a start fails', () => {
    const { owner, down, take } = setup()
    down(1, 'pen', 'p1', {}, () => {
      throw new Error('full')
    })
    take()
    expect(() => owner.up(1)).toThrow('full')
    expect(take()).toEqual(['end save p1', 'protect p1 false'])
    expect(() =>
      owner.down(
        {
          pointerId: 1,
          device: 'pen',
          surfaceId: 'p1',
          isPrimary: true,
          documentId: 'p1',
          kind: 'draw',
          x: 0,
          y: 0,
        },
        () => {
          throw new Error('broken')
        },
      ),
    ).toThrow('broken')
    expect(take()).toEqual(['protect p1 true', 'protect p1 false'])
    expect(down(1, 'pen')).not.toBeNull()
  })

  it('keeps interrupted freehand and discards an interrupted eraser', () => {
    const { owner, down, take } = setup()
    down(1, 'touch')
    owner.interrupt()
    down(1, 'pen', 'p1', { kind: 'erase' })
    owner.interrupt()
    expect(take().filter((call) => call.startsWith('end'))).toEqual([
      'end save p1',
      'end discard p1',
    ])
  })
})

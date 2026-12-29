/**
 * Decides which pointer may act on handwriting and how an action ends. One gesture runs per
 * window, so a resting hand or a second device cannot disturb a stroke, not even on another
 * page. Knows nothing about Vue or the DOM.
 */
export type Device = 'mouse' | 'pen' | 'touch'
export type ActionKind = 'draw' | 'erase' | 'shape' | 'select' | 'move' | 'pan' | 'pinch'
export type EndReason = 'lifted' | 'cancelled' | 'replaced' | 'interrupted'
export type EndResult = 'save' | 'discard'

export interface Position {
  x: number
  y: number
}

export interface ActiveGesture {
  /** Never reused, unlike pointer numbers. */
  readonly id: number
  readonly surfaceId: string
  readonly kind: ActionKind
  readonly device: Device
  /** One pointer, or two while pinching. */
  readonly pointers: readonly number[]
  /** Last known position of each pointer in the window. */
  readonly positions: ReadonlyMap<number, Position>
  /** Set for actions that can change a document. */
  readonly documentId: string | null
}

export interface GestureHandlers {
  move(event: PointerEvent): void
  /** Applies or restores everything before it returns. */
  end(result: EndResult): void
}

export interface Contact extends Position {
  pointerId: number
  /** True for the first touch when no other touch is active. */
  isPrimary: boolean
  surfaceId: string
  device: Device
  documentId: string | null
  /** Pinching is decided here, so a contact never asks for it. */
  kind: Exclude<ActionKind, 'pinch'>
}

export interface GestureOwner {
  readonly active: ActiveGesture | null
  /** Returns the id of the new gesture, or null if the contact is ignored. */
  down(contact: Contact, begin: (gesture: ActiveGesture) => GestureHandlers): number | null
  move(event: PointerEvent): void
  up(pointerId: number): void
  cancel(pointerId: number): void
  /** Does nothing unless `gestureId` is still the active gesture. */
  captureLost(gestureId: number, pointerId: number): void
  isActive(gestureId: number): boolean
  /** Ends the active gesture, or only the given one if it is still active. */
  interrupt(gestureId?: number): void
  /** Ends the active gesture and forgets every ignored touch. */
  reset(): void
}

/**
 * Unfinished handwriting is still content, so it is kept unless it came from a finger that the
 * system or another contact took away. Other unfinished changes were never confirmed.
 */
export function resultOf(kind: ActionKind, device: Device, reason: EndReason): EndResult {
  if (reason === 'lifted' || kind === 'pan' || kind === 'pinch') return 'save'
  if (kind !== 'draw') return 'discard'
  return reason === 'interrupted' || device !== 'touch' ? 'save' : 'discard'
}

export function createGestureOwner(
  protect: (documentId: string, active: boolean) => void,
  /** Called when `active` changes, so that a store can follow it. */
  changed?: (active: ActiveGesture | null) => void,
): GestureOwner {
  let lastId = 0
  let current: {
    gesture: ActiveGesture
    positions: Map<number, Position>
    handlers: GestureHandlers | null
  } | null = null
  /** Touches that must not act until they lift. */
  const ignored = new Set<number>()

  function release(gesture: ActiveGesture) {
    if (gesture.documentId) protect(gesture.documentId, false)
  }

  /** `gone` pointers are no longer on the screen. The others stay ignored until they lift. */
  function finish(reason: EndReason, gone: readonly number[] = []) {
    if (!current) return
    const { gesture, handlers } = current
    // Cleared first, so a second or late ending finds nothing to end.
    current = null
    changed?.(null)
    if (gesture.device === 'touch')
      for (const id of gesture.pointers) if (!gone.includes(id)) ignored.add(id)
    try {
      handlers?.end(resultOf(gesture.kind, gesture.device, reason))
    } finally {
      release(gesture)
    }
  }

  function start(
    contact: Contact,
    kind: ActionKind,
    positions: Map<number, Position>,
    begin: (gesture: ActiveGesture) => GestureHandlers,
  ) {
    const gesture: ActiveGesture = {
      id: ++lastId,
      surfaceId: contact.surfaceId,
      kind,
      device: contact.device,
      pointers: [...positions.keys()],
      positions,
      documentId: kind === 'pan' || kind === 'pinch' ? null : contact.documentId,
    }
    const entry = { gesture, positions, handlers: null as GestureHandlers | null }
    current = entry
    try {
      if (gesture.documentId) protect(gesture.documentId, true)
      changed?.(gesture)
      entry.handlers = begin(gesture)
    } catch (cause) {
      if (current === entry) {
        current = null
        changed?.(null)
        release(gesture)
      }
      throw cause
    }
    return gesture.id
  }

  const owns = (pointerId: number) => current?.positions.has(pointerId) ?? false

  return {
    get active() {
      return current?.gesture ?? null
    },
    down(contact, begin) {
      const { pointerId, device, x, y } = contact
      // The browser starts a number, or a first touch, again only after the old one ended.
      ignored.delete(pointerId)
      if (owns(pointerId)) finish('cancelled', [pointerId])
      if (device === 'touch' && contact.isPrimary) {
        ignored.clear()
        if (current?.gesture.device === 'touch') finish('cancelled', current.gesture.pointers)
      }
      const own = new Map([[pointerId, { x, y }]])
      if (!current) {
        if (device !== 'touch' || !ignored.size) return start(contact, contact.kind, own, begin)
        ignored.add(pointerId)
        return null
      }
      const { gesture, positions } = current
      if (device !== 'touch') {
        if (gesture.device !== 'touch') return null
        finish('replaced')
        return start(contact, contact.kind, own, begin)
      }
      if (gesture.device !== 'touch' || gesture.kind === 'pinch') {
        ignored.add(pointerId)
        return null
      }
      finish('replaced', gesture.pointers)
      return start(contact, 'pinch', new Map([...positions, ...own]), begin)
    },
    move(event) {
      if (!current || !owns(event.pointerId)) return
      // The end of a pen or mouse can get lost outside the window.
      if (current.gesture.device !== 'touch' && event.buttons === 0) {
        finish('lifted', [event.pointerId])
        return
      }
      current.positions.set(event.pointerId, { x: event.clientX, y: event.clientY })
      current.handlers?.move(event)
    },
    up(pointerId) {
      if (owns(pointerId)) finish('lifted', [pointerId])
      else ignored.delete(pointerId)
    },
    cancel(pointerId) {
      if (owns(pointerId)) finish('cancelled', [pointerId])
      else ignored.delete(pointerId)
    },
    captureLost(gestureId, pointerId) {
      if (current?.gesture.id === gestureId && owns(pointerId)) finish('cancelled')
    },
    isActive: (gestureId) => current?.gesture.id === gestureId,
    interrupt(gestureId) {
      if (gestureId === undefined || current?.gesture.id === gestureId) finish('interrupted')
    },
    reset() {
      finish('interrupted')
      ignored.clear()
    },
  }
}

export const UNDO_MS = 10_000

export interface Countdown {
  /** Hover or focus started or ended for one reason; paused while any reason holds. */
  hold(reason: 'hover' | 'focus', active: boolean): void
  stop(): void
}

export function startCountdown(ms: number, expire: () => void): Countdown {
  let remaining = ms
  let startedAt = Date.now()
  let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(expire, remaining)
  const reasons = new Set<string>()
  let stopped = false
  return {
    hold(reason, active) {
      if (stopped) return
      const wasPaused = reasons.size > 0
      if (active) reasons.add(reason)
      else reasons.delete(reason)
      const paused = reasons.size > 0
      if (paused && !wasPaused && timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
        remaining = Math.max(0, remaining - (Date.now() - startedAt))
      } else if (!paused && wasPaused) {
        startedAt = Date.now()
        timer = setTimeout(expire, remaining)
      }
    },
    stop() {
      stopped = true
      clearTimeout(timer)
      timer = undefined
      reasons.clear()
    },
  }
}

const watched = new WeakSet<ReadonlyMap<string, Countdown>>()

/**
 * Pauses a countdown while its toast is hovered or focused, so Undo never
 * disappears while the user is reading it. Toasts are found by their class.
 */
export function pauseWhileToastInUse(countdowns: ReadonlyMap<string, Countdown>) {
  if (watched.has(countdowns) || typeof document === 'undefined') return
  watched.add(countdowns)
  const operationOf = (target: EventTarget | null) => {
    const toast = (target as Element | null)?.closest?.('.undo-toast')
    const name = [...(toast?.classList ?? [])].find((c) => c.startsWith('undo-op_'))
    return name?.slice('undo-'.length)
  }
  const hold = (reason: 'hover' | 'focus', active: boolean) => (event: Event) => {
    const opId = operationOf(event.target)
    const related = operationOf((event as FocusEvent | PointerEvent).relatedTarget)
    if (opId && opId !== related) countdowns.get(opId)?.hold(reason, active)
  }
  document.addEventListener('pointerover', hold('hover', true))
  document.addEventListener('pointerout', hold('hover', false))
  document.addEventListener('focusin', hold('focus', true))
  document.addEventListener('focusout', hold('focus', false))
}

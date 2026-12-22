/**
 * How long an Undo toast stays when the user does nothing. The countdown
 * stops while the toast is hovered or holds keyboard focus, so reading it or
 * tabbing to its button never makes Undo disappear.
 */
export const UNDO_MS = 10_000

export interface Countdown {
  /** Hover or focus started or ended for one reason; paused while any reason holds. */
  hold(reason: 'hover' | 'focus', active: boolean): void
  stop(): void
}

export function countdown(ms: number, expire: () => void): Countdown {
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

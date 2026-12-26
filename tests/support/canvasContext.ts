/** A drawing context that records its calls. Property changes appear as `['set', name, value]`. */
export function recordedContext() {
  const log: unknown[][] = []
  const target: Record<string | symbol, unknown> = {}
  const ctx = new Proxy(target, {
    get: (_, name) =>
      name in target ? target[name] : (...args: unknown[]) => void log.push([name, ...args]),
    set(_, name, value) {
      target[name] = value
      log.push(['set', name, value])
      return true
    },
  })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, log }
}

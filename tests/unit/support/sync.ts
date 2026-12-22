export function deferred<T = void>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
export function barrier(count: number) {
  const gate = deferred()
  return () => {
    if (--count === 0) gate.resolve()
    return gate.promise
  }
}

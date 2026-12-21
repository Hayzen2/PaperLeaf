import { session } from '../../../storage/db'
import { tabId } from './tabIdentity'
import { split, valid, type Message, type Hint } from './messages'
const signal = 'paperleaf.coordination.signal'
export function channel(receive: (message?: Message) => void, from = tabId) {
  let seq = 0
  const seen = new Map<string, number>()
  let bc: BroadcastChannel | undefined
  function handle(value: unknown) {
    try {
      if (!valid(value)) {
        receive()
        return
      }
      if (value.from === from) return
      const previous = seen.get(value.from) ?? 0
      if (previous >= value.seq) return
      if (previous + 1 !== value.seq) receive()
      seen.set(value.from, value.seq)
      receive(value)
    } catch {
      receive()
    }
  }
  function storage(event: StorageEvent) {
    if (event.key !== signal || !event.newValue) return
    try {
      handle(JSON.parse(event.newValue))
    } catch {
      receive()
    }
  }
  try {
    bc = new BroadcastChannel('paperleaf.coordination.v1')
    bc.onmessage = (event) => handle(event.data)
    bc.onmessageerror = () => receive()
  } catch {
    globalThis.addEventListener?.('storage', storage)
  }
  return {
    send(hint: Hint) {
      for (const message of split({
        ...hint,
        v: 1,
        from,
        seq: seq + 1,
        generation: session.generation,
      })) {
        message.seq = ++seq
        try {
          if (bc) bc.postMessage(message)
          else {
            localStorage.setItem(signal, JSON.stringify(message))
            localStorage.removeItem(signal)
          }
        } catch {
          /* The next save still checks IndexedDB. */
        }
      }
    },
    close() {
      bc?.close()
      globalThis.removeEventListener?.('storage', storage)
    },
  }
}

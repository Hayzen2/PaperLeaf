import { session } from '@/storage/db'
import { tabId } from './tabIdentity'
import { splitMessage, isMessage, type Message, type Hint } from './messages'
const SIGNAL_KEY = 'paperleaf.coordination.signal'

/**
 * Sends messages to other tabs, using localStorage events when BroadcastChannel is
 * missing. `receive` is called without a message when one may have been lost, so
 * the caller must check everything.
 */
export function openMessageChannel(receive: (message?: Message) => void, from = tabId) {
  let seq = 0
  const seen = new Map<string, number>()
  let bc: BroadcastChannel | undefined
  function handle(value: unknown) {
    try {
      if (!isMessage(value)) {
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
    if (event.key !== SIGNAL_KEY || !event.newValue) return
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
      for (const message of splitMessage({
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
            localStorage.setItem(SIGNAL_KEY, JSON.stringify(message))
            localStorage.removeItem(SIGNAL_KEY)
          }
        } catch {
          // A lost message is safe: every save checks the stored revision.
        }
      }
    },
    close() {
      bc?.close()
      globalThis.removeEventListener?.('storage', storage)
    },
  }
}

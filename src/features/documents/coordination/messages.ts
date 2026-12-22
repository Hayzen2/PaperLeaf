import type { DocumentRevision } from '../types'
export type Hint =
  | { type: 'hello' | 'bye' | 'library-replaced' }
  | { type: 'here'; open: string[] }
  | { type: 'doc-opened' | 'doc-closed'; id: string }
  | { type: 'doc-saved'; id: string; n: number; token: string }
  | { type: 'items-changed' | 'items-deleted'; ids: string[] }
export type Message = Hint & { v: 1; seq: number; generation: string; from: string }

const byteSize = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

export function isMessage(value: unknown): value is Message {
  if (!value || typeof value !== 'object') return false
  const m = value as Message
  const str = (x: unknown) => typeof x === 'string' && x.length > 0
  const list = (x: unknown) => Array.isArray(x) && x.every(str)
  if (
    m.v !== 1 ||
    !str(m.from) ||
    !str(m.generation) ||
    !Number.isSafeInteger(m.seq) ||
    m.seq < 1 ||
    byteSize(m) >= 1024
  )
    return false
  switch (m.type) {
    case 'hello':
    case 'bye':
    case 'library-replaced':
      return true
    case 'here':
      return list(m.open)
    case 'doc-opened':
    case 'doc-closed':
      return str(m.id)
    case 'doc-saved':
      return str(m.id) && str(m.token) && Number.isSafeInteger(m.n)
    case 'items-changed':
    case 'items-deleted':
      return list(m.ids)
    default:
      return false
  }
}

/** Splits long id lists, because receivers reject messages of 1 KB or more. */
export function splitMessage(message: Message): Message[] {
  if (byteSize(message) < 1010) return [message]
  if ('ids' in message && message.ids.length > 1) {
    const mid = message.ids.length >> 1
    return [
      ...splitMessage({ ...message, ids: message.ids.slice(0, mid) }),
      ...splitMessage({ ...message, ids: message.ids.slice(mid) }),
    ]
  }
  return []
}

/** Connected while coordination runs. Before that, announcing does nothing. */
export const transport: { send?: (hint: Hint) => void } = {}

export function announce(hint: Hint) {
  transport.send?.(hint)
}

export function notifySaved(id: string, rev: DocumentRevision) {
  announce({ type: 'doc-saved', id, n: rev.n, token: rev.token })
}

import { memoryStorage } from '../../support/storage'
import { expect, it, vi } from 'vitest'
import { splitMessage, isMessage, type Message } from '@/features/documents/coordination/messages'
import { openMessageChannel } from '@/features/documents/coordination/messageChannel'
import { session } from '@/storage/db'
import { deferred } from '../../support/sync'
it('splits lists under 1KB and checks malformed messages', () => {
  const ids = Array.from({ length: 500 }, (_, j) => 'item_' + j)
  const messages = splitMessage({
    from: 'tab',
    generation: 'db',
    v: 1,
    seq: 1,
    type: 'items-changed',
    ids,
  })
  expect(messages.every(isMessage)).toBe(true)
  expect(messages.flatMap((m) => ('ids' in m ? m.ids : []))).toEqual(ids)
  expect(isMessage({ ...messages[0], seq: NaN })).toBe(false)
  expect(isMessage({ type: 'invalid' })).toBe(false)
})
it('transports only revision identifiers across channels', async () => {
  session.generation = 'db'
  const got = deferred<Message | undefined>()
  const a = openMessageChannel(() => {}, 'a'),
    b = openMessageChannel(got.resolve, 'b')
  try {
    a.send({ type: 'doc-saved', id: 'd', n: 2, token: 'r' })
    expect(await got.promise).toEqual({
      from: 'a',
      generation: 'db',
      v: 1,
      seq: 1,
      type: 'doc-saved',
      id: 'd',
      n: 2,
      token: 'r',
    })
  } finally {
    a.close()
    b.close()
  }
})

it('falls back to storage events and requests a refresh on gaps and malformed input', () => {
  const events = new EventTarget()
  const storage = memoryStorage()
  const messages: unknown[] = []
  vi.stubGlobal('BroadcastChannel', undefined)
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events))
  vi.stubGlobal('removeEventListener', events.removeEventListener.bind(events))
  vi.stubGlobal('localStorage', storage)
  const send = (value: string) =>
    events.dispatchEvent(
      Object.assign(new Event('storage'), {
        key: 'paperleaf.coordination.signal',
        newValue: value,
      }),
    )
  storage.setItem = (_key, value) => {
    send(value)
  }
  const a = openMessageChannel(() => {}, 'a'),
    b = openMessageChannel((value) => messages.push(value), 'b')
  try {
    session.generation = 'db'
    a.send({ type: 'hello' })
    send(JSON.stringify({ from: 'a', seq: 3, type: 'bye', v: 1, generation: 'db' }))
    send('{')
    expect(messages).toEqual([
      expect.objectContaining({ type: 'hello' }),
      undefined,
      expect.objectContaining({ type: 'bye' }),
      undefined,
    ])
    storage.setItem = () => {
      throw Error('disabled')
    }
    expect(() => a.send({ type: 'hello' })).not.toThrow()
  } finally {
    a.close()
    b.close()
    vi.unstubAllGlobals()
  }
})

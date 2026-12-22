import 'fake-indexeddb/auto'
import { expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useDocumentStore } from '@/features/documents/documentStore'
import { trackTabPresence } from '@/features/documents/coordination/tabPresence'
import { memoryStorage } from '../../support/storage'
it('holds one lifetime lock and only the open workspace tabs', async () => {
  vi.stubGlobal('localStorage', memoryStorage())
  setActivePinia(createPinia())
  const docs = useDocumentStore()
  const held = new Set<string>()
  const locks = {
    async request(name: string, options: LockOptions, fn: () => Promise<void>) {
      held.add(name)
      await fn()
      held.delete(name)
    },
    async query() {
      return { held: [...held].map((name) => ({ name })) }
    },
  } as unknown as LockManager
  const live = trackTabPresence(docs, locks)
  live.sync(['book', 'note'])
  await live.start()
  expect(held.size).toBe(3)
  live.sync(['note'])
  await vi.waitFor(() => expect(held.size).toBe(2))
  live.close()
  await vi.waitFor(() => expect(held.size).toBe(0))
  vi.unstubAllGlobals()
})

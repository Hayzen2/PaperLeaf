import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useDocumentStore } from '../../src/features/documents/documentStore'
import { db } from '../../src/storage/db'
import { withFreshRevision } from '../../src/features/documents/revision'
it('retains state for loaded and dirty pages only', async () => {
  setActivePinia(createPinia())
  const docs = useDocumentStore()
  const pages = Array.from({ length: 300 }, (_, j) =>
    withFreshRevision({
      id: String(j),
      title: 'Page ' + j,
      updatedAt: 1,
      content: { type: 'doc' },
    }),
  )
  await db.documents.bulkAdd(pages)
  for (const page of pages.slice(0, 4)) await docs.open(page.id)
  docs.update('2', { content: { text: 'pending' } })
  docs.interact('2', true)
  for (const page of pages.slice(0, 3)) docs.close(page.id)
  expect([...docs.records.keys()]).toEqual(['2', '3'])
  expect([...docs.sessions.keys()]).toEqual(['2', '3'])
  docs.interact('2', false)
  await docs.flushAll()
  docs.close('2')
  expect(docs.sessions.size).toBe(1)
})

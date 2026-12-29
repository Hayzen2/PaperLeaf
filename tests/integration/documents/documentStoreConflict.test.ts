import 'fake-indexeddb/auto'
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { db } from '@/storage/db'
import { useDocumentStore } from '@/features/documents/documentStore'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import { saveBodyChecked } from '@/features/documents/documentRepository'
import { baseOf } from '@/features/documents/revision'
import { journalKey, writeEntry } from '@/features/documents/recovery/recoveryJournal'
import { deferred } from '../../support/sync'
import { memoryStorage } from '../../support/storage'
beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  setActivePinia(createPinia())
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
async function setup() {
  const docs = useDocumentStore()
  const { id } = await useLibraryStore().create('note', null)
  const doc = (await docs.open(id))!
  return { docs, id, doc }
}
it('chains queued edits and withdraws snapshots from a previous adoption epoch', async () => {
  const { docs, id, doc } = await setup()
  const gate = deferred(),
    started = deferred()
  const { id: other } = await setup()
  const save = vi.spyOn(docs.repository, 'save').mockImplementationOnce(async (...args) => {
    started.resolve()
    await gate.promise
    return saveBodyChecked(...args)
  })
  docs.update(other, { content: { text: 'busy' } })
  void docs.flush(other)
  await started.promise
  docs.update(id, { content: { text: 'first' } })
  void docs.flush(id)
  const body = { ...doc, content: { text: 'first' } }
  const rev = await saveBodyChecked(body, baseOf(doc))
  docs.compare(id, { ...body, rev })
  docs.update(id, { content: { text: 'second' } })
  void docs.flush(id)
  docs.update(id, { content: { text: 'last' } })
  gate.resolve()
  await docs.flush(id)
  expect(save).toHaveBeenCalledTimes(3)
  expect(await db.documents.get(id)).toMatchObject({ content: { text: 'last' }, rev: { n: 4 } })
  expect(docs.hasPending()).toBe(false)
})
for (const action of ['keep-mine', 'use-theirs', 'save-as-new'] as const) {
  it('preserves edits made during ' + action, async () => {
    const { docs, id, doc } = await setup()
    docs.update(id, { content: { text: 'local' } })
    if (action === 'save-as-new') {
      await db.documents.delete(id)
      await db.items.delete(id)
    } else await saveBodyChecked({ ...doc, content: { text: 'remote' } }, baseOf(doc))
    await docs.flush(id)
    expect(docs.conflicts.has(id)).toBe(true)
    expect(localStorage.getItem(journalKey(id))).toContain('local')
    const gate = deferred()
    const apply = docs.repository.apply
    docs.repository.apply = async (...args) => {
      await gate.promise
      return apply(...args)
    }
    const task = docs.resolve(id, action)
    docs.update(id, { content: { text: 'later' } })
    gate.resolve()
    await task
    await docs.flushAll()
    if (action === 'use-theirs') {
      expect(docs.conflicts.has(id)).toBe(true)
      expect(localStorage.getItem(journalKey(id))).toContain('later')
      expect((await db.documents.get(id))?.content.text).toBe('remote')
    } else {
      const op = await db.operations.filter((row) => row.documentId === id).first()
      expect((await db.documents.get(op?.outcome.newItemId ?? id))?.content.text).toBe('later')
    }
  })
}
it('journals a stalled save and warns if both storage paths fail', async () => {
  const { docs, id } = await setup()
  vi.useFakeTimers()
  const gate = deferred<never>()
  docs.repository.save = () => gate.promise
  docs.update(id, { content: { text: 'stuck' } })
  const saving = docs.flush(id)
  await vi.advanceTimersByTimeAsync(5000)
  expect(docs.persistence.get(id)).toBe('journaled')
  localStorage.setItem = () => {
    throw Error('storage disabled')
  }
  gate.reject(new DOMException('full', 'QuotaExceededError'))
  await saving
  expect(docs.lastError).toMatch(/storage is full/)
  expect(docs.journalWarning).toBe(true)
  expect(docs.hasPending()).toBe(true)
})

it('rewrites newer edits on the committed recovery base before cleanup', async () => {
  const { docs, id, doc } = await setup()
  const source = writeEntry(
    id,
    'failed',
    { content: { text: 'recover' }, base: baseOf(doc) },
    { draft: 'title', expected: doc.title },
    undefined,
    'other',
  )
  await docs.checkRecovery()
  const committed = deferred(),
    release = deferred(),
    saving = deferred(),
    resume = deferred()
  const apply = docs.repository.apply
  docs.repository.apply = async (...args) => {
    const result = await apply(...args)
    committed.resolve()
    await release.promise
    return result
  }
  docs.repository.save = async (...args) => {
    saving.resolve()
    await resume.promise
    return saveBodyChecked(...args)
  }
  const work = docs.recover(source.entryId)
  await committed.promise
  docs.update(id, { content: { text: 'later' } })
  release.resolve()
  await saving.promise
  const stored = await db.documents.get(id)
  const current = JSON.parse(localStorage.getItem(journalKey(id))!)
  expect(current.body.content.text).toBe('later')
  expect(current.body.snap).not.toBe(source.body?.snap)
  expect(current.body.base.token).toBe(stored?.rev?.token)
  expect(docs.recoverable[0]?.state).toEqual({ body: undefined, title: 'clean' })
  resume.resolve()
  await work
  expect((await db.documents.get(id))?.content.text).toBe('later')
})
it('keeps a deferred deletion until the last edit has been captured', async () => {
  const { docs, id } = await setup()
  docs.interact(id, true)
  docs.compare(id)
  expect(docs.deferred.get(id)).toBe('deleted')
  docs.update(id, { content: { text: 'composition' } })
  await db.documents.delete(id)
  docs.interact(id, false)
  docs.compare(id)
  expect(docs.statusOf(id)).toBe('deleted')
  expect(localStorage.getItem(journalKey(id))).toContain('composition')
  await docs.flushAll()
  expect(await db.documents.get(id)).toBeUndefined()
})

describe('handwriting and text composition in one document', () => {
  /** Both sources are active, the note is edited here and then saved by another tab. */
  async function overlapping() {
    const { docs, id, doc } = await setup()
    docs.interact(id, true, 'pointer')
    docs.interact(id, true, 'composition')
    docs.update(id, { content: { text: 'mine' } })
    const theirs = { ...doc, content: { text: 'theirs' } }
    const rev = await saveBodyChecked(theirs, baseOf(doc))
    docs.compare(id, { ...theirs, rev })
    expect(docs.deferred.get(id)).toBe('changed')
    return { docs, id, theirs: { ...theirs, rev } }
  }
  for (const [first, second] of [
    ['pointer', 'composition'],
    ['composition', 'pointer'],
  ] as const)
    it(`waits for the ${second} when the ${first} ends first`, async () => {
      const { docs, id, theirs } = await overlapping()
      docs.interact(id, false, first)
      expect(docs.busy.has(id)).toBe(true)
      expect(docs.deferred.has(id)).toBe(true)
      expect(docs.conflicts.has(id)).toBe(false)
      docs.interact(id, false, second)
      expect(docs.busy.has(id)).toBe(false)
      docs.compare(id, theirs)
      expect(docs.conflicts.has(id)).toBe(true)
      expect(localStorage.getItem(journalKey(id))).toContain('mine')
      expect((await db.documents.get(id))?.content.text).toBe('theirs')
    })

  it('ending or starting one source twice does not release the other', async () => {
    const { docs, id } = await setup()
    docs.interact(id, true, 'pointer')
    docs.interact(id, true, 'pointer')
    docs.interact(id, true, 'composition')
    docs.interact(id, false, 'pointer')
    docs.interact(id, false, 'pointer')
    expect(docs.busy.has(id)).toBe(true)
    docs.interact(id, false, 'composition')
    expect(docs.busy.has(id)).toBe(false)
  })

  it('pushes the finished change of one source while the other goes on', async () => {
    const { docs, id } = await setup()
    docs.registerFlusher(id, () => docs.update(id, { content: { text: 'pushed' } }))
    docs.interact(id, true)
    docs.interact(id, true, 'composition')
    docs.interact(id, false)
    expect(docs.get(id)?.content.text).toBe('pushed')
  })
})

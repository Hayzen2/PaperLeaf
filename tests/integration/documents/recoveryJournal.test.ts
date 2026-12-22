import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { it, expect, beforeEach, afterEach, vi } from 'vitest'
import { db, type PaperleafDb, session } from '@/storage/db'
import { applyOperation, pruneOperations } from '@/features/documents/recovery/recoveryOperations'
import {
  journalKey,
  removePart,
  writeEntry,
  completeEntry,
  scanJournal,
  referencedSnapshots,
} from '@/features/documents/recovery/recoveryJournal'
import { classifyRecovery } from '@/features/documents/recovery/recoveryStatus'
import { baseOf } from '@/features/documents/revision'
import { createItem } from '@/features/library/persistence/libraryRepository'
import { memoryStorage } from '../../support/storage'
import { barrier } from '../../support/sync'
beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
})
afterEach(() => {
  vi.unstubAllGlobals()
})
async function setup() {
  const { id } = await createItem({ kind: 'note', parentId: null, title: 'old', order: 1 })
  const doc = (await db.documents.get(id))!
  const body = { content: { text: 'mine' }, base: baseOf(doc) }
  const title = { draft: 'new', expected: 'old' }
  const entry = writeEntry(id, 'hidden', body, title)
  return { id, doc, entry, body, title }
}
it('keeps independent snapshots and classifies by content and base, never time', async () => {
  const { id, doc, entry, body, title } = await setup()
  expect(classifyRecovery(entry, session.generation, doc, 'old')).toEqual({
    body: 'clean',
    title: 'clean',
  })
  expect(classifyRecovery(entry, session.generation, doc, 'other').title).toBe('conflict')
  expect(classifyRecovery(entry, session.generation, doc, 'new').title).toBeUndefined()
  expect(classifyRecovery(entry, session.generation)).toEqual({ body: 'deleted', title: 'deleted' })
  expect(classifyRecovery(entry, 'later')).toEqual({ body: 'replaced', title: 'replaced' })
  const again = writeEntry(id, 'hidden', body, title)
  expect(again.body?.snap).toBe(entry.body?.snap)
  const newer = writeEntry(id, 'failed', { ...body, content: { text: 'later' } })
  removePart(id, 'body', entry.body!.snap)
  expect(scanJournal().entries[0]?.body?.snap).toBe(newer.body?.snap)
  removePart(id, 'title', entry.title!.snap)
  expect(scanJournal().entries[0]?.title).toBeUndefined()
})
it('marks only the completed snapshot without a claim and retains distinct takeovers', async () => {
  const { id, entry, body } = await setup()
  const a = writeEntry(id, 'recovering', undefined, undefined, entry, 'a')
  const b = writeEntry(id, 'recovering', undefined, undefined, entry, 'b')
  expect(a.entryId).not.toBe(b.entryId)
  expect(a.body?.snap).toBe(b.body?.snap)
  await completeEntry(a, ['body'], false)
  expect(localStorage.getItem(journalKey(id, 'a'))).toBeTruthy()
  expect([...scanJournal().markers]).toEqual([a.body!.snap])
  const edits = ['a', 'b'].map((owner) =>
    writeEntry(id, 'failed', { ...body, content: { text: owner } }, undefined, undefined, owner),
  )
  expect(edits[0]?.body?.snap).not.toBe(edits[1]?.body?.snap)
  const results = await Promise.allSettled(
    edits.map((row) => applyOperation(row, 'recover', 'body')),
  )
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
})
for (const kind of ['recover', 'keep-mine', 'use-theirs', 'save-as-new'] as const) {
  it('deduplicates concurrent ' + kind + ' and retries after a cleanup failure', async () => {
    const { id, entry, doc } = await setup()
    const second = new Dexie('paperleaf') as PaperleafDb
    second
      .version(4)
      .stores(
        Object.fromEntries(
          db.tables.map((table) => [
            table.name,
            [table.schema.primKey, ...table.schema.indexes].map((key) => key.src).join(','),
          ]),
        ),
      )
    await second.open()
    const gate = barrier(2)
    const [one, two] = await Promise.all(
      [db, second].map(async (connection) => {
        await gate()
        return applyOperation(entry, kind, 'body', baseOf(doc), connection)
      }),
    )
    second.close()
    expect(one).toEqual(two)
    const failure = vi.spyOn(localStorage, 'removeItem').mockImplementationOnce(() => {
      throw Error('crash')
    })
    removePart(id, 'title')
    expect(() => removePart(id, 'body')).toThrow()
    failure.mockRestore()
    expect(await applyOperation(entry, kind, 'body', baseOf(doc))).toEqual(one)
    expect(await db.versions.where('documentId').equals(id).count()).toBe(
      ['keep-mine', 'use-theirs'].includes(kind) ? 1 : 0,
    )
    expect(await db.operations.filter((row) => row.documentId === id).count()).toBe(
      kind === 'save-as-new' ? 2 : 1,
    )
    if (kind === 'save-as-new')
      expect(await db.items.get(one!.outcome.newItemId!)).toMatchObject({ title: 'new' })
  })
}
it('keeps the title after body recovery and prunes only closed unreferenced operations', async () => {
  const { entry, id } = await setup()
  const op = await applyOperation(entry, 'recover', 'body')
  expect(await db.operations.get(entry.title!.snap)).toBeUndefined()
  await pruneOperations(db, referencedSnapshots(), new Set([op.by]))
  expect(await db.operations.get(op.id)).toBeDefined()
  removePart(id, 'body')
  expect(scanJournal().entries[0]?.title).toEqual(entry.title)
  const title = await applyOperation(entry, 'recover', 'title')
  expect(await applyOperation(entry, 'recover', 'title')).toEqual(title)
  removePart(id, 'title')
  expect(localStorage.getItem(journalKey(id))).toBeNull()
  await pruneOperations(db, referencedSnapshots(), new Set())
  expect(await db.operations.get(op.id)).toBeDefined()
  await pruneOperations(db, referencedSnapshots(), new Set([op.by]))
  expect(await db.operations.get(op.id)).toBeUndefined()
})

it('two independent stores can edit the same recovery without sharing an operation id', async () => {
  const { id, entry, doc } = await setup()
  const start = barrier(2)
  const snapshots: string[] = []
  async function tab(value: string) {
    vi.resetModules()
    const { createPinia, setActivePinia } = await import('pinia')
    const { db: connection } = await import('@/storage/db')
    const { useDocumentStore } = await import('@/features/documents/documentStore')
    const { writeEntry } = await import('@/features/documents/recovery/recoveryJournal')
    setActivePinia(createPinia())
    const docs = useDocumentStore()
    await docs.open(id)
    const copy = writeEntry(id, 'recovering', undefined, undefined, entry)
    expect(copy.body?.snap).toBe(entry.body!.snap)
    docs.update(id, { content: { text: value } })
    docs.conflicts.set(id, { theirs: baseOf(doc) })
    const { applyOperation } = await import('@/features/documents/recovery/recoveryOperations')
    docs.repository.apply = async (...args) => {
      snapshots.push(args[0].body!.snap)
      await start()
      return applyOperation(...args)
    }
    return { docs, connection }
  }
  const a = await tab('left'),
    b = await tab('right')
  try {
    expect(a.connection).not.toBe(b.connection)
    await Promise.all([a.docs.resolve(id, 'keep-mine'), b.docs.resolve(id, 'keep-mine')])
    expect(new Set(snapshots).size).toBe(2)
    expect(snapshots).not.toContain(entry.body!.snap)
    expect((await db.operations.bulkGet(snapshots)).filter(Boolean)).toHaveLength(1)
    expect([a, b].filter((tab) => tab.docs.conflicts.has(id))).toHaveLength(1)
  } finally {
    a.connection.close()
    b.connection.close()
  }
})

import 'fake-indexeddb/auto'
import { createPinia, setActivePinia } from 'pinia'
import { it, expect, vi } from 'vitest'
import { db } from '../../src/storage/db'
import * as repo from '../../src/features/library/libraryRepository'
import { useLibraryStore } from '../../src/features/library/libraryStore'
import { deferred } from './support/sync'
it('serializes typing and preserves the draft and expected title on a remote rename', async () => {
  setActivePinia(createPinia())
  const library = useLibraryStore()
  const { id } = await library.create('note', null)
  const original = await db.documents.get(id)
  const gate = deferred()
  const rename = repo.renameChecked
  vi.spyOn(repo, 'renameChecked').mockImplementationOnce(async (...args) => {
    await gate.promise
    await rename(...args)
  })
  const first = library.rename(id, 'one')
  library.editTitle(id, 'two')
  gate.resolve()
  await first
  expect(await db.documents.get(id)).toEqual({ ...original, title: 'two' })
  library.editTitle(id, 'mine')
  await rename(id, 'two', 'theirs')
  await library.commitTitle(id)
  expect(library.drafts.get(id)).toMatchObject({
    expected: 'two',
    draft: 'mine',
    conflict: 'theirs',
  })
  await library.keepTitle(id)
  expect((await db.items.get(id))?.title).toBe('mine')
  await rename(id, 'two', 'mine')
})

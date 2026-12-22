import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick, watch } from 'vue'
import { db, type PaperleafDb } from '@/storage/db'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import * as repository from '@/features/library/persistence/libraryRepository'
import { item } from '../../support/items'
import { secondConnection, seedItems } from '../../support/connections'
import { deferred } from '../../support/sync'
import { memoryStorage } from '../../support/storage'

vi.mock('@/features/library/persistence/libraryRepository', async (original) => {
  const actual = await original<typeof repository>()
  return { ...actual, patchItems: vi.fn(actual.patchItems) }
})

let other: PaperleafDb
beforeAll(async () => {
  other = await secondConnection()
})
afterAll(() => other.close())
beforeEach(async () => {
  vi.stubGlobal('localStorage', memoryStorage())
  setActivePinia(createPinia())
  await seedItems([item('a', null), item('b', null)])
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function loaded() {
  const library = useLibraryStore()
  await library.refresh()
  return library
}

describe('library update queue', () => {
  it('does not let a delayed local refresh overwrite a newer remote reload', async () => {
    const library = await loaded()
    await other.items.update('a', { title: 'first' })
    const gate = deferred()
    const original = db.items.bulkGet.bind(db.items)
    const held = async (keys: string[]) => {
      const rows = await original(keys)
      await gate.promise
      return rows
    }
    vi.spyOn(db.items, 'bulkGet').mockImplementationOnce(held as never)
    // This tab's refresh read "first" and is held before applying it.
    const local = library.refresh(['a'])
    // Another tab then writes a newer title and its reload is queued.
    await other.items.update('a', { title: 'newer' })
    const remote = library.refresh(['a'])
    gate.resolve()
    await Promise.all([local, remote])
    expect(library.get('a')?.title).toBe('newer')
  })

  it('applies the newest state whichever order the gates open in', async () => {
    for (const order of ['first', 'second'] as const) {
      const library = await loaded()
      const gates = [deferred(), deferred()]
      const original = db.items.bulkGet.bind(db.items)
      let call = 0
      const held = async (keys: string[]) => {
        const gate = gates[call++]!
        const rows = await original(keys)
        await gate.promise
        return rows
      }
      vi.spyOn(db.items, 'bulkGet').mockImplementation(held as never)
      const one = library.refresh(['b'])
      await other.items.update('b', { title: 'b-' + order })
      const two = library.refresh(['b'])
      if (order === 'first') gates[0]!.resolve()
      gates[1]!.resolve()
      gates[0]!.resolve()
      await Promise.all([one, two])
      expect(library.get('b')?.title).toBe('b-' + order)
      vi.restoreAllMocks()
    }
  })

  it('keeps an in-flight patch over a reload and drops it when the write fails', async () => {
    const library = await loaded()
    const gate = deferred()
    vi.mocked(repository.patchItems).mockImplementationOnce(async () => {
      await gate.promise
      throw new Error('failed')
    })
    const pending = library.configure('a', { writing: 'mixed' })
    await other.items.update('a', { title: 'renamed elsewhere' })
    await library.refresh(['a'])
    expect(library.get('a')).toMatchObject({ writing: 'mixed', title: 'renamed elsewhere' })
    gate.resolve()
    await expect(pending).rejects.toThrow('failed')
    expect(library.get('a')?.writing).toBeUndefined()
    expect(library.get('a')?.title).toBe('renamed elsewhere')
  })

  it('keeps the pending state of overlapping patches of one item', async () => {
    const library = await loaded()
    const gates = [deferred(), deferred()]
    for (const gate of gates)
      vi.mocked(repository.patchItems).mockImplementationOnce(async (patches) => {
        await gate.promise
        // Simulates a write that commits after the gate opens.
        await db.items.update(patches[0]!.id, patches[0]!.changes)
      })
    const first = library.configure('a', { writing: 'mixed' })
    const second = library.configure('a', { structure: 'manuscript' })
    gates[0]!.resolve()
    await first
    // The first patch settled; the second is still pending and must survive a reload.
    await library.refresh(['a'])
    expect(library.get('a')).toMatchObject({ writing: 'mixed', structure: 'manuscript' })
    gates[1]!.resolve()
    await second
    await library.refresh(['a'])
    expect(library.get('a')).toMatchObject({ writing: 'mixed', structure: 'manuscript' })
  })

  it('rejects only a failing refresh and keeps running later ones', async () => {
    const library = await loaded()
    vi.spyOn(db.items, 'bulkGet').mockRejectedValueOnce(new Error('read failed'))
    const failing = expect(library.refresh(['a'])).rejects.toThrow('read failed')
    await other.items.update('a', { title: 'later' })
    const next = library.refresh(['a'])
    await failing
    await next
    expect(library.get('a')?.title).toBe('later')
  })

  it('replaces the items once on a full reload', async () => {
    const library = await loaded()
    let updates = 0
    const stop = watch(
      () => library.items,
      () => updates++,
    )
    await other.items.bulkPut([item('a', null, 'note', { title: 'x' }), item('c', null)])
    await other.items.delete('b')
    await library.refresh()
    await nextTick()
    stop()
    expect(updates).toBe(1)
    expect(library.items.map((row) => row.id).sort()).toEqual(['a', 'c'])
  })
})

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/storage/db'
import {
  createItem,
  duplicateItems,
  patchItems,
  renameChecked,
} from '@/features/library/persistence/libraryRepository'
import { deleteItemsForever, loadLibrary } from '@/features/library/persistence/libraryRepository'
import { trashChecked, undoChecked, UndoConflict } from '@/features/library/bulk/bulkRepository'
import { createBackup, parseBackup } from '@/features/export/backup/backupFile'
import { importFiles } from '@/features/export/importNotes'
import { restoreBackup } from '@/features/export/backup/restoreBackup'
import { applyOperation } from '@/features/documents/recovery/recoveryOperations'
import { writeEntry } from '@/features/documents/recovery/recoveryJournal'
import { baseOf as describeRevision } from '@/features/documents/revision'
import type { LibraryItem } from '@/features/library/types'
import { item } from '../../support/items'
import { seedItems } from '../../support/connections'
import { memoryStorage } from '../../support/storage'

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const row = async (id: string) => (await db.items.get(id))!
const stampedItem = (id: string, parentId: string | null = null) =>
  item(id, parentId, 'note', { stamps: { favorite: 'f', tags: 't', place: 'p', trash: 'x' } })

/** A backup file in memory, as Settings reads one. */
async function backupFile() {
  const blob = await createBackup(() => undefined)
  return parseBackup(await blob.text())
}

describe('stamps on existing item writers', () => {
  it('stamps only the stamped fields a patch changes and keeps the others', async () => {
    await seedItems([stampedItem('a'), stampedItem('b'), stampedItem('c')])
    // Restore from Trash with the root fallback changes trash and place.
    await patchItems([{ id: 'a', changes: { trashedAt: null, parentId: null } }])
    const restored = (await row('a')).stamps!
    expect(restored.trash).not.toBe('x')
    expect(restored.place).toBe(restored.trash)
    expect(restored).toMatchObject({ favorite: 'f', tags: 't' })
    await patchItems([{ id: 'b', changes: { lastOpenedAt: 5, excerpt: 'e', words: 1 } }])
    await patchItems([{ id: 'b', changes: { writing: 'mixed', updatedAt: 3 } }])
    expect((await row('b')).stamps).toEqual(stampedItem('b').stamps)
    await renameChecked('c', 'c', 'Renamed')
    expect((await row('c')).stamps).toEqual(stampedItem('c').stamps)
  })

  it('creates rows without stamps', async () => {
    await seedItems([stampedItem('src'), stampedItem('child', 'src')])
    await db.documents.put({ id: 'src', title: 'src', content: {}, updatedAt: 1 })
    const created = await createItem({ kind: 'note', parentId: null, title: 'n', order: 1 })
    expect((await row(created.id)).stamps).toBeUndefined()
    const sources = [await row('src'), await row('child')]
    const copies = await duplicateItems(sources, { title: 'copy' })
    for (const copy of copies) expect('stamps' in (await row(copy.id))).toBe(false)
    const file = new File(['# Hello'], 'hello.md', { type: 'text/markdown' })
    const [imported] = await importFiles([file], null, () => undefined)
    expect((await row(imported!)).stamps).toBeUndefined()
    // Recovery's "Save as a new note".
    const doc = (await db.documents.get(created.id))!
    const entry = writeEntry(created.id, 'hidden', {
      content: { text: 'mine' },
      base: describeRevision(doc),
    })
    const op = await applyOperation(entry, 'save-as-new', 'body')
    expect((await row(op.outcome.newItemId!)).stamps).toBeUndefined()
  })

  it('seeds sample content without stamps', async () => {
    await db.open()
    await db.items.clear()
    await db.documents.clear()
    const items = await loadLibrary()
    expect(items.length).toBeGreaterThan(0)
    expect(items.every((entry) => entry.stamps === undefined)).toBe(true)
  })
})

describe('stamps and backups', () => {
  it('writes backups without stamps and strips stamps from backup files', async () => {
    await seedItems([stampedItem('a')])
    const blob = await createBackup(() => undefined)
    const text = await blob.text()
    expect(text).not.toContain('stamps')
    const withStamps = JSON.parse(text)
    withStamps.items[0].stamps = { trash: 'old' }
    const parsed = parseBackup(JSON.stringify(withStamps))
    expect('stamps' in parsed.items[0]!).toBe(false)
  })

  it('treats an item deleted forever and merged back as an Undo conflict', async () => {
    await seedItems([item('a', null), item('b', null)])
    await db.documents.clear()
    await db.versions.clear()
    await db.documents.bulkPut([
      { id: 'a', title: 'a', content: {}, updatedAt: 1 },
      { id: 'b', title: 'b', content: {}, updatedAt: 1 },
    ])
    const backup = await backupFile()
    const result = await trashChecked('op', ['a', 'b'])
    const record = { opId: 'op', field: 'trash' as const, label: '', entries: result.entries }
    await deleteItemsForever(['a'])
    // The backup row for "a" carries a trashedAt of null; restore it as trashed
    // to match the value the operation wrote, so only the stamp can tell them apart.
    backup.items = backup.items.map((entry: LibraryItem) =>
      entry.id === 'a' ? { ...entry, trashedAt: result.entries[0]!.after as number } : entry,
    )
    await restoreBackup(backup, 'merge', () => undefined)
    expect((await row('a')).stamps).toBeUndefined()
    const error = await undoChecked(record, 'undo', 'all').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(UndoConflict)
    expect((error as UndoConflict).conflicts).toEqual(['a'])
  })

  it('keeps the stamps of existing items through a merge and restores replaced rows without any', async () => {
    await seedItems([stampedItem('a'), item('b', null)])
    await db.documents.bulkPut([{ id: 'a', title: 'a', content: { v: 1 }, updatedAt: 1 }])
    const backup = await backupFile()
    backup.items.push(item('added', null, 'note', { stamps: { tags: 'stale' } }))
    // A changed body makes "keep both" add a copy "from backup".
    backup.documents = [{ id: 'a', title: 'a', content: { v: 2 }, updatedAt: 2 }]
    const merged = await restoreBackup(backup, 'merge', () => undefined, undefined, 'keep-both')
    expect((await row('a')).stamps).toEqual(stampedItem('a').stamps)
    expect((await row('added')).stamps).toBeUndefined()
    const copy = merged.items.find((id) => id !== 'added')!
    expect((await row(copy)).stamps).toBeUndefined()

    const replace = await backupFile()
    replace.items.push(item('z', null, 'note', { stamps: { place: 'stale' } }))
    await restoreBackup(replace, 'replace', () => undefined)
    for (const stored of await db.items.toArray()) expect(stored.stamps).toBeUndefined()
  })
})

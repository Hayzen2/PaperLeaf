import 'fake-indexeddb/auto'
import { it, expect } from 'vitest'
import { db, session } from '@/storage/db'
import { restoreBackup } from '@/features/export/backup/restoreBackup'
import type { BackupFile } from '@/features/export/backup/backupFile'
import { createItem, duplicateItems } from '@/features/library/persistence/libraryRepository'
import { isVerified, LibraryReplaced } from '@/features/documents/revision'
it('deduplicates copies and versions, archives replacements and invalidates stale writers', async () => {
  const item = await createItem({ kind: 'note', title: 'title', parentId: null, order: 1 })
  const doc = (await db.documents.get(item.id))!
  const [copy] = await duplicateItems([item], {})
  expect(isVerified(doc)).toBe(true)
  expect((await db.documents.get(copy!.id))?.rev?.token).not.toBe(doc.rev?.token)
  const backup: BackupFile = {
    format: 'paperleaf-backup',
    version: 1,
    createdAt: 1,
    items: [item],
    documents: [{ ...doc, content: { text: 'other' }, rev: undefined }],
    versions: [
      {
        documentId: item.id,
        title: 'title',
        content: {},
        reason: 'manual',
        words: 0,
        createdAt: 1,
      },
    ],
  }
  await db.operations.add({
    id: 'snapshot',
    documentId: item.id,
    part: 'body',
    by: 'tab',
    at: 1,
    outcome: {},
    kind: 'recover',
  })
  const before = session.generation
  for (let j = 0; j < 2; j++) await restoreBackup(backup, 'merge', () => {})
  expect(await db.items.count()).toBe(3)
  expect(await db.documents.get(item.id)).toEqual(doc)
  expect(await db.versions.count()).toBe(1)
  await restoreBackup(backup, 'merge', () => {}, undefined, 'replace')
  expect((await db.documents.get(item.id))?.rev?.n).toBe(2)
  expect((await db.versions.toArray()).filter((v) => v.reason === 'restore')).toHaveLength(1)
  expect((await db.meta.get('database'))?.generation).toBe(before)
  await db.documents.delete(item.id)
  await restoreBackup(backup, 'merge', () => {})
  expect((await db.documents.get(item.id))?.rev?.token).not.toBe(doc.rev?.token)
  expect(await db.operations.count()).toBe(1)
  backup.documents = [doc]
  await restoreBackup(backup, 'replace', () => {})
  expect((await db.documents.get(item.id))?.rev?.token).not.toBe(doc.rev?.token)
  expect((await db.meta.get('database'))?.generation).not.toBe(before)
  expect(await db.operations.count()).toBe(0)
  await expect(createItem(item)).rejects.toBeInstanceOf(LibraryReplaced)
})

import 'fake-indexeddb/auto'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { isReactive, reactive, toRaw } from 'vue'
import { saveBodyChecked } from '@/features/documents/documentRepository'
import { useDocumentStore } from '@/features/documents/documentStore'
import { journalKey } from '@/features/documents/recovery/recoveryJournal'
import { baseOf } from '@/features/documents/revision'
import type { BackupFile } from '@/features/export/backup/backupFile'
import { restoreBackup } from '@/features/export/backup/restoreBackup'
import {
  decodeStroke,
  encodeStroke,
  replaceStrokes,
  translateStroke,
} from '@/features/ink/drawing/geometry'
import { plainStrokes } from '@/features/ink/plainStrokes'
import type { EncodedStroke } from '@/features/ink/types'
import { useLibraryStore } from '@/features/library/state/libraryStore'
import { readInkPage, writeInkPage } from '@/features/notebooks/pageStack/inkPageContent'
import { db } from '@/storage/db'
import { memoryStorage } from '../../support/storage'

const strokes: EncodedStroke[] = [
  { i: 'a', c: 'ink', w: 2.4, pr: 1, p: [1.1, 2.2, 1, 0, 30.5, 2.2, 100, 16], t0: 1000 },
  { i: 'b', c: '#f2d65c', w: 14, t: 'highlighter', p: [5, 5, 50, 0, 60, 5, 50, 9], t0: 2000 },
  { i: 'c', c: 'ink', w: 2, t: 'shape', s: 'line', p: [0, 0, 50, 0, 9, 9, 50, 0], t0: 3000 },
]
const added = decodeStroke({ ...strokes[0]!, i: 'd', p: [7, 7, 40, 0, 8, 9, 45, 8] })

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  setActivePinia(createPinia())
})
afterEach(() => vi.unstubAllGlobals())

async function openPage() {
  const docs = useDocumentStore()
  const { id } = await useLibraryStore().create('note', null)
  await docs.open(id)
  const write = (list: EncodedStroke[]) =>
    docs.update(id, { content: writeInkPage(docs.get(id)?.content, { strokes: list }) })
  const stored = async () => readInkPage((await db.documents.get(id))?.content).strokes
  write(structuredClone(strokes))
  await docs.flush(id)
  return { docs, id, write, stored }
}

it('stores the same data as encoding every stroke again', async () => {
  const { docs, id, write, stored } = await openPage()
  let list: readonly EncodedStroke[] = readInkPage(docs.get(id)?.content).strokes
  const again = () => list.map((stroke) => encodeStroke(decodeStroke(stroke)))
  list = replaceStrokes(list, new Map(), [added])
  list = replaceStrokes(list, new Map([['b', translateStroke(decodeStroke(strokes[1]!), 1, 1)]]))
  list = replaceStrokes(list, new Map([['c', null]]))
  write([...list])
  await docs.flush(id)
  expect(await stored()).toEqual(again())
  expect((await stored()).map((stroke) => stroke.i)).toEqual(['a', 'b', 'd'])
})

it('keeps strokes after closing and opening the page again', async () => {
  const { docs, id, stored } = await openPage()
  docs.close(id)
  expect(docs.get(id)).toBeFalsy()
  await docs.open(id)
  expect(readInkPage(docs.get(id)?.content).strokes).toEqual(strokes)
  expect(await stored()).toEqual(strokes)
})

it('keeps strokes in a backup', async () => {
  const { id, stored } = await openPage()
  const backup: BackupFile = JSON.parse(
    JSON.stringify({
      format: 'paperleaf-backup',
      version: 1,
      createdAt: 1,
      items: await db.items.toArray(),
      documents: await db.documents.toArray(),
      versions: [],
    }),
  )
  await db.documents.delete(id)
  await db.items.delete(id)
  await restoreBackup(backup, 'merge', () => {})
  expect(await stored()).toEqual(strokes)
})

it('stores strokes read through a reactive node view', async () => {
  const { docs, id, write, stored } = await openPage()
  const viaView = reactive({ strokes: structuredClone(strokes) }).strokes as EncodedStroke[]
  // A list can also hold strokes that were wrapped before it was made.
  const mixed = [viaView[0]!, toRaw(viaView)[1]!, viaView[2]!]
  for (const list of [viaView, mixed]) {
    const next = replaceStrokes(plainStrokes(list), new Map(), [added])
    expect(isReactive(next)).toBe(false)
    for (const stroke of next) {
      expect(isReactive(stroke)).toBe(false)
      expect(isReactive(stroke.p)).toBe(false)
    }
    expect(() => structuredClone(next)).not.toThrow()
    write(next)
    await docs.flush(id)
    expect(docs.statusOf(id)).toBe('saved')
    expect(await stored()).toEqual([...strokes, encodeStroke(added)])
  }
})

it('returns the same list when nothing is wrapped', () => {
  expect(plainStrokes(strokes)).toBe(strokes)
})

it('keeps a stroke for recovery after a change from another tab', async () => {
  const { docs, id, write, stored } = await openPage()
  const doc = (await db.documents.get(id))!
  const theirs = writeInkPage(doc.content, { strokes: [strokes[2]!] })
  await saveBodyChecked({ ...doc, content: theirs }, baseOf(doc))
  write(replaceStrokes(strokes, new Map(), [added]))
  await docs.flush(id)
  expect(docs.conflicts.has(id)).toBe(true)
  expect(await stored()).toEqual([strokes[2]])
  expect(localStorage.getItem(journalKey(id))).toContain('"i":"d"')
})

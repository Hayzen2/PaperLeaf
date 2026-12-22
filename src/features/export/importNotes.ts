import type { JSONContent } from '@tiptap/core'
import { guardedWrite } from '@/storage/guardedWrite'
import { withFreshRevision } from '@/features/documents/revision'
import { db } from '@/storage/db'
import { createId } from '@/lib/id'
import { fromMarkdown } from './formats/markdown'
import { type Progress, yieldToUi } from './progress'

export async function importFiles(
  files: File[],
  parentId: string | null,
  progress: Progress,
  signal?: AbortSignal,
): Promise<string[]> {
  const created: string[] = []
  let order = Date.now()
  for (const [i, file] of files.entries()) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const text = await file.text()
    const name = file.name.replace(/\.(md|markdown|txt|html?)$/i, '')
    let content: JSONContent
    if (/\.html?$/i.test(file.name)) {
      const parsed = new DOMParser().parseFromString(text, 'text/html')
      content = fromMarkdown(parsed.body.innerText)
    } else content = fromMarkdown(text)
    const id = createId('note')
    const now = Date.now()
    await guardedWrite([db.items, db.documents], async () => {
      await db.items.put({
        id,
        kind: 'note',
        parentId,
        title: name || 'Imported note',
        order: order++,
        favorite: false,
        tags: ['imported'],
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: null,
        trashedAt: null,
      })
      await db.documents.add(
        withFreshRevision({ id, title: name || 'Imported note', content, updatedAt: now }),
      )
    })
    created.push(id)
    progress(i + 1, files.length, file.name)
    await yieldToUi()
  }
  return created
}

import { db, session } from '../../storage/db'
import { guardedWrite } from '../../storage/guardedWrite'
import { writeTitle } from '../library/libraryRepository'
import { tabId } from './coordination/tabIdentity'
import type { Entry, Part } from './coordination/journal'
import { matchesBase, nextRevision, RevisionConflict, type Base } from './revision'
import { plainText, countWords, excerptOf } from './text'
import type { DocumentRevision } from './types'
import { pruneVersions } from './documentRepository'
import type { PaperleafDb } from '../../storage/db'
export interface OperationRecord {
  id: string
  part: 'body' | 'title'
  kind: 'recover' | 'keep-mine' | 'use-theirs' | 'save-as-new'
  documentId: string
  by: string
  at: number
  outcome: { rev?: DocumentRevision; newItemId?: string; title?: string }
}
export async function pruneOperations(
  database: PaperleafDb,
  referenced: Set<string>,
  closed: Set<string>,
) {
  return database.operations.filter((row) => closed.has(row.by) && !referenced.has(row.id)).delete()
}
export async function applyOperation(
  entry: Entry,
  kind: OperationRecord['kind'],
  part: Part,
  theirs?: Base | string,
  database = db,
  expected = session,
) {
  const id = entry.documentId
  const body = entry.body
  const title = entry.title
  const parts: Part[] = kind === 'save-as-new' && title ? ['body', 'title'] : [part]
  return guardedWrite(
    [database.operations, database.items, database.documents, database.versions],
    async () => {
      const done = await database.operations.bulkGet(parts.map((p) => entry[p]!.snap))
      const previous = done[0]
      if (previous && done.every(Boolean)) return previous
      const at = Date.now()
      const outcome: OperationRecord['outcome'] = previous?.outcome ?? {}
      if (part === 'title' && title) {
        if (kind !== 'use-theirs') {
          outcome.title = title.draft.trim() || 'Untitled'
          await writeTitle(
            id,
            typeof theirs === 'string' ? theirs : title.expected,
            outcome.title,
            database,
          )
        }
      } else if (body && kind === 'save-as-new') {
        const newId = outcome.newItemId ?? 'note_' + body.snap
        const name =
          title && !done[1]
            ? title.draft.trim() || 'Untitled'
            : typeof theirs === 'string'
              ? theirs
              : 'Recovered note'
        const existing = await database.documents.get(newId)
        if (!existing && !previous) {
          const rev = nextRevision(at)
          await database.items.add({
            id: newId,
            title: name,
            kind: 'note',
            parentId: null,
            order: at,
            createdAt: at,
            updatedAt: at,
            trashedAt: null,
            lastOpenedAt: at,
            tags: [],
            favorite: false,
            words: countWords(plainText(body.content)),
            excerpt: excerptOf(body.content),
          })
          await database.documents.add({
            id: newId,
            title: name,
            content: body.content,
            page: body.page,
            updatedAt: at,
            rev,
          })
          outcome.rev = rev
        } else if (existing && previous && title && !done[1]) {
          await writeTitle(newId, previous.outcome.title ?? existing.title, name, database)
        }
        outcome.newItemId = newId
        outcome.title = name
      } else if (body) {
        const stored = await database.documents.get(id)
        if (!stored) throw new RevisionConflict('deleted')
        if (!matchesBase(stored, typeof theirs === 'object' ? theirs : body.base))
          throw new RevisionConflict('changed', stored)
        if (kind !== 'recover') {
          const loser = kind === 'keep-mine' ? stored : body
          await database.versions.add({
            documentId: id,
            title: (await database.items.get(id))?.title ?? stored.title,
            content: loser.content,
            page: loser.page,
            createdAt: at,
            words: countWords(plainText(loser.content)),
            reason: 'conflict',
          })
          await pruneVersions(id, database)
        }
        if (kind !== 'use-theirs') {
          outcome.rev = nextRevision(at, stored.rev)
          await database.documents.put({
            ...stored,
            content: body.content,
            page: body.page,
            updatedAt: at,
            rev: outcome.rev,
          })
          await database.items.update(id, {
            words: countWords(plainText(body.content)),
            excerpt: excerptOf(body.content),
            updatedAt: at,
          })
        } else outcome.rev = stored.rev
      }
      const records = parts.map(
        (p, j) =>
          done[j] ?? { id: entry[p]!.snap, part: p, kind, documentId: id, at, by: tabId, outcome },
      )
      for (const [j, row] of records.entries()) if (!done[j]) await database.operations.add(row)
      return records[0]!
    },
    expected,
    database,
  )
}

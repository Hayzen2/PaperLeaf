import { db, type PaperleafDb, session } from '@/storage/db'
import { guardedWrite } from '@/storage/guardedWrite'
import { writeTitle } from '@/features/library/persistence/libraryRepository'
import { tabId } from '../coordination/tabIdentity'
import { pruneVersions } from '../documentRepository'
import { countWords, excerptOf, plainText } from '../documentText'
import { type Base, matchesBase, nextRevision, RevisionConflict } from '../revision'
import type { DocumentRevision } from '../types'
import type { Entry, Part } from './recoveryJournal'

/** Records a finished recovery so that repeating it, even from another tab, changes nothing. */
export interface OperationRecord {
  id: string
  part: 'body' | 'title'
  kind: 'recover' | 'keep-mine' | 'use-theirs' | 'save-as-new'
  documentId: string
  by: string
  at: number
  outcome: { rev?: DocumentRevision; newItemId?: string; title?: string }
}

type Outcome = OperationRecord['outcome']
type JournaledBody = NonNullable<Entry['body']>

/** Removes records of closed tabs that no journal entry can repeat any more. */
export async function pruneOperations(
  database: PaperleafDb,
  referenced: Set<string>,
  closed: Set<string>,
) {
  return database.operations.filter((row) => closed.has(row.by) && !referenced.has(row.id)).delete()
}

async function addRecoveredNote(
  database: PaperleafDb,
  id: string,
  title: string,
  body: JournaledBody,
  at: number,
) {
  const rev = nextRevision(at)
  await database.items.add({
    id,
    title,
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
    id,
    title,
    content: body.content,
    page: body.page,
    updatedAt: at,
    rev,
  })
  return rev
}

/** Applies the chosen body and keeps the other one as a version when they conflicted. */
async function resolveBody(
  database: PaperleafDb,
  id: string,
  kind: Exclude<OperationRecord['kind'], 'save-as-new'>,
  body: JournaledBody,
  expectedBase: Base,
  at: number,
) {
  const stored = await database.documents.get(id)
  if (!stored) throw new RevisionConflict('deleted')
  if (!matchesBase(stored, expectedBase)) throw new RevisionConflict('changed', stored)
  if (kind !== 'recover') {
    const replaced = kind === 'keep-mine' ? stored : body
    await database.versions.add({
      documentId: id,
      title: (await database.items.get(id))?.title ?? stored.title,
      content: replaced.content,
      page: replaced.page,
      createdAt: at,
      words: countWords(plainText(replaced.content)),
      reason: 'conflict',
    })
    await pruneVersions(id, database)
  }
  if (kind === 'use-theirs') return stored.rev

  const rev = nextRevision(at, stored.rev)
  await database.documents.put({
    ...stored,
    content: body.content,
    page: body.page,
    updatedAt: at,
    rev,
  })
  await database.items.update(id, {
    words: countWords(plainText(body.content)),
    excerpt: excerptOf(body.content),
    updatedAt: at,
  })
  return rev
}

/**
 * Applies one recovery choice and records it in the same transaction. A choice
 * that was already applied returns its first result instead of running again.
 *
 * `theirs` is the stored state the user decided about: a title, or the base of
 * a body. When saving as a new note it is the fallback title.
 */
export async function applyOperation(
  entry: Entry,
  kind: OperationRecord['kind'],
  part: Part,
  theirs?: Base | string,
  database = db,
  expected = session,
) {
  const id = entry.documentId
  const { body, title } = entry
  const parts: Part[] = kind === 'save-as-new' && title ? ['body', 'title'] : [part]
  return guardedWrite(
    [database.operations, database.items, database.documents, database.versions],
    async () => {
      const done = await database.operations.bulkGet(parts.map((p) => entry[p]!.snap))
      const previous = done[0]
      if (previous && done.every(Boolean)) return previous
      const at = Date.now()
      const outcome: Outcome = previous?.outcome ?? {}
      const theirTitle = typeof theirs === 'string' ? theirs : undefined
      if (part === 'title' && title) {
        if (kind !== 'use-theirs') {
          outcome.title = title.draft.trim() || 'Untitled'
          await writeTitle(id, theirTitle ?? title.expected, outcome.title, database)
        }
      } else if (body && kind === 'save-as-new') {
        // The id comes from the snapshot, so a repeated recovery finds the same note.
        const newId = outcome.newItemId ?? 'note_' + body.snap
        const titlePending = title && !done[1]
        const name = titlePending
          ? title.draft.trim() || 'Untitled'
          : (theirTitle ?? 'Recovered note')
        const existing = await database.documents.get(newId)
        if (!existing && !previous)
          outcome.rev = await addRecoveredNote(database, newId, name, body, at)
        else if (existing && previous && titlePending)
          await writeTitle(newId, previous.outcome.title ?? existing.title, name, database)
        outcome.newItemId = newId
        outcome.title = name
      } else if (body && kind !== 'save-as-new') {
        const base = typeof theirs === 'object' ? theirs : body.base
        outcome.rev = await resolveBody(database, id, kind, body, base, at)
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

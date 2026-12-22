import { useLibraryStore } from '@/features/library/state/libraryStore'
import { useSettingsStore } from '@/features/settings/settingsStore'
import { addVersion, latestVersion } from './documentRepository'
import { countWords, plainText } from './documentText'
import type { DocumentRecord, DocumentVersion } from './types'

/** Adds document versions, with at most one automatic version per chosen interval. */
export function createVersionSnapshots() {
  const lastVersionAt = new Map<string, number>()

  function add(record: DocumentRecord, reason: DocumentVersion['reason'], createdAt: number) {
    lastVersionAt.set(record.id, createdAt)
    return addVersion({
      documentId: record.id,
      title: useLibraryStore().get(record.id)?.title ?? record.title,
      page: record.page,
      content: record.content,
      createdAt,
      reason,
      words: countWords(plainText(record.content, false)),
    })
  }

  async function addIfDue(record: DocumentRecord) {
    const intervalMs = useSettingsStore().settings.versionIntervalMinutes * 60_000
    let last = lastVersionAt.get(record.id)
    if (last === undefined) {
      last = (await latestVersion(record.id).catch(() => undefined))?.createdAt ?? 0
      lastVersionAt.set(record.id, last)
    }
    if (record.updatedAt - last < intervalMs) return
    // The document itself is already saved, so a failed version is not reported.
    await add(record, 'autosave', record.updatedAt).catch(() => undefined)
  }

  return { add, addIfDue, forget: (id: string) => lastVersionAt.delete(id) }
}

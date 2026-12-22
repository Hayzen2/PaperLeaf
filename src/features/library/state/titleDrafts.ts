import { ref } from 'vue'
import { announce } from '@/features/documents/coordination/messages'
import { renameChecked, TitleConflict } from '../persistence/libraryRepository'

const SAVE_DELAY_MS = 400
const BLOCKED_JOURNAL_DELAY_MS = 1000
const STUCK_JOURNAL_DELAY_MS = 5000

interface TitleDraft {
  draft: string
  /** The stored title the user started from, used to detect changes in other tabs. */
  expected: string
  conflict?: string
  failed?: boolean
}

/** Title edits that are not saved yet, with one rename at a time per item. */
export function createTitleDrafts(items: {
  storedTitle: (id: string) => string | undefined
  showTitle: (id: string, title: string) => void
}) {
  const drafts = ref(new Map<string, TitleDraft>())
  const renames = new Map<string, Promise<void>>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  // The document store connects these to its recovery journal.
  const titleHooks: { journal: (id: string) => void; clear: (id: string) => void } = {
    journal: () => {},
    clear: () => {},
  }
  let stopped = false

  function cancelTimer(id: string) {
    clearTimeout(timers.get(id))
    timers.delete(id)
  }

  function stopRenames() {
    stopped = true
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
  }

  function editTitle(id: string, draft: string, expected = items.storedTitle(id) ?? '') {
    const previous = drafts.value.get(id)
    drafts.value.set(id, { ...previous, draft, expected: previous?.expected ?? expected })
    // A title that cannot be saved now is journaled so a crash does not lose it.
    if (stopped || previous?.conflict !== undefined) {
      if (!timers.has(id))
        timers.set(
          id,
          setTimeout(() => {
            timers.delete(id)
            titleHooks.journal(id)
          }, BLOCKED_JOURNAL_DELAY_MS),
        )
      return
    }
    clearTimeout(timers.get(id))
    timers.set(
      id,
      setTimeout(() => void commitTitle(id), SAVE_DELAY_MS),
    )
  }

  function discardTitle(id: string) {
    cancelTimer(id)
    drafts.value.delete(id)
    titleHooks.clear(id)
  }

  function commitTitle(id: string): Promise<void> {
    cancelTimer(id)
    if (stopped) return Promise.resolve()
    const active = renames.get(id)
    if (active) return active
    const task = saveDraft(id).finally(() => renames.delete(id))
    renames.set(id, task)
    return task
  }

  /** Saves until no newer draft is left, because typing can continue during a save. */
  async function saveDraft(id: string) {
    while (!stopped && drafts.value.has(id)) {
      const saving = drafts.value.get(id)!
      if (saving.conflict !== undefined) return
      const title = saving.draft.trim() || 'Untitled'
      const stuck = setTimeout(() => titleHooks.journal(id), STUCK_JOURNAL_DELAY_MS)
      try {
        await renameChecked(id, saving.expected, title)
        items.showTitle(id, title)
        announce({ type: 'items-changed', ids: [id] })
        const latest = drafts.value.get(id)
        if (!latest || latest === saving) {
          discardTitle(id)
          return
        }
        latest.expected = title
        titleHooks.journal(id)
      } catch (cause) {
        const latest = drafts.value.get(id)
        if (!latest) return
        if (cause instanceof TitleConflict) {
          latest.conflict = cause.current
          items.showTitle(id, cause.current)
        } else latest.failed = true
        titleHooks.journal(id)
        return
      } finally {
        clearTimeout(stuck)
      }
    }
  }

  /** Resolves a conflict by saving the user's title over the other tab's. */
  function keepTitle(id: string) {
    const draft = drafts.value.get(id)
    if (!draft || draft.conflict === undefined) return
    draft.expected = draft.conflict
    delete draft.conflict
    return commitTitle(id)
  }

  function rename(id: string, title: string, expected?: string) {
    editTitle(id, title, expected)
    return commitTitle(id)
  }

  return {
    drafts,
    titleHooks,
    stopRenames,
    editTitle,
    commitTitle,
    keepTitle,
    discardTitle,
    rename,
  }
}

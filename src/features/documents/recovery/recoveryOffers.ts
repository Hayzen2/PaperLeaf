import { shallowRef } from 'vue'
import { db, session } from '@/storage/db'
import { classifyRecovery, type Offer } from './recoveryStatus'
import { scanJournal, completeEntry, type Entry, type Part } from './recoveryJournal'
import { tabId } from '../coordination/tabIdentity'

/** Other tabs seen so far. Unknown tabs have no entry. */
export const tabStates = new Map<string, 'live' | 'closed'>()

/** Lists unsaved work that other tabs left behind. */
export function useRecoveryOffers(warn: () => void, reviewing: (id: string) => boolean) {
  const recoverable = shallowRef<Offer[]>([])
  let ticket = 0
  async function finish(entry: Entry, parts: Part[]) {
    try {
      await completeEntry(
        entry,
        parts,
        tabStates.get(entry.tabId) === 'closed',
        globalThis.navigator?.locks,
      )
    } catch {
      warn()
    }
  }
  async function checkRecovery() {
    const seq = ++ticket
    try {
      const { entries, markers } = scanJournal()
      const candidates = entries.filter(
        (entry) =>
          entry.tabId !== tabId &&
          !(entry.liveness === 'locks' && tabStates.get(entry.tabId) === 'live'),
      )
      const snaps = candidates.flatMap((row) =>
        [row.body, row.title].flatMap((p) => (p ? [p.snap] : [])),
      )
      if (snaps.length)
        for (const op of await db.operations.bulkGet(snaps)) if (op) markers.add(op.id)
      const found: Offer[] = []
      const seen = new Set<string>()
      for (const entry of candidates) {
        const id = entry.documentId
        const item = await db.items.get(id)
        const state = {
          ...classifyRecovery(
            entry,
            session.generation,
            entry.body ? await db.documents.get(id) : undefined,
            item?.title,
          ),
        }
        const done: Part[] = []
        for (const part of ['body', 'title'] as const) {
          const snap = entry[part]?.snap
          if (!snap) continue
          if (!state[part] || markers.has(snap)) {
            state[part] = undefined
            done.push(part)
          } else if (seen.has(snap)) state[part] = undefined
          seen.add(snap)
        }
        if (done.length) await finish(entry, done)
        if (reviewing(id)) state.body = undefined
        if (state.body || state.title)
          found.push({
            id: entry.entryId,
            entry,
            state,
            title: item?.title ?? 'Recovered note',
            updatedAt: entry.writtenAt,
            closed: entry.liveness === 'locks' && tabStates.get(entry.tabId) === 'closed',
          })
      }
      // A newer check may have started; only the latest one shows its result.
      if (seq === ticket) recoverable.value = found
    } catch {
      warn()
    }
  }
  async function discardRecovery(id: string, part: Part = 'body') {
    const offer = recoverable.value.find((row) => row.id === id)
    if (!offer || !confirm('Discard these unsaved changes?')) return
    await finish(offer.entry, [part])
    await checkRecovery()
  }
  return { recoverable, checkRecovery, discardRecovery, finish }
}

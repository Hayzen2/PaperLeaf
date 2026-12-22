import { shallowRef } from 'vue'
import { db, session } from '../../../storage/db'
import { classify, type Offer } from './recovery'
import { scan, complete, type Entry, type Part } from './journal'
import { tabId } from './tabIdentity'
export const owners = new Map<string, 'live' | 'closed'>()
export function useOffers(warn: () => void, reviewing: (id: string) => boolean) {
  const recoverable = shallowRef<Offer[]>([])
  let ticket = 0
  async function finish(entry: Entry, parts: Part[]) {
    try {
      await complete(
        entry,
        parts,
        owners.get(entry.tabId) === 'closed',
        globalThis.navigator?.locks,
      )
    } catch {
      warn()
    }
  }
  async function checkRecovery() {
    const seq = ++ticket
    try {
      const { entries, markers } = scan()
      const candidates = entries.filter(
        (entry) =>
          entry.tabId !== tabId &&
          !(entry.liveness === 'locks' && owners.get(entry.tabId) === 'live'),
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
          ...classify(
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
            closed: entry.liveness === 'locks' && owners.get(entry.tabId) === 'closed',
          })
      }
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

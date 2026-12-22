# F001: Multi-tab Editing and Conflict Resolution — Design

Status: **Complete (revision 3). Merged into `main`** (pull request
[#1](https://github.com/Hayzen2/PaperLeaf/pull/1), merge commit `53944c6`).
Requirements: [spec.md](spec.md).
Tasks and tests: [implementation-plan.md](implementation-plan.md). Baseline descriptions refer to the preceding build.
See [verification](../../docs/verification.md) for results and performance limits.

## 1. Summary

| Layer          | Mechanism                                                                                                                                                                                                                                              | Guarantees                                                                                 | Without it                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| 1. Correctness | **Guarded IndexedDB transactions**: every write checks the database generation; body saves compare the stored revision with the tab's base; resolutions and recoveries re-check, keep the loser and record their operation id, all in one transaction. | No silent overwrite among F001 builds; no writes into a replaced library; no double apply. | Cannot be absent: IndexedDB is required already.                  |
| 2. Freshness   | **BroadcastChannel** (fallback: `storage` events) plus revalidation on visibility, focus, `pageshow` and sequence gaps.                                                                                                                                | Clean tabs refresh and dirty tabs learn of conflicts within a second.                      | Changes are found at the next save or revalidation.               |
| 3. Liveness    | **Web Locks**: one lock per tab and per open workspace tab, discovered with `locks.query()`.                                                                                                                                                           | Presence indicator; only confirmed-closed tabs' journal entries are deleted.               | No indicator; other tabs' entries are never deleted, only marked. |

Supporting pieces: a schema v4 `meta` store for the database generation and an
`operations` store for recovery operations (§4.3, §4.4); a revision stamp that
exposes writes by older builds (§4.1, §6); adoption epochs for queued saves
(§5.3); an owner-aware recovery journal that also holds title drafts (§7);
interaction guards for the editor and canvases (§9.2); input fingerprints for
Smart Pen results (§9.6); collision-safe backup merging (§5.6); and the library
item as the only authoritative title (§5.5).

No backend, no new dependency, no new worker, no polling. The only timer is the
per-document "stuck save" journal timer, armed only while a save or rename is
pending (FR-30).

## 2. Evaluation of mechanisms

### 2.1 Transactional checks in IndexedDB — adopted (correctness)

IndexedDB never runs two `readwrite` transactions with overlapping scope at the
same time, even from different connections. A transaction that reads the stored
state, compares it with what the tab expects and writes, therefore behaves as an
atomic compare-and-swap across all tabs of the origin. If the tab dies mid-way,
the transaction aborts and nothing is written.

Strengths: exact, independent of messaging and browser support, atomic with the
write it protects, and it also notices writes by code that does not announce
itself. Weaknesses: it finds a conflict only when writing (so layer 2 is needed
for freshness) and adds one record read per save (§13).

### 2.2 BroadcastChannel — adopted (notification hint)

Fast same-origin messaging, but best effort: suspended or discarded tabs miss
messages, there is no acknowledgement, and a message sent before commit would
race the data. Messages are therefore sent only after commit, contain no
content, and only tell receivers what to re-read. Missing messages are covered by
revalidation (§8.3) and by layer 1. Fallback: `storage` events on a signal key;
then no transport at all.

### 2.3 Web Locks — adopted for liveness only

| Use                                              | Verdict  | Reason                                                                                                                                                                                                                    |
| ------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exclusive editing lease per document             | Rejected | Read-only tabs; leases held by suspended tabs need stealing, which interrupts saves; does not cover older builds or browsers without locks, so layer 1 is needed anyway.                                                  |
| Lock around the save or the recovery             | Rejected | IndexedDB already serialises overlapping transactions; a lock adds latency and a failure mode but no guarantee. Recovery idempotency comes from the `operations` store (§4.4).                                            |
| Lifetime lock per tab and per open workspace tab | Adopted  | Released automatically when a tab closes or crashes; `locks.query()` lists holders without relying on startup messages; a queued request is granted only after the holder is gone, which confirms closure without timers. |

### 2.4 Other options

| Option                                      | Verdict      | Reason                                                                                                                                        |
| ------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Compare `updatedAt` timestamps              | Rejected     | Clock-based; equal or restored timestamps; unsafe for recovery decisions (spec FR-32).                                                        |
| Counter only, no token                      | Rejected     | Backups and older builds can reproduce counter values (ABA).                                                                                  |
| Token only, no stamp                        | Rejected     | Older builds copy unknown fields forward (`{ ...current, ...patch }`), so their writes keep the token.                                        |
| Content hash on every save                  | Rejected     | Hashing large documents on every save costs main-thread time; used only for unverified records, Smart Pen inputs and merge collisions (§4.2). |
| localStorage markers as proof of recovery   | Rejected     | Not transactional with IndexedDB: a crash between commit and marker repeats the operation. Markers remain a cleanup aid (§7.4).               |
| SharedWorker single writer, leader election | Rejected     | More runtime and hand-over complexity; still needs layer 1; adds a worker.                                                                    |
| Automatic merging, CRDTs                    | Out of scope | Spec non-goal.                                                                                                                                |

## 3. Architecture

![Multi-tab coordination](../../docs/diagrams/multi-tab-coordination-flow.svg)

Diagrams (all planned parts are marked): [system architecture](../../docs/diagrams/system-architecture.html),
[IndexedDB schema](../../docs/diagrams/database-relationships.html),
[Flow B: editing and autosave](../../docs/diagrams/document-editing-flow.html),
[Flow G: import, export and restore](../../docs/diagrams/import-export-flow.html),
[Flow K: multi-tab coordination](../../docs/diagrams/multi-tab-coordination-flow.html),
[Flow L: recovery journal](../../docs/diagrams/recovery-journal-flow.html),
[Flow M: schema v4 and library replacement](../../docs/diagrams/database-generation-flow.html),
[document save states](../../docs/diagrams/document-save-states.html),
[Flow A: initialization](../../docs/diagrams/application-initialization-flow.html).

### 3.1 Modules

```text
src/storage/
├── db.ts                       # + db.version(4) with `meta` and `operations`; populate hook
└── guardedWrite.ts             # NEW generation-checked write transactions
src/features/documents/
├── documentRepository.ts       # + saveBodyChecked, resolution and recovery transactions, withFreshRevision
├── documentStore.ts            # + bases, edit counters, epochs, conflict, busy, pending removal, persistence state
├── operations.ts               # NEW operation ids, lookup and pruning
├── revision.ts                 # NEW pure: rev, verified/unverified, fingerprint, errors
├── sessionState.ts             # NEW pure: per-document state reducer (§12)
├── types.ts                    # + rev, 'conflict' status and version reason
└── coordination/               # NEW, loaded after the library
    ├── tabIdentity.ts          # random tab id per page load
    ├── channel.ts              # BroadcastChannel / storage-event / none; sequence gaps
    ├── messages.ts             # message types, validation, batching under 1 KB
    ├── liveness.ts             # Web Locks: tab and workspace-tab locks, discovery, death watch
    ├── journal.ts              # journal v2 (bodies and title drafts), claims, markers, legacy reader
    ├── recovery.ts             # pure classification of journal entries (§7.5)
    └── coordinator.ts          # wires channel, liveness and page lifecycle to the stores
src/features/library/
├── libraryRepository.ts        # writes through guardedWrite; renameChecked
└── libraryStore.ts             # + reloadItems(ids), title drafts and conflicts
src/features/export/
└── exportService.ts            # + merge collision handling (§5.6)
src/features/settings/sections/
└── StorageSection.vue          # + merge collision choice and summary
src/features/ink/
└── smartPenStore.ts            # + recognition input fingerprint
src/features/workspace/
├── ConflictNotice.vue          # NEW notice in the document area (document or page)
├── StatusBar.vue               # + "Not saved" reasons, presence
├── RecoveryBanner.vue          # + classified entries, title drafts
└── StorageNotice.vue           # + 'reload-needed', 'older-build-write'
```

The tree shows the modules as first built. A later cleanup moved some of them
without changing the design:

| As built                                  | Now                                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------------- |
| `documents/operations.ts`                 | `documents/recovery/recoveryOperations.ts`                                      |
| `coordination/channel.ts`                 | `coordination/messageChannel.ts`                                                |
| `coordination/liveness.ts`                | `coordination/tabPresence.ts`                                                   |
| `coordination/journal.ts`                 | `documents/recovery/recoveryJournal.ts`                                         |
| `coordination/recovery.ts`                | `documents/recovery/recoveryStatus.ts`                                          |
| `library/libraryRepository.ts`            | `library/persistence/libraryRepository.ts`                                      |
| `library/libraryStore.ts`                 | `library/state/libraryStore.ts`, title drafts in `library/state/titleDrafts.ts` |
| `export/exportService.ts` (merge restore) | `export/backup/restoreBackup.ts`, `export/backup/mergeBackup.ts`                |
| `settings/sections/`                      | `settings/components/sections/`                                                 |
| `workspace/*.vue`                         | `workspace/components/`                                                         |

Boundaries:

- **Repositories** only read and write IndexedDB, always through `guardedWrite`.
  They never send messages or touch Vue state.
- **Document store** decides, for loaded documents, when to save, refresh, defer,
  enter conflict, resolve or close. Library store does the same for items and
  titles.
- **Coordinator** turns messages, lock events and page lifecycle events into
  store calls. Browser APIs sit behind small interfaces so unit tests inject fakes.
- **Views** (`DocumentEditor.vue`, `InkPageStack.vue`, `InkSurface.vue`) report
  interactions in progress to the store and apply refreshes in place.

## 4. Data model

### 4.1 Document revision

```ts
export interface DocumentRevision {
  /** Counts body writes; for display and ordering only. */
  n: number
  /** Unique per body write; equality means "nobody wrote the body since". */
  token: string
  /** The `updatedAt` written together with this revision. */
  at: number
}

export interface DocumentRecord {
  id: string
  /** Copy of the library item's title, kept for older builds and backups. */
  title: string
  content: JSONContent
  updatedAt: number
  page?: Partial<PageSettings>
  rev?: DocumentRevision
}
```

- **Verified** record: `rev` exists and `rev.at === updatedAt`. Only F001 body
  writes set `rev`, always together with `updatedAt`.
- **Unverified** record: no `rev` (saved before F001), or `rev.at !== updatedAt`.
  Older builds change `updatedAt` on every body write but copy `rev` unchanged,
  because they spread the previous record. So their writes turn a verified
  record into an unverified one (§6).
- Title-only writes (`documents.update(id, { title })`, used by F001 and older
  builds) change neither `updatedAt` nor `rev`, so they do not affect
  verification. That is consistent with titles being outside the body.
- An older build could in theory write exactly the same `updatedAt` value as
  `rev.at` (same millisecond); that requires the clock to repeat a past value
  and is treated as negligible. The consequence would be a missed detection,
  not a loss inside F001 builds.

### 4.2 Base and fingerprint

```ts
type Base =
  | { kind: 'verified'; token: string; n: number }
  | { kind: 'unverified'; fingerprint: string }
  | { kind: 'unknown' } // pre-F001 journal entries only; never matches
```

- A tab sets its base when it loads a document, after each successful own save,
  and on every adoption (§5.3).
- `fingerprint` is a synchronous, non-cryptographic 53-bit hash (for example
  cyrb53) of `JSON.stringify([content, page ?? null])`. It is computed only for
  unverified records (once when loaded, and inside the save transaction to
  compare), for Smart Pen inputs (§9.6) and for merge collisions (§5.6).
  Synchronous code is required because awaiting anything other than IndexedDB
  inside a transaction lets it commit early.
- Different key order in equal content gives a different fingerprint. That
  causes a conflict or a "keep both" copy, never an overwrite, so the error is
  safe. A false match needs a 53-bit collision.
- After the first F001 body save a record is verified and no more hashing is
  needed for saves.

### 4.3 Schema v4 and the schema decision

```ts
// db.ts, schema v4: only the two new stores are added.
db.version(4)
  .stores({
    documents: 'id, updatedAt',
    items: 'id, parentId, kind, updatedAt, lastOpenedAt, trashedAt',
    versions: '++id, documentId, createdAt',
    models: 'id',
    meta: 'key',
    operations: 'id',
  })
  .upgrade(async (tx) => {
    const meta = tx.table<MetaRecord, string>('meta')
    if (!(await meta.get('database'))) await meta.put(newDatabaseMeta())
  })

// A brand-new database runs no upgrade callbacks, so populate it too.
db.on('populate', (tx) => tx.table('meta').add(newDatabaseMeta()))

interface MetaRecord {
  key: 'database'
  /** Changes only when the whole library is replaced from a backup. */
  generation: string
  /** Version of the coordination rules; a higher value means a newer build. */
  coordinationVersion: number
}
```

**Is a schema migration required?** Yes, for the generation and for recovery
operations:

| Option                                              | Verdict  | Reason                                                                                                                                                                |
| --------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generation in localStorage                          | Rejected | Cannot change in the same transaction as the restore, so a tab can read the new generation with the old data or the reverse.                                          |
| Reserved rows in `items` or `documents`             | Rejected | Library loading, export, backups and older builds enumerate those stores and would see or copy the rows.                                                              |
| New `meta` store (v4)                               | Adopted  | Transactional with every write; invisible to older builds; the upgrade itself disconnects older open tabs (§6.2).                                                     |
| Operation ids stamped on written records (`rev.op`) | Rejected | Lost as soon as anyone saves again, and has no place to record "a new note was created" or "a version was archived"; a later retry could apply twice.                 |
| Operation rows in `meta`                            | Rejected | `meta` is read by every write; a growing set of rows there would mix unrelated data into the hottest record.                                                          |
| New `operations` store (v4)                         | Adopted  | Written in the same transaction as the operation's effect; costs one keyed read per resolution or recovery; added in the same version as `meta`, so no extra upgrade. |
| Index on `rev.token` (to avoid reading the record)  | Deferred | Only if NFR-3 is missed (D13). It would need another version; F010 moves images out of documents, which removes most of that cost.                                    |

Revision fields, `items.importedFrom` and the new version reason need no schema
version. The upgrade is additive and idempotent, does not touch other stores,
and rolls back with the version-change transaction on failure. `SCHEMA_VERSION`
becomes 4. The schema changes planned by F010 and F011 move to v5 or later.

If the `meta` row is ever missing at run time (nothing in Paperleaf deletes it;
older builds do not know the store), `guardedWrite` refuses the write as a
replaced library, so the tab journals its edits and reloads. At startup, before
reading the generation, a tab creates a missing row in its own transaction (a
row created inside the refused transaction would be rolled back with it).

### 4.4 Recovery operations

```ts
interface OperationRecord {
  /** The snapshot id of the journal part this operation completes (§7.3). */
  id: string
  part: 'body' | 'title'
  kind: 'recover' | 'keep-mine' | 'use-theirs' | 'save-as-new'
  documentId: string
  /** The tab that ran the operation; pruning waits until it is confirmed closed. */
  by: string
  /** What the first successful attempt produced; returned to every repeat. */
  outcome: { rev?: DocumentRevision; newItemId?: string; title?: string }
  /** Display and diagnostics only; never used to decide anything. */
  at: number
}
```

- The id is the **snapshot id** of one journal part: a random id given to an
  exact body (with its base) or an exact title draft (with its expected title)
  when it is journaled, and never reused for different content (§7.3). Retrying
  the same snapshot therefore finds the record; different content always has a
  different id, even in two tabs that recovered the same entry.
- Body and title are separate parts with separate records, so completing one
  never marks the other as done.
- `operations` is not exported in backups and is cleared by a replace restore
  (entries from the old library are classified by generation anyway, §7.5).
- Pruning is described in §7.7.

## 5. Writes

### 5.1 Guarded write transactions

```ts
export async function guardedWrite<T>(
  tables: Table[],
  expected: { generation: string },
  work: () => Promise<T>,
): Promise<T> {
  return db.transaction('rw', [db.meta, ...tables], async () => {
    const meta = await db.meta.get('database')
    // Throwing aborts this transaction, so a missing row is recreated at startup instead.
    if (!meta) throw new LibraryReplaced()
    if (meta.coordinationVersion > COORDINATION_VERSION) throw new NewerBuildActive()
    if (meta.generation !== expected.generation) throw new LibraryReplaced()
    return work()
  })
}
```

Every F001 write uses it: document bodies, versions, item changes, titles,
create, duplicate, delete, import, seeding, restore and recovery operations.
Including `meta` in every write transaction serialises all writes across tabs.
Writes are already short and mostly per document, so the cost is small; T16
measures it.

A tab reads the generation once after the database opens, before its first
write. `LibraryReplaced` and `NewerBuildActive` put the tab in the reload-needed
state (§9.5).

### 5.2 Conditional body save

```ts
export async function saveBodyChecked(
  body: { id: string; content: JSONContent; page?: Partial<PageSettings>; updatedAt: number },
  base: Base,
  expected: { generation: string },
): Promise<DocumentRevision> {
  return guardedWrite([db.documents], expected, async () => {
    const stored = await db.documents.get(body.id)
    // A missing record is never re-created: the document was deleted elsewhere.
    if (!stored) throw new RevisionConflict('deleted')
    if (!matchesBase(stored, base)) throw new RevisionConflict('changed', describe(stored))
    const rev = { n: (stored.rev?.n ?? 0) + 1, token: createId('rev'), at: body.updatedAt }
    // Titles are written only by renames, so the stored title is kept as it is.
    await db.documents.put({
      ...stored,
      content: body.content,
      page: body.page,
      updatedAt: body.updatedAt,
      rev,
    })
    return rev
  })
}

function matchesBase(stored: DocumentRecord, base: Base): boolean {
  const verified = isVerified(stored)
  if (base.kind === 'verified') return verified && stored.rev!.token === base.token
  if (base.kind === 'unverified') return !verified && fingerprint(stored) === base.fingerprint
  return false
}
```

`describe(stored)` returns the stored base (token, or fingerprint for an
unverified record) and whether the record carries an older build's write
(unverified with `rev`), so the store can show the older-build notice (§6.3).

### 5.3 Store save queue, own commits and adoption

`documentStore` keeps its serial queue with these additions.

**Per-document state** (no copy of content): `base`, `editSeq` (increases on
every local change), `committedSeq` (the `editSeq` of the last own commit) and
`epoch` (increases on every adoption).

**Snapshots.** Each queued save carries `{ body, editSeq, epoch }`. When it runs:

1. If `snapshot.epoch !== epoch[id]`, it is **withdrawn**: not written, no error.
   It was taken on top of a revision this tab has since replaced by adopting
   another one.
2. If `snapshot.editSeq <= committedSeq[id]`, it is withdrawn: a newer own
   commit already contains it.
3. Otherwise it saves with `bases.get(id)` read at run time. Because rules 1 and
   2 hold, that base is either the one the snapshot was taken on or a revision
   this tab committed itself from older edits of the same document, so
   chaining is correct (FR-4).

**Own commit** (successful save, Keep my version, clean recovery of this tab's
entry): `base` becomes the new revision and `committedSeq` the snapshot's
`editSeq`. `epoch` is unchanged.

**Adoption** (clean refresh, equal-body adoption, Use the other version):
`base` becomes the adopted revision and `epoch` increases, so all earlier
snapshots are withdrawn. Adoption is allowed only when (FR-48):

- the tab has no unsaved edits (clean refresh), or
- the latest local body equals the adopted body (equal-body adoption), or
- the latest local body is written to version history in the adopting
  transaction (Use the other version).

**Outcome found in `operations`** (another tab, or an earlier attempt, completed
the same body `snap`): because a `snap` names one immutable body, the recorded
operation wrote exactly the body this tab journaled at `seq0`. A Keep my version or recovery outcome is treated as an own
commit of that body (`committedSeq = seq0`), so later edits save on top. A Use
the other version outcome is treated as an adoption; the body it replaces was
already archived by the recorded operation, and if `editSeq` moved since
`seq0`, the tab enters conflict again instead.

Withdrawn snapshots are older states of the same local edits, so nothing that
the user has not seen in the latest body is dropped. In every other case the
document enters conflict instead of adopting. Edits made after the adoption
form snapshots in the new epoch and save normally on the adopted base, so they
never conflict with the tab itself.

Other rules:

1. **Persistence state** per document: `committed`, `journaled` or `pending`
   (FR-29). It drives the status bar and `beforeunload`.
2. **Stuck saves.** When a document has been pending for 5 seconds without a
   commit, its edits are journaled (FR-30). The timer exists only while a save is
   pending.
3. **Errors.** `RevisionConflict('changed')` → conflict (§9.4) unless the stored
   body equals the latest local body, in which case the stored revision is
   adopted silently. `RevisionConflict('deleted')` → deleted path.
   `LibraryReplaced` / `NewerBuildActive` → reload needed. Storage errors → as
   today (pending kept, journaled, "Not saved"). In every case nothing is lost
   from memory.
4. **Announce after commit**: `doc-saved` with id, `n`, token and generation.
5. Version snapshots (`maybeSnapshot`) and library metadata sync run after a
   successful save, through `guardedWrite`.

### 5.4 Other writers

| Writer                                                                        | Change                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createItem`, `duplicateItems`, import, sample seeding, `loadStarterDocument` | New documents get `rev = { n: 1, token, at: updatedAt }` (`withFreshRevision`). Announce `items-changed`.                                                                                                                                                              |
| Item changes (move, Trash, restore, favourite, tags, settings)                | Through `guardedWrite`; announce `items-changed`.                                                                                                                                                                                                                      |
| `deleteItemsForever`                                                          | Through `guardedWrite`; announce `items-deleted`.                                                                                                                                                                                                                      |
| `restoreBackup` merge                                                         | §5.6.                                                                                                                                                                                                                                                                  |
| `restoreBackup` replace                                                       | First flush and journal pending edits and title drafts; then one guarded transaction clears items, documents, versions and operations, writes the backup with fresh revisions and stores a new generation; announce `library-replaced`; the restoring tab reloads too. |
| Version restore (History)                                                     | Unchanged call path; saves through §5.2 and can conflict.                                                                                                                                                                                                              |
| Smart Pen conversion, page edits                                              | Unchanged `documents.update()`, saved through §5.2; conversions validated per §9.6.                                                                                                                                                                                    |
| `addVersion`                                                                  | Inside `guardedWrite`; takes the title from the library item.                                                                                                                                                                                                          |

Replace and merge are separate functions (`replaceLibrary`, `mergeBackup`) with
separate confirmations, so a merge can never clear a store and a replace never
applies collision rules.

### 5.5 Titles

- **Authority:** `items.title`. Every reader (editor title field, tabs, history,
  export, palette) uses the item. `documents.title` is a mirror written in the
  same transaction as each title change, without touching `updatedAt` or `rev`.
- **Draft and expected title.** When the user starts editing a title field, the
  library store records `titleDraft[id] = { draft, expected }`, where `expected`
  is the item title at that moment. `expected` changes only when:
  - a rename from this tab commits (it becomes the committed title), or
  - the user resolves a title conflict (Keep mine sets it to the remote title
    and retries; Use ‘X’ drops the draft).
    A remote rename updates `lastSeenTitle[id]` and shows the hint "Renamed to ‘X’
    in another tab" but never changes `draft` or `expected`.
- **Rename** (`renameChecked(id, expected, title)`): one guarded transaction over
  `items` and `documents`. If the stored item title differs from `expected`,
  nothing is written and `TitleConflict(current)` is returned. If it equals
  `title` already, nothing is written and the rename counts as committed (this
  makes recovery of a title idempotent). Otherwise both are written.
- **Typing** keeps the 400 ms debounce. Renames are queued per item; each uses as
  `expected` the title committed by the previous rename in this tab, so typing
  during an in-flight rename cannot self-conflict (FR-41). The draft is dropped
  when the field loses focus and the last rename has committed.
- **Title conflict** UI: the field keeps the draft and shows "Renamed to ‘X’ in
  another tab: Keep mine / Use ‘X’".
- **Journaling.** A draft that is pending, failed or in conflict is journaled
  with its `expected` title (§7.3) on the same triggers as bodies (FR-30).
- **Body saves never write titles** (§5.2), so an in-flight body save cannot
  revert a rename (E26). Older builds still write their in-memory title into
  `documents.title` on body saves; F001 ignores that mirror, and the next F001
  rename rewrites it.

### 5.6 Backup merge

`mergeBackup(backup, { collisions: 'keep-both' | 'replace' })`, called only from
the merge path of Settings › Storage.

**Before the transaction** (read only, for the confirmation): count backup
documents whose id exists and whose body differs. The confirmation says, for
example, "12 documents in the backup already exist with different content. Keep
both (adds copies) / Replace existing (current versions stay in History)".
"Keep both" is the default; "Replace existing" is a separate, explicit choice.
Backup fingerprints are computed here once.

**One guarded transaction** over `items`, `documents` and `versions`:

| Backup record                                    | Keep both (default)                                                                                                                                                             | Replace existing (explicit)                                                                                                                                        |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Document id not stored                           | Added with a fresh revision.                                                                                                                                                    | Same.                                                                                                                                                              |
| Stored, body equal (fingerprint)                 | Skipped.                                                                                                                                                                        | Skipped.                                                                                                                                                           |
| Stored, body differs                             | If an item with `importedFrom = { id, fingerprint }` already exists, skipped; otherwise a copy with new ids next to the original, titled "Title (from backup)", fresh revision. | Stored body written to `versions` (reason `restore`, title from the item); backup body written with `n + 1` and a fresh token; item title updated with its mirror. |
| Container item (notebook, folder) already stored | Kept with its settings; backup children are added under it.                                                                                                                     | Same.                                                                                                                                                              |
| Version row                                      | Added only if no row has the same document, `createdAt`, reason and fingerprint; a copy's versions follow the copy.                                                             | Same.                                                                                                                                                              |

- The generation is unchanged and no store is cleared.
- A document deleted forever before the merge can come back with a fresh
  revision. That is the user's explicit choice; any tab still holding the old
  document in the deleted state sees a token it never read and gets a conflict,
  never an overwrite.
- Fingerprints of stored records are computed synchronously inside the
  transaction, only for colliding documents. Merging is a rare, explicit action
  with a progress bar.
- **After commit**, the restoring tab announces `doc-saved` for each replaced
  document and `items-changed` for every added or updated item, split into
  messages under 1 KB, then revalidates its own loaded documents. Receivers
  revalidate the affected loaded documents (refresh or conflict) and reload the
  affected items. Missed messages are covered by §8.3 and §5.2.
- Repeating the same merge adds nothing: equal bodies are skipped, copies are
  recognised by `importedFrom`, and versions are deduplicated.

## 6. Older builds

### 6.1 What older builds do

From the current source: body saves are `put({ ...current, ...patch, updatedAt:
Date.now() })`; version restore and recovery do the same; duplicate copies the
record with a new `updatedAt`; renames update `items` and `documents.title`
together; restore clears (replace) or bulk-writes (merge) stores. None of them
checks anything.

### 6.2 Safeguards

1. **The v4 upgrade disconnects open older tabs.** Dexie's default
   `versionchange` handling closes their connection. Builds since C001 also show
   "Paperleaf was updated in another tab. Reload…" and journal unsaved edits
   (`StorageNotice.vue`, built). Pre-C001 builds just fail their next write.
2. **Detection** of later older-build writes (§4.1): a verified record that
   becomes unverified while `rev` is present. The store treats it as a change by
   another writer and shows, once per session, "A tab running an older version
   of Paperleaf changed ‘Title’. Reload other Paperleaf tabs to keep your work
   safe" (`StorageNotice.vue`, new `older-build-write`).
3. **`coordinationVersion`** in `meta` lets a future build stop F001 tabs that
   follow older rules (FR-8).

### 6.3 Limits (stated in the spec §6.3)

An older build loaded after the upgrade (for example from a service-worker cache
that has not updated yet, see F008) can overwrite anything, its writes of a
record that never had `rev` are indistinguishable from pre-F001 data until the
fingerprint check catches the content change, and its replace restore keeps the
generation. Its writes can be detected, not prevented.

## 7. Recovery journal

### 7.1 Edit states

```text
pending ──journal──▶ journaled ──commit──▶ committed
   │                                       ▲
   └──────────────commit───────────────────┘
```

Committed edits are in IndexedDB. Journaled edits have a localStorage copy that
records what they are based on. Pending edits are only in memory. The status bar
shows "Saved" only for committed documents and "Not saved: …" whenever a
document is journaled because of a failure or conflict.

### 7.2 When entries are written

On `pagehide` and hidden visibility (today, bodies only); on save or rename
failure; on conflict, reload needed and stuck saves or renames (new). During a
conflict the entry is rewritten at most once per second while the user keeps
editing. Before a resolution or recovery transaction starts, the entry is
rewritten with the exact body or title the transaction will apply (journal
first, §7.6).

### 7.3 Format

```text
paperleaf.journal.v2.<tabId>.<documentId>
{
  v: 2, entryId, seq,          // entryId unique to this tab's entry; seq counts rewrites
  documentId, tabId, generation,
  liveness: 'locks' | 'none',  // whether the owner held a Web Lock when writing
  body?:  { snap, base, content, page? },  // absent for a title-only entry
  title?: { snap, draft, expected },       // an uncommitted title and the title it was based on
  reason: 'hidden' | 'failed' | 'conflict' | 'reload-needed' | 'stuck' | 'recovering',
  writtenAt                    // display only, never used to decide safety
}

paperleaf.journal.v2.resolved.<snap>        → a part resolved by a tab that may not delete the entry
paperleaf.journal.v2.resolved.legacy.<hash> → a resolved pre-F001 entry
```

- An entry holds a body part, a title part or both. Handwritten pages are
  separate documents and get separate entries; their titles belong to the
  notebook item.
- **Snapshot ids.** Each part carries `snap`, a new random id created whenever
  that part's content or base changes. Rewriting an entry without changing a
  part keeps that part's `snap`. A `snap` therefore always names one immutable
  piece of content, and it is the operation id of whatever completes it (§4.4).
- `seq` only orders rewrites of one entry; no decision depends on it.

### 7.4 Ownership, claims and resolved markers

- A tab writes and deletes only keys with its own tab id.
- **Taking over** another tab's entry (to recover it): the tab writes its own
  entry with a **new `entryId`**, copying each part with its `snap` unchanged,
  then deletes or marks the original. Two tabs taking over the same entry
  therefore use the same operation id while they apply the same unchanged
  content, so only one applies it (§7.6). As soon as a tab edits the recovered
  body or title, that part gets a new random `snap` in that tab only, so
  different content can never share an operation id.
- Another tab's entry may be **deleted** only when all of these hold: every part
  of it is resolved; the entry says `liveness: 'locks'`; the owner's lifetime
  lock is not held (confirmed closed); and this tab holds the claim lock
  `paperleaf.claim.<tabId>.<documentId>` (requested with `ifAvailable`).
- In every other case the tab writes a **resolved marker** per resolved part,
  keyed by its `snap`. An entry is hidden only when every part is marked or has
  an operation record. If the owner later changes a part, that part gets a new
  `snap` and is offered again.
- Markers are a cleanup aid only. Whether an operation happened is decided by
  the `operations` store and by comparing content, never by a marker.
- Markers whose `snap` appears in no journal entry are removed by any tab; that
  removes no journal data.
- The pre-F001 key `paperleaf.recovery` is **read only**: F001 never writes or
  removes it, because an older tab may still be using it. Resolved legacy entries
  get a `resolved.legacy` marker keyed by a hash of the document id and content.

### 7.5 Classification

Run at startup, after a death watch fires (§11), and on demand. Entries of tabs
confirmed alive are skipped (FR-35). The operation records of all candidate
snapshots are read in one read-only transaction. Each part is classified on its
own.

Body part, in order:

| Step | Condition                                                       | Offer                                                                                                              |
| ---- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 0    | An operation record exists for `body.snap`                      | Nothing; the part is resolved. A tab that has the document loaded learns of the new revision through revalidation. |
| 1    | `generation` differs from the current one                       | "From before the library was replaced": Save as a new note, or Discard.                                            |
| 2    | Stored document missing                                         | "Deleted since": Save as a new note, or Discard.                                                                   |
| 3    | Stored body equals the entry body                               | Nothing; resolve silently (already saved).                                                                         |
| 4    | `base` matches the stored record (`matchesBase`)                | **Clean recovery**: Recover or Discard.                                                                            |
| 5    | Anything else, including every pre-F001 entry (`base: unknown`) | **Conflict recovery**: opens the document in conflict with the entry as "my version".                              |

Title part, in order (FR-47):

| Condition                                   | Offer                                                |
| ------------------------------------------- | ---------------------------------------------------- |
| An operation record exists for `title.snap` | Nothing; the part is resolved.                       |
| Generation differs                          | Copy title, or Discard (text shown in the banner).   |
| Item missing                                | Used as the title of Save as a new note, or Discard. |
| Stored title equals `draft`                 | Nothing; resolve silently.                           |
| Stored title equals `expected`              | **Clean**: Recover title (rename with `expected`).   |
| Anything else                               | **Title conflict**: Keep mine / Use ‘X’.             |

Both parts of one entry are shown in one banner row, each with its own choices.
Resolving one part removes only that part; the entry is deleted only when no
part is left (§7.6).

Entries whose owner cannot be confirmed closed, because Web Locks are missing or
the entry says `liveness: 'none'`, are offered with "may belong to another open
tab" (FR-35). Pre-F001 entries are offered with "from an earlier version of
Paperleaf". Timestamps are shown to the user but never decide a step.

A tab that has unsaved edits of its own for the same document finishes saving
them before it recovers another entry for it; classification then runs again
(usually step 5).

### 7.6 Recovery operations and idempotency

Every operation that writes the result of a journal part follows the same
steps:

1. **Journal first.** Flush the editor into the store and make sure the part to
   apply is journaled with its exact content: an unchanged part keeps its
   `snap`; a changed part gets a new one; a recovered part is copied in a
   take-over entry (§7.4). Record `seq0 = editSeq[id]` for a body. If the
   journal cannot be written, the operation still runs with a new in-memory
   `snap`; there is then nothing to repeat after a crash, and the journal
   warning is shown (FR-36).
2. **Operation id** = the part's `snap`. Save as a new note with a title draft
   completes both parts and uses both ids.
3. **One guarded transaction** over `documents`, `versions`, `operations` (plus
   `items` for Save as a new note and title operations):
   - if a record for every id of the operation exists, write nothing and return
     the recorded outcome; if only some exist (an older attempt completed only
     the body), complete only the missing parts;
   - otherwise perform the checks and writes of the operation (table below),
     then add one record per completed part
     (`{ id: snap, part, kind, documentId, by: tabId, outcome, at }`).
4. **After commit:** adopt the outcome (§5.3). Then clean up each completed part
   with **compare-and-remove**: remove the part from the entry only if the
   entry still holds the same `snap` for it (and, for a body,
   `editSeq[id] === seq0`). If the user edited meanwhile, the part is rewritten
   with the newer content and a new `snap`, its body base set to the outcome
   revision, so the newer edits stay recoverable (FR-26). Any other part stays
   in the entry untouched. The key is deleted only when no part is left.
   Another tab's original entry is deleted or marked per §7.4.

| Operation                         | Checks and writes in the transaction                                                                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clean recovery (body)             | Stored record matches the entry's base; write the body with a new revision. A mismatch becomes conflict recovery, never an overwrite.                                                 |
| Keep my version (body)            | Stored record still equals `theirs` from the notice; add `theirs` to `versions` (reason `conflict`); write `mine` with a new revision.                                                |
| Use the other version (body)      | Stored record still equals `theirs`; add `mine` to `versions` (reason `conflict`).                                                                                                    |
| Recover title / Keep mine (title) | `renameChecked` against `expected` (Keep mine: against the title shown in the prompt); a refusal becomes a title conflict.                                                            |
| Use ‘X’ (title)                   | No document write; the record marks the draft as decided.                                                                                                                             |
| Save as a new note (body + title) | Create an item and its document with `mine` and the draft title (or the old title). The new ids are derived from the body `snap`, so even a repeat without the record finds the note. |
| Discard (either part)             | No transaction; confirmation only; then remove that part.                                                                                                                             |

Consequences:

- **Crash after commit, before cleanup** (E33): the part still exists with the
  same `snap`; step 0 finds the record and only removes the part. No second note,
  no second version row.
- **Two tabs completing the same entry** (E17): while neither has edited, both
  use the same `snap`; IndexedDB serialises the transactions; the second finds
  the record, writes nothing and adopts the same outcome (for Save as a new note
  it opens the note the first tab created).
- **Two tabs that recovered the same entry and then edit differently** (E45):
  each edit creates a new random `snap` in its own tab, so their operations have
  different ids and are checked against the stored revision like any other
  save or resolution; neither is mistaken for the other.
- **Body done, title not** (E46): completing the body adds a record for the body
  `snap` only and removes only the body part; the title part stays journaled and
  is offered until it is resolved.
- **Newer edits during the operation** (E34): compare-and-remove keeps them.

### 7.7 Pruning operation records

At startup, after classification, one transaction over `operations` deletes a
record only when both hold:

- **No reference:** no journal entry of any tab has a part with that `snap`, and
  no resolved marker names it (localStorage is read synchronously inside the
  transaction);
- **No live attempt:** the tab in `by` is confirmed closed (its lifetime lock is
  released, §11). A tab that is still open may be retrying an operation whose
  journal write failed, holding the `snap` only in memory, so its records are
  kept.

Without Web Locks no tab can be confirmed closed, so records are never pruned;
they hold only ids and revisions, a few hundred bytes each. A record removed
while its content somehow survived only weakens protection to the content
comparison (steps 3 and "stored title equals draft") and the derived ids of Save
as a new note; it never causes an overwrite. A replace restore clears the store.

## 8. Cross-tab messages

### 8.1 Protocol

Channel `paperleaf.coordination.v1`. Unknown or malformed messages are ignored
and trigger a revalidation.

```ts
type Envelope = { v: 1; from: string; seq: number; generation: string }
type CoordinationMessage = Envelope &
  (
    | { type: 'hello' } // at startup
    | { type: 'here'; open: string[] } // reply to hello: workspace tab ids open in the sender
    | { type: 'bye' } // best effort on pagehide
    | { type: 'doc-opened' | 'doc-closed'; id: string }
    | { type: 'doc-saved'; id: string; n: number; token: string }
    | { type: 'items-changed' | 'items-deleted'; ids: string[] }
    | { type: 'library-replaced' }
  )
```

No content and no titles (NFR-9). A message whose `generation` differs from the
receiver's triggers a generation check. Long id lists (merge, bulk delete) are
split so each message stays under 1 KB.

### 8.2 Handling

| Message                            | Receiver action                                                                                            |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `doc-saved`                        | If the document is loaded here and the token differs from the base, queue `revalidate([id])`; else ignore. |
| `items-changed`                    | `reloadItems(ids)`; update titles (§5.5); `pruneTabs()` after the removal rules (§9.7).                    |
| `items-deleted`                    | Removal rules (§9.7) for loaded documents; remove from the list.                                           |
| `library-replaced`                 | Check the generation; reload needed (§9.5), after the removal rules for busy documents.                    |
| `hello`                            | Reply `here`; re-query locks (§11).                                                                        |
| `here`, `doc-opened/closed`, `bye` | Update presence evidence (§11).                                                                            |

### 8.3 Missed messages

- Per-sender `seq` gaps queue `revalidate(allLoaded)`.
- `visibilitychange` to visible, `focus` and `pageshow` (persisted) queue
  `revalidate(allLoaded)` plus a generation check; coalesced to one run at a time.
- Whatever was missed, §5.1 and §5.2 refuse stale writes.

### 8.4 Fallback transport

Without `BroadcastChannel`, messages go through the localStorage key
`paperleaf.coordination.signal` (written with a nonce, then removed) and the
`storage` event. Without either, the channel is a no-op.

## 9. Applying changes from other tabs

### 9.1 Revalidation

Runs on the document store's save queue, so it never interleaves with this tab's
own save of the same document. It reads all loaded documents in one read-only
transaction (`bulkGet`):

```text
for each loaded document:
  stored = read(id)
  if !stored                          -> removal rules (§9.7): deleted
  else if matchesBase(stored, base)   -> nothing
  else if busy(id)                    -> defer until the interaction ends
  else if hasUnsavedEdits(id)         -> conflict (or adopt if the latest body is equal)
  else                                -> clean refresh (adoption)
```

`busy` and `hasUnsavedEdits` are evaluated synchronously just before acting.
"Loaded" is defined in §13.1.

### 9.2 Interactions in progress

| Interaction                                      | Reported by                                                                  | Ends (any of)                                                                                                  |
| ------------------------------------------------ | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| IME composition                                  | `DocumentEditor.vue` (`compositionstart`/`compositionend`, `view.composing`) | `compositionend`; editor blur.                                                                                 |
| Pen, pencil, highlighter, eraser or shape stroke | `InkSurface.vue` pointer down for that page or area                          | `pointerup` (committed); `pointercancel`, `lostpointercapture` (cancelled or committed as today); page hidden. |
| Lasso move or transform                          | `InkSurface.vue`                                                             | Same pointer events.                                                                                           |

- Every interaction ends on its own through browser events, and nothing in F001
  waits for anything while holding an interaction open. Deferral therefore
  cannot deadlock with resolution, deletion or reload.
- Smart Pen recognition and results are **not** interactions in progress. They
  can take seconds and wait for the user, so guarding them could hold a
  conflict or deletion indefinitely. They are validated instead (§9.6).
- While busy, the document is neither refreshed nor re-rendered from storage; a
  polite note "Changed in another tab. It will update when you finish" appears
  if the interaction lasts more than a second.
- When the interaction ends, the store re-runs §9.1 (and any pending removal,
  §9.7) for that document. An interaction that produced an edit makes the
  document dirty, so the deferred change becomes a conflict rather than
  overwriting the new stroke or text.

### 9.3 Clean refresh (in place)

- The store replaces the record, adopts the base (§5.3) and publishes
  `replaced = { id, at, reason: 'external' }`.
- **Text editor:** the same editor instance and view stay mounted. The new
  document is installed with a fresh editor state built from the same plugins
  (so undo history starts empty), the selection is clamped to the new document,
  and the scroll position is kept. The exact Tiptap/ProseMirror call is confirmed
  in T11; destroying and re-creating the editor is not allowed.
- **Page stack:** the page's strokes are replaced in its data map and the existing
  canvas redraws; `history.forget()` drops undo steps for that page (as version
  restore does today). Canvases are not re-mounted.
- A polite live-region message "Updated from another tab".

### 9.4 Conflict state

Status `conflict`; `conflicts[id] = { kind, theirs: describe(stored) }`; the
journal entry is written; `ConflictNotice` appears for the document, or for the
page inside a page stack ("Page 3 changed in another tab", with "Go to page").
Autosave stops for that document only. Edits continue and are re-journaled at
most once per second.

### 9.5 Reload needed

On `LibraryReplaced`, `NewerBuildActive`, a `library-replaced` message
confirmed by the generation check, or a generation mismatch during
revalidation: journal every document with unsaved edits and every title draft
(entries keep the old generation), stop all writes, and show the reload notice.
Busy documents are journaled at once with what the store holds, and again
when their interaction ends with its result (§9.7); writes are already
stopped. After reload, classification step 1 offers those
entries as "from before the library was replaced".

### 9.6 Smart Pen validation

- When recognition starts, `smartPenStore` records `input = { documentId,
strokeIds, digest }`, where `digest` is the fingerprint of the selected
  strokes' data (id, tool, points and transform, in id order).
- On **Convert**, the current strokes of that page with those ids are read from
  the page data shown; if any is missing or the recomputed digest differs, the
  result is rejected with "The handwriting changed after recognition. Recognize
  it again." No partial conversion happens. Today `convert()` silently ignores
  missing strokes; F001 makes it all-or-nothing.
- Convert is disabled while the page is in `conflict`, `deleted`,
  `reload-needed` or `deferred` ("Resolve the conflict first"); the result is
  kept and validated again afterwards.
- A result that arrives for a page that has been released or closed is
  discarded.
- The conversion itself is an ordinary local edit saved through §5.2, so a
  change made elsewhere after validation produces a conflict, not an overwrite.
- Only one recognition model runs at a time, as today; F001 adds no worker.

### 9.7 Removal during an interaction

Deleted forever, moved to Trash, or library replaced, found by a message or by
revalidation:

- **Not busy:** as before. Deleted: no unsaved edits → close and say why;
  unsaved edits → deleted state (Save as a new note / Discard). Trash: pending
  saves complete into the trashed document, then the tab closes. Replaced:
  reload needed.
- **Busy:** the store records `pendingRemoval[id] = 'deleted' | 'trashed' |
'replaced'`, stops writes for that document (`deleted`, `replaced`), and
  shows a notice at once ("This note was deleted in another tab. Finish what you
  are doing; your work will be kept."). The view is not closed, unmounted or
  rebuilt, and `pruneTabs()` and page release skip the document.
- **When the interaction ends:** the result (stroke committed or cancelled as
  today, composed text) is captured in the store, marked dirty and journaled at
  once; then the recorded removal is applied as in the "not busy" case. A
  deleted document's edits are offered only as Save as a new note (new ids) or
  Discard; `saveBodyChecked` refuses to re-create it (FR-3).

## 10. Conflict resolution

### 10.1 Common rules

- Single-flight per document: buttons are disabled while a resolution runs.
- Every action follows §7.6 (journal first, operation id, one guarded
  transaction, per-part compare-and-remove). The editor stays editable throughout.
- The losing version is written to `versions` (reason `conflict`, title from the
  item) in the same transaction. Pruning to 50 versions per document happens in
  that transaction and never removes the row just added.
- Any failure (quota, version write error, deleted, replaced) aborts the whole
  transaction. The conflict, or reload-needed, state stays with the reason shown,
  and the journal entry is kept.
- Resolution never waits for an interaction; the user cannot be mid-stroke or
  mid-composition while pressing a button, and a result applied while busy would
  be deferred like any external change.

### 10.2 Actions

| Action                           | After commit                                                                                                                                                                                                                |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Keep my version**              | Own commit (§5.3): base = new revision, `committedSeq = seq0`. If `editSeq` moved, the newer edits stay pending and autosave saves them on top. Announce `doc-saved`.                                                       |
| **Use the other version**        | If `editSeq` moved: cancel; the notice stays, now with the newer `mine` (the version row is a harmless extra copy). Otherwise adoption (§5.3): install `theirs` in place (§9.3, undo reset), epoch + 1, clean up the entry. |
| **Save as a new note** (deleted) | If `editSeq` moved, the newer body is saved to the new document through §5.2. Then open the new note, close the old tab and clean up.                                                                                       |
| **Discard** (deleted)            | Clean up the entry (or write a resolved marker) and close the tab.                                                                                                                                                          |

Two tabs resolving at once: IndexedDB runs the two transactions one after the
other. With different bodies, the operation ids differ; the second finds
`theirs` changed and refuses, and its notice refreshes. With the same take-over
entry, the second finds the operation record and adopts the outcome.

## 11. Presence and liveness

- **Locks held by each tab:** `paperleaf.tab.<tabId>` for its lifetime (taken
  before it writes any journal entry), and `paperleaf.open.<tabId>.<itemId>`
  for each open workspace tab (at most 12). Handwritten pages inside a notebook
  hold no lock of their own; the notebook's lock covers them.
- **Discovery:** `navigator.locks.query()` lists held locks of every live tab,
  including suspended ones and tabs that started before this one, so it does not
  depend on startup messages. It is called on startup, on becoming visible, on
  focus, on any message from an unknown tab, when this tab opens or closes a
  workspace tab, and when a death watch fires. Never on a timer.
- **Death watch:** for each other tab found, a queued
  `navigator.locks.request('paperleaf.tab.' + id, { signal }, release)`. It is
  granted only after that tab's lock is released (closed, crashed or discarded),
  which is the only evidence that counts as "confirmed closed". The callback
  releases at once, then re-runs journal classification and presence.
- **Without Web Locks:** presence comes only from `here`, `doc-opened` and
  `doc-closed` messages, as positive evidence; absence of messages never means
  closed. Journal entries are never deleted for other tabs, only marked (§7.4).
- **Indicator:** "Also open in another tab" for the active workspace tab when at
  least one other tab is known to have it open; otherwise nothing is shown.
- Correctness never reads presence (FR-38).

## 12. Document save states

![Document save states](../../docs/diagrams/document-save-states.svg)

The pure reducer in `sessionState.ts` drives the status and is unit tested.

| From               | Event                                      | To                                                     |
| ------------------ | ------------------------------------------ | ------------------------------------------------------ |
| `loading`          | record loaded                              | `clean`                                                |
| `clean`            | local edit                                 | `dirty`                                                |
| `clean`            | other tab saved, not busy                  | `refreshing` → `clean` (adoption)                      |
| `clean`/`dirty`    | other tab saved, deleted or replaced, busy | `deferred` (removal recorded if any)                   |
| `deferred`         | interaction ended without an edit          | `refreshing` → `clean`, or the recorded removal        |
| `deferred`         | interaction ended with an edit             | `conflict`, or `deleted` / `reload-needed` (journaled) |
| `dirty`            | debounce flush                             | `writing`                                              |
| `dirty`            | 5 s without commit                         | `dirty` + journaled                                    |
| `writing`          | committed, no newer edits                  | `clean`                                                |
| `writing`          | committed, newer edits                     | `dirty`                                                |
| `writing`          | snapshot withdrawn (older epoch or seq)    | `dirty` or `clean` (no write)                          |
| `writing`/`dirty`  | revision changed (bodies differ)           | `conflict` (journaled)                                 |
| `writing`/`dirty`  | revision changed (latest body equal)       | `clean` (adoption)                                     |
| `writing`          | record missing                             | `deleted` (journaled)                                  |
| `writing`          | storage error                              | `error` (journaled; Retry)                             |
| `conflict`         | resolution starts                          | `resolving`                                            |
| `resolving`        | committed or operation already recorded    | `clean`, or `dirty` if edited meanwhile                |
| `resolving`        | refused or failed                          | `conflict`                                             |
| `deleted`          | Save as a new note or Discard              | closed                                                 |
| any but `deferred` | library replaced or newer build            | `reload-needed` (journaled)                            |

## 13. Performance and resource bounds

### 13.1 Loaded documents and page virtualization

A tab coordinates only **loaded** documents:

- documents of open workspace tabs (at most 12);
- handwritten pages inside the existing page-stack window: loaded within two
  screens of the viewport, released beyond five (`InkPageStack.syncLoaded`);
- any document with unsaved, journaled, conflicting, deferred or busy state.

F001 extends today's release rule ("never drop a page whose save is pending")
to "never drop a page that is not committed and idle". Releasing a page drops
its base, counters and epoch; reloading it reads the stored record fresh, so
no revalidation is needed for unloaded pages and messages about them are
ignored. A notebook with hundreds of pages therefore costs the same as one with
a dozen: revalidation reads roughly the pages of seven screens in one
transaction, and no per-page locks are held.

### 13.2 Costs

- **Save cost:** one extra `get` of the record and of the `meta` row per save, and
  for unverified records one fingerprint. NFR-3 budget; T16 measures 10 KB, 1 MB
  and 5 MB documents. If missed, D13.
- **Resolution and recovery:** one extra keyed read of `operations`.
- **Write serialisation:** `meta` in every write scope serialises writes across
  tabs. T16 checks that autosave plus library sync stays within budget with two
  tabs.
- **Main thread:** handlers only queue work; revalidation is coalesced and limited
  to loaded documents; conflict journaling is throttled to once per second.
  Merge fingerprints run once per colliding document during an explicit restore.
- **Memory:** per loaded document a base, three counters and, while editing a
  title, the draft. No content copies; snapshots already exist today.
- **Bundle:** the coordination module is imported dynamically after the library
  loads (NFR-6). No worker is added.
- **Back/forward cache:** held locks or an open channel may make a page ineligible
  in some browsers; `pageshow` revalidation covers restored pages. T16 records the
  behaviour.

## 14. Failure handling

| Failure                                      | Handling                                                                           |
| -------------------------------------------- | ---------------------------------------------------------------------------------- |
| Quota exceeded on save, rename or resolution | Nothing written; pending kept and journaled; "Not saved: browser storage is full". |
| Journal write fails too                      | "These changes exist only in this tab" warning; `beforeunload` warns.              |
| Transaction aborted (tab closing, crash)     | Nothing written; `pagehide` journal if it ran; otherwise §6.1 of the spec applies. |
| Crash after an operation commits             | Next classification finds the operation record (§7.6); cleanup only.               |
| Connection closed by another tab's upgrade   | Today's `changed-elsewhere` path.                                                  |
| `LibraryReplaced`, `NewerBuildActive`        | Reload needed (§9.5).                                                              |
| Version write fails in a resolution or merge | Whole transaction aborted (§10.1, §5.6).                                           |
| Web Locks call rejects                       | Liveness disabled for the session; behaves as "without Web Locks".                 |
| Malformed message                            | Ignored; revalidation queued.                                                      |

## 15. Accessibility and appearance

`ConflictNotice.vue` reuses the banner pattern of `RecoveryBanner.vue` and
`StorageNotice.vue`: real buttons, wraps under 480 px, existing colour tokens in
light and dark appearance, `role="alert"` on first appearance only, and it never
takes focus from the editor. The page variant names the page and offers "Go to
page". The deletion-during-interaction notice uses the same component. The
title conflict prompt and remote-rename hint sit below the title field and are
reachable with Tab. The merge collision choice is a labelled radio group in the
existing confirmation. Refresh messages use a polite live region. Presence uses
an icon with text.

## 16. Privacy

Messages and lock names contain only ids, revision numbers, tokens and
generations. Operation records contain ids and revisions, never content. Nothing
is sent over the network; the feature works offline.

## 17. Decisions

| ID  | Decision                                                                                                                                                                                                                                                                       | Requirements                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| D1  | Correctness comes only from guarded IndexedDB transactions.                                                                                                                                                                                                                    | FR-2, FR-3, FR-5, NFR-1     |
| D2  | BroadcastChannel (or `storage` events) only hints; receivers re-read IndexedDB.                                                                                                                                                                                                | FR-12, FR-14, FR-45         |
| D3  | Web Locks for liveness and presence only, never for exclusive editing.                                                                                                                                                                                                         | FR-34, FR-35, FR-37, FR-38  |
| D4  | The library item title is authoritative; renames are compare-and-set against a fixed expected title; body saves never write titles.                                                                                                                                            | FR-39, FR-40, FR-41         |
| D5  | No automatic merge; explicit choices; the loser is written to history in the same transaction.                                                                                                                                                                                 | FR-21, FR-22                |
| D6  | Schema v4 adds only the `meta` and `operations` stores; revision fields stay unindexed in `documents`.                                                                                                                                                                         | FR-9, FR-42, FR-46          |
| D7  | `rev.at` exposes older-build writes; fingerprints only for unverified records, Smart Pen inputs and merge collisions.                                                                                                                                                          | FR-2, FR-6, NFR-3           |
| D8  | Journal per tab and document; delete only confirmed-closed owners' entries with a claim; otherwise markers; legacy key read only.                                                                                                                                              | FR-31, FR-34                |
| D9  | Interactions in progress (IME, stroke, lasso) defer external changes and removals; refreshes never re-mount editors or canvases.                                                                                                                                               | FR-15, FR-16, FR-49, NFR-11 |
| D10 | Resolutions re-check the shown revision in their transaction; an edit counter protects typing during them.                                                                                                                                                                     | FR-22, FR-23, FR-24, FR-25  |
| D11 | Every write checks the database generation.                                                                                                                                                                                                                                    | FR-10, FR-11, FR-28         |
| D12 | Presence from `locks.query()` and death watches; an unconfirmed tab is never "closed".                                                                                                                                                                                         | FR-35, FR-37                |
| D13 | An index on the revision token is added only if NFR-3 is missed, in a later schema version.                                                                                                                                                                                    | NFR-3                       |
| D14 | Recovery classification never uses timestamps; unknown bases are conflicts.                                                                                                                                                                                                    | FR-32, FR-33                |
| D15 | F001 lands on `main` only when T1–T17 are done and every acceptance criterion passes (merge gate). Met: merged with pull request #1.                                                                                                                                           | —                           |
| D16 | Recovery and resolution record the snapshot id of each completed journal part (body, title) in `operations` in the same transaction; journal first; per-part compare-and-remove; records pruned only when unreferenced and their tab is closed; markers are cleanup aids only. | FR-26, FR-33, FR-46         |
| D17 | Title drafts are journaled with a fixed expected title; remote renames never replace it.                                                                                                                                                                                       | FR-30, FR-40, FR-47         |
| D18 | Queued snapshots carry an adoption epoch; adoption withdraws older snapshots and is allowed only when the latest body is equal or archived.                                                                                                                                    | FR-4, FR-48                 |
| D19 | Smart Pen is validated by an input fingerprint instead of being an interaction guard.                                                                                                                                                                                          | FR-20                       |
| D20 | Merge restores never replace silently: keep both by default; explicit replace archives the old body; replace and merge are separate code paths.                                                                                                                                | FR-10, FR-50                |
| D21 | Coordination covers only loaded documents and reuses the page-stack window; locks per workspace tab, not per page.                                                                                                                                                             | FR-51, NFR-7, NFR-8         |

## 18. Documentation and diagrams

The table records the original design stage. The linked sources and exports
now reflect the implementation on the feature branch.

| Diagram                                    | Status in this revision                                                                                                                                                |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `system-architecture`                      | Updated: planned tab coordination and the `meta` and `operations` stores.                                                                                              |
| `database-relationships` (ERD)             | Updated: planned `meta` and `operations` stores (v4), planned `rev` on documents, `importedFrom` on items, `conflict` version reason; attachments moved to planned v5. |
| `document-editing-flow` (Flow B)           | Planned guarded save, conflict, journaling and title separation (unchanged in revision 3).                                                                             |
| `import-export-flow` (Flow G)              | Updated: planned merge collision handling and separate replace path.                                                                                                   |
| `application-initialization-flow` (Flow A) | Planned v4 upgrade, generation read, coordination start and classified recovery (unchanged in revision 3).                                                             |
| `multi-tab-coordination-flow` (Flow K)     | Updated: journal-first resolution with an operation record.                                                                                                            |
| `recovery-journal-flow` (Flow L)           | Updated: operation lookup by snapshot id, title drafts, per-part compare-and-remove.                                                                                   |
| `database-generation-flow` (Flow M)        | Updated: v4 adds `meta` and `operations`; replace clears operations.                                                                                                   |
| `document-save-states`                     | Updated: deferred covers removals; Smart Pen no longer defers.                                                                                                         |

See [architecture](../../docs/architecture.md) for the current diagram index.

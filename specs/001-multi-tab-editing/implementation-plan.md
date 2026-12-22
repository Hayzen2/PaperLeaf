# F001: Multi-tab Editing and Conflict Resolution — Implementation Plan

Status: **Complete (revision 3). Merged into `main`** (pull request
[#1](https://github.com/Hayzen2/PaperLeaf/pull/1), merge commit `53944c6`).
Requirements: [spec.md](spec.md).
Design: [design.md](design.md). No deadlines or time estimates.

## 1. Workflow

- Work was done on branch **`feat/001-multi-tab-editing`**. One commit per task
  was allowed on that branch, each with `npm run check` and `npm run build` passing.
- **Merge gate (D15, met; F001 is merged):** nothing from F001 was to be merged
  into `main` until **T1–T17 were all done** and **every mandatory acceptance criterion passed** (§4).
  Partial safeguards (for example conditional saves without the conflict
  notice, schema v4 without generation checks on every writer, or recovery
  without operation records) had to stay on the branch.
- The user approved the merge. CI runs on every push (`npm ci`,
  `npm run check`, `npm run build`); after a push, check it with `gh run list` / `gh run view`.
- Follow `AGENTS.md` and `CLAUDE.md`, including the code comment guidelines: code
  comments explain behaviour and reasons in plain English and never cite
  specification documents or requirement, task or feature IDs.
- Playwright: at most 2 workers (`playwright.config.ts` keeps `workers: 2`), one
  run at a time, only the spec files named in the task, through
  `npm run test:e2e -- <files> [--grep "<name>"]`. Never the full suite unless the
  user asks.
- Report exact commands, pass/fail counts and anything not run.

## 2. Traceability

### 2.1 Functional requirements

| FR    | Summary                                                   | Design           | Decision     | Acceptance criteria | Tasks        |
| ----- | --------------------------------------------------------- | ---------------- | ------------ | ------------------- | ------------ |
| FR-1  | Revision on every body write                              | §4.1, §5.4, §5.6 | D1, D7       | AC-3, AC-13, AC-36  | T1, T3, T4   |
| FR-2  | Guarded compare-and-write                                 | §5.1, §5.2       | D1, D7       | AC-2, AC-3          | T2, T3, T7   |
| FR-3  | No resurrection by stale writes                           | §5.2, §5.6, §9.7 | D1, D20      | AC-10, AC-35, AC-36 | T3, T7, T14  |
| FR-4  | No self-conflict                                          | §5.3             | D1, D18      | AC-3, AC-34         | T7           |
| FR-5  | Independent of messages and presence                      | §2.1, §8.3       | D1, D2       | AC-4, AC-11         | T3, T7       |
| FR-6  | Detect older-build writes                                 | §4.1, §6.2       | D7           | AC-14               | T1, T3, T10  |
| FR-7  | v4 upgrade disconnects older tabs                         | §6.2             | D6           | AC-13               | T2           |
| FR-8  | `coordinationVersion` guard                               | §4.3, §5.1       | D6           | AC-12               | T2, T10      |
| FR-9  | `meta` store and generation                               | §4.3             | D6           | AC-12               | T2           |
| FR-10 | Replace restore changes generation atomically             | §5.4             | D11, D20     | AC-11               | T4           |
| FR-11 | Every write checks the generation                         | §5.1, §9.5       | D11          | AC-11               | T2, T4, T10  |
| FR-12 | Announce after commit, no content                         | §8.1, §5.6       | D2           | AC-1, AC-36         | T9, T11, T14 |
| FR-13 | Library items refreshed (SHOULD)                          | §8.2             | D2           | AC-10, AC-24        | T14          |
| FR-14 | Revalidation on lifecycle events and gaps                 | §8.3, §9.1       | D2           | AC-4                | T9, T10      |
| FR-15 | Interactions in progress defer changes                    | §9.2             | D9           | AC-19, AC-20        | T11, T13     |
| FR-16 | Clean refresh in place                                    | §9.3             | D9           | AC-1                | T11          |
| FR-17 | Conflict state                                            | §9.4             | D5           | AC-2                | T7, T12      |
| FR-18 | Undo after refresh                                        | §9.3             | D9           | AC-23               | T11, T13     |
| FR-19 | Per-page revisions and conflicts                          | §9.3, §9.4       | D9           | AC-19, AC-22        | T13          |
| FR-20 | Smart Pen input fingerprint                               | §9.6             | D19          | AC-21               | T13          |
| FR-21 | Resolution choices                                        | §10.2            | D5           | AC-5, AC-6, AC-10   | T12, T14     |
| FR-22 | Re-check, keep loser, operation record in one transaction | §7.6, §10.1      | D5, D10, D16 | AC-5, AC-6, AC-30   | T12          |
| FR-23 | Single-flight; concurrent resolutions                     | §10.1, §10.2     | D10          | AC-7                | T12          |
| FR-24 | Edits during resolution preserved                         | §10.2            | D10          | AC-8                | T12, T14     |
| FR-25 | Failures during resolution                                | §10.1, §14       | D10          | AC-9                | T12          |
| FR-26 | Per-part compare-and-remove cleanup                       | §7.6             | D16          | AC-9, AC-32, AC-38  | T8, T12      |
| FR-27 | Deleted elsewhere                                         | §9.7, §10.2      | D5           | AC-10               | T14          |
| FR-28 | Library replaced elsewhere                                | §9.5             | D11          | AC-11               | T10          |
| FR-29 | Committed, journaled, pending states                      | §5.3, §7.1       | D8           | AC-16, AC-18        | T7           |
| FR-30 | Journal triggers incl. stuck saves and title drafts       | §7.2, §5.5       | D8, D17      | AC-16, AC-33        | T7, T8       |
| FR-31 | Journal entry format and ownership                        | §7.3             | D8           | AC-16, AC-17        | T8           |
| FR-32 | Timestamp-free classification; unknown = conflict         | §7.5             | D14          | AC-15, AC-16        | T8           |
| FR-33 | Idempotent recovery                                       | §7.5, §7.6       | D14, D16     | AC-30, AC-31        | T8, T12      |
| FR-34 | Never delete other tabs' entries without claim            | §7.4             | D8           | AC-15, AC-17, AC-26 | T8, T15      |
| FR-35 | Offer only entries of closed or unknown tabs              | §7.5, §11        | D12          | AC-16, AC-26        | T15          |
| FR-36 | Persistence failure warnings                              | §14              | —            | AC-18               | T7, T8       |
| FR-37 | Presence (SHOULD)                                         | §11              | D12          | AC-27               | T15          |
| FR-38 | Correctness independent of presence                       | §11              | D3           | AC-26               | T15          |
| FR-39 | Item title authoritative; mirror in same transaction      | §5.5             | D4           | AC-24               | T5           |
| FR-40 | Fixed expected title; rename compare-and-set              | §5.5             | D4, D17      | AC-24, AC-33        | T5, T14      |
| FR-41 | Title edits during in-flight rename                       | §5.5             | D4           | AC-25               | T5           |
| FR-42 | Additive, idempotent v4 migration                         | §4.3             | D6           | AC-12, AC-13        | T2           |
| FR-43 | Backups before and after F001                             | §5.4             | D6           | AC-13               | T4           |
| FR-44 | Single-tab behaviour unchanged (except merge)             | —                | —            | AC-28               | T7–T15       |
| FR-45 | Degraded browsers                                         | §8.4, §11        | D2, D3       | AC-4, AC-26         | T9, T15      |
| FR-46 | Recovery operation records by snapshot id                 | §4.4, §7.6, §7.7 | D6, D16      | AC-30, AC-31, AC-38 | T2, T8, T12  |
| FR-47 | Title recovery, independent of the body                   | §5.5, §7.3, §7.5 | D17          | AC-11, AC-33, AC-38 | T5, T8       |
| FR-48 | Adoption epochs for queued snapshots                      | §5.3             | D18          | AC-34               | T7           |
| FR-49 | Removal during an interaction                             | §9.7             | D9           | AC-35               | T14          |
| FR-50 | Collision-safe backup merge                               | §5.6             | D20          | AC-36               | T4, T14      |
| FR-51 | Coordination bounded to loaded documents                  | §13.1            | D21          | AC-37               | T13          |

### 2.2 Non-functional requirements

| NFR    | Summary                                     | Design        | Verified by                             | Tasks            |
| ------ | ------------------------------------------- | ------------- | --------------------------------------- | ---------------- |
| NFR-1  | Zero silent overwrites among F001 builds    | §5, §10       | AC-2, AC-3, AC-5–AC-7, AC-36            | T3, T7, T12      |
| NFR-2  | No discarded edits or titles within §6      | §7, §10       | AC-8, AC-9, AC-16, AC-18, AC-32, AC-33  | T7, T8, T12      |
| NFR-3  | Save latency budget                         | §13.2         | T16 measurement (AC-29)                 | T16              |
| NFR-4  | No work on keystrokes                       | §8, §9        | Unit tests (handlers only queue)        | T9, T11          |
| NFR-5  | Reflected within 1 s                        | §8            | AC-1                                    | T11              |
| NFR-6  | Entry chunk +4 KB gzip; no new worker       | §13.2         | AC-29                                   | T16              |
| NFR-7  | No polling; bounded locks and reads         | §11, §13.1    | AC-37; unit tests with fakes            | T7, T9, T13, T15 |
| NFR-8  | No extra content copy                       | §4.2, §13.2   | AC-37; code review in T7                | T7, T13          |
| NFR-9  | No content in messages or lock names        | §8, §16       | Unit test on serialised messages        | T9, T15          |
| NFR-10 | Accessible notices                          | §15           | Assertions in AC-2, AC-11, AC-24, AC-35 | T10, T12, T14    |
| NFR-11 | No re-mounts or layout shifts               | §9.3          | AC-1, AC-19                             | T11, T13         |
| NFR-12 | Browser support and feature detection       | §2, §11       | Unit tests; T16 manual checks           | T9, T15, T16     |
| NFR-13 | Pure, injectable logic; deterministic tests | §3, plan §5.2 | Unit test files in §5.4                 | All              |
| NFR-14 | Honest guarantees                           | spec §6       | Review of interface text (T12, T17)     | T12, T17         |

## 3. Tasks

- [x] T1 — Revision model (pure)
- [x] T2 — Schema v4, generation, operations store and guarded writes
- [x] T3 — Conditional body save
- [x] T4 — Every writer guarded; fresh revisions; replace and merge restore
- [x] T5 — Titles
- [x] T6 — Save state reducer (pure)
- [x] T7 — Store saves through the guarded path; adoption epochs
- [x] T8 — Journal v2, title drafts and recovery operations
- [x] T9 — Channel and coordinator skeleton
- [x] T10 — Revalidation, reload needed and older-build notice
- [x] T11 — Clean refresh in place and editor guards
- [x] T12 — Conflict notice and resolution
- [x] T13 — Handwritten pages, Smart Pen and large notebooks
- [x] T14 — Library items, deletion, merge and titles across tabs
- [x] T15 — Liveness, presence and journal claims
- [x] T16 — Performance, bundle and browsers
- [x] T17 — Final verification and documentation

See [verification](../../docs/verification.md) for evidence, timing results and environment limits.

Ordered by dependency. Each task lists what it changes, how it is verified, and
when it is done. "Unit" tests run in `npm run check` (Vitest). Race tests use the
helpers of §5.2, never fixed delays.

### T1 — Revision model (pure)

- **Depends on:** none.
- **Changes:** `types.ts` (`rev`, `'conflict'` status and version reason,
  `items.importedFrom`); `revision.ts` (`isVerified`, `fingerprint`,
  `matchesBase`, `describe`, `nextRevision`, error classes); History label
  "Before conflict".
- **Verify:** `tests/unit/revision.test.ts`: verified vs unverified records
  (including `rev` kept with a changed `updatedAt`); `matchesBase` for every base
  kind; `unknown` never matches; fingerprint stable for equal input and different
  for changed content or page.
- **Done when:** nothing writes `rev` yet; check and build pass.

### T2 — Schema v4, generation, operations store and guarded writes

- **Depends on:** T1.
- **Changes:** `db.version(4)` with `meta` and `operations`, upgrade and
  `populate` hooks, `SCHEMA_VERSION = 4`; `guardedWrite.ts`; `operations.ts`
  (id format, lookup, add, pruning query); reading the generation after the
  database opens; `coordinationVersion` check.
- **Verify:** `tests/unit/schemaV4.test.ts`: v3 database with data upgrades with
  only `meta` (with its row) and an empty `operations` store added, everything
  else equal; upgrade logic run twice is a no-op; an upgrade failure rolls back
  to v3; a new database gets a `meta` row (AC-12). Extend
  `tests/unit/storageSafety.test.ts`: a v3 connection receives `versionchange`
  when v4 opens (AC-13, FR-7); `guardedWrite` refuses on a different generation,
  a missing row and a higher `coordinationVersion`.
- **Done when:** existing unit tests pass unchanged.

### T3 — Conditional body save

- **Depends on:** T2.
- **Changes:** `saveBodyChecked` (design §5.2); test helpers
  `tests/unit/support/sync.ts` (`deferred`, `barrier`, plan §5.2).
- **Verify:** `tests/unit/documentRevisionSave.test.ts` (`fake-indexeddb`):
  unverified (pre-F001) record saves with an unverified base and becomes verified;
  matching base commits; mismatches commit nothing; two saves from the same base
  released together by one barrier on two connections: exactly one commits
  (AC-3); a raw connection writing like an older build (keeps `rev`, new
  `updatedAt` and content) is refused and reported as an older-build write
  (AC-14 unit); missing record → `deleted` and the record stays missing (AC-10
  unit); stored title is never changed.
- **Done when:** not yet called by the store.

### T4 — Every writer guarded; fresh revisions; replace and merge restore

- **Depends on:** T3.
- **Changes:** `createItem`, `duplicateItems`, import, sample seeding,
  `loadStarterDocument`, item changes, `deleteItemsForever`, `addVersion`
  through `guardedWrite`; `withFreshRevision`; `restoreBackup` split into
  `replaceLibrary` (clears stores including `operations`, new generation in the
  same transaction) and `mergeBackup` with collision rules, `importedFrom` and
  version deduplication (design §5.6). Repository only; the choice in Settings
  and the announcements come in T14.
- **Verify:** extend `tests/unit/documentRepository.test.ts` and add
  `tests/unit/backupRevision.test.ts`: new, duplicated, imported and restored
  documents are verified with fresh tokens; backups from before and after F001
  restore (AC-13); replace changes the generation and clears `operations`, merge
  does neither; a write with the old generation after a replace is refused
  (AC-11 unit); **merge with existing ids** (AC-36 unit): equal body skipped;
  different body adds one "(from backup)" copy by default and changes nothing
  existing; repeating the merge adds nothing; explicit replace archives the
  stored body with reason `restore` and writes `n + 1`; containers keep their
  settings; version rows are not duplicated; a document deleted forever is
  added back under its old id with a fresh revision that does not match any
  earlier base (E47).
- **Done when:** no repository writes outside `guardedWrite` (checked with a
  search in review); replace and merge share no clearing code.

### T5 — Titles

- **Depends on:** T4.
- **Changes:** `renameChecked` (equal-title repeat counts as committed); library
  store keeps `lastSeenTitle` and `titleDraft = { draft, expected }`, queues
  renames per item, never changes `expected` on remote renames; title conflict
  prompt and remote-rename hint under the title field; editor, tabs, history and
  export read item titles; body saves no longer carry titles. Title drafts are
  exposed to the journal (written in T8).
- **Verify:** `tests/unit/titles.test.ts`: rename refused when the stored title
  differs from `expected`; mirror written in the same transaction without
  touching `updatedAt` or `rev`; typing during an in-flight rename (held at the
  repository boundary by a controlled promise) does not self-conflict and stores
  the last typed title (AC-25); a remote rename while a draft exists changes
  neither `draft` nor `expected`, and the next commit is refused with Keep mine /
  Use ‘X’ (AC-33 unit part); a body save does not change titles. Regression:
  `npm run test:e2e -- tests/e2e/note-editor.spec.ts tests/e2e/library.spec.ts`.
- **Done when:** single-tab renaming behaves as before.

### T6 — Save state reducer (pure)

- **Depends on:** T1.
- **Changes:** `sessionState.ts` (design §12).
- **Verify:** `tests/unit/sessionState.test.ts`, one case per transition row,
  including `deferred` with a recorded removal, withdrawn snapshots, `resolving`
  with edits, and `reload-needed` from every state but `deferred`.

### T7 — Store saves through the guarded path; adoption epochs

- **Depends on:** T3, T5, T6.
- **Changes:** `documentStore`: bases, `editSeq`, `committedSeq`, `epoch`,
  snapshot withdrawal (design §5.3), persistence states, stuck-save timer,
  conflict/deleted/reload-needed states (status only; the notice comes in T12),
  equal-body adoption, older-build flag, `hasPending()` includes conflicts;
  status bar texts; `beforeunload` warning. Repository calls go through an
  injectable interface so tests can gate them. Until T8 the journal still uses
  today's shared key; this interim state exists only on the branch.
- **Verify:** `tests/unit/documentStoreConflict.test.ts` (Pinia +
  `fake-indexeddb`): queued saves do not self-conflict; an external write turns a
  dirty document into `conflict` with its body pending and journaled while other
  documents keep saving; equal bodies adopt silently; **stale queued snapshot**
  (AC-34): with the save queue held by a controlled promise, a snapshot queued
  before an adoption is withdrawn and never reaches the repository, and an edit
  made after the adoption saves on the adopted base without conflict; the
  stuck-save timer journals after 5 s (fake timers); quota errors show the
  storage-full text (AC-18 part). Create `tests/e2e/multi-tab.spec.ts` with
  **"pre-F001 library opens and saves"** (seeded v3 database; AC-13). Run, one
  command:
  `npm run test:e2e -- tests/e2e/multi-tab.spec.ts tests/e2e/note-editor.spec.ts tests/e2e/notebooks.spec.ts tests/e2e/workspace.spec.ts`
  (AC-28 part).
- **Done when:** single-tab behaviour is unchanged; stale saves are refused.

### T8 — Journal v2, title drafts and recovery operations

- **Depends on:** T7.
- **Changes:** `journal.ts` (bodies and title drafts, take-over copies,
  snapshot ids per part, per-part compare-and-remove, markers per snapshot),
  `recovery.ts` (classification steps 0–5 and the title table, design §7.5),
  clean recovery and title recovery through operation transactions keyed by
  snapshot id (§7.6), operation pruning at startup (§7.7; prunes nothing until
  T15 can confirm tabs closed, tested here with an injected liveness fake); `RecoveryBanner.vue` shows clean,
  conflict, deleted, replaced-library and title offers. Liveness is treated as
  unknown until T15, so no other tab's entry is deleted.
- **Verify:** `tests/unit/recoveryJournal.test.ts`: tabs never overwrite each
  other's keys; classification without timestamps; pre-F001 entries are
  conflicts and the legacy key is byte-for-byte unchanged (AC-15 unit); markers
  hide only the marked snapshot and never decide that an operation happened
  (AC-17); **interrupted clean recovery** (AC-30 part): the journal's delete is
  made to throw after the operation commits; the rerun finds the operation
  record, writes nothing and cleans up; **journal cleanup keeps newer edits**
  (AC-32): with the operation held between commit and cleanup by a controlled
  promise, an edit is made; the entry remains, rewritten with the newer body on
  the new base; **title drafts** (AC-33 unit part): each title row of the
  classification table; title recovery repeated writes nothing; **snapshot
  identity and partial completion** (AC-38): two take-over copies edited
  differently get different ids and neither is treated as done; recovering the
  body of a body-and-title entry leaves the title part journaled and offered,
  also when cleanup is made to throw between the two; pruning keeps records
  that are still referenced or whose tab is still open; a failing journal write sets the "only in
  this tab" warning (AC-18). Browser: add **"legacy recovery journal is offered
  as a conflict"** to `multi-tab.spec.ts` (AC-15), run with
  `--grep "legacy recovery"`.

### T9 — Channel and coordinator skeleton

- **Depends on:** T7.
- **Changes:** `tabIdentity.ts`, `messages.ts` (including splitting long id lists
  under 1 KB), `channel.ts` (BroadcastChannel, `storage` fallback, none; sequence
  gaps), `coordinator.ts` loaded after the library.
- **Verify:** `tests/unit/coordinationChannel.test.ts`: messages between two
  channel instances (Node `BroadcastChannel`); `storage` fallback with a fake
  event; no transport → no errors; malformed messages ignored; gap callback;
  1,000 ids are split into messages under 1 KB; serialised messages contain no
  `content` or `title` keys (NFR-9).

### T10 — Revalidation, reload needed and older-build notice

- **Depends on:** T4, T8, T9.
- **Changes:** `revalidate()` over loaded documents on the save queue (one
  `bulkGet`); generation checks on lifecycle events; reload-needed state with
  journaling of bodies and title drafts; `StorageNotice.vue` texts
  `reload-needed` and `older-build-write`.
- **Verify:** unit tests in `documentStoreConflict.test.ts`. Browser in
  `multi-tab.spec.ts`: **"backup replacement during editing asks other tabs to
  reload"** (AC-11, with and without messages in B; B also has a title draft,
  which is offered after reload) and **"older-build write is detected"** (AC-14,
  raw IndexedDB write from `page.evaluate`). Run
  `npm run test:e2e -- tests/e2e/multi-tab.spec.ts --grep "backup replacement|older-build"`.

### T11 — Clean refresh in place and editor guards

- **Depends on:** T10.
- **Changes:** clean refresh with `replaced.reason = 'external'`;
  `DocumentEditor.vue` installs new content in the existing editor with fresh
  history, clamps selection, keeps scroll; IME composition reported as an
  interaction (ends on `compositionend` or blur); announce `doc-saved`; polite
  toast.
- **Verify:** browser: **"idle tab refreshes when another tab saves"** (AC-1,
  asserts the editor DOM node is the same), **"undo after a refresh does not
  restore the old text"** (AC-23 typed), **"IME composition is not interrupted"**
  (AC-20, Chromium CDP `Input.imeSetComposition`). Run
  `npm run test:e2e -- tests/e2e/multi-tab.spec.ts --grep "refresh|IME"`.

### T12 — Conflict notice and resolution

- **Depends on:** T11.
- **Changes:** `ConflictNotice.vue`; resolution transactions with journal first,
  operation records keyed by snapshot id and per-part compare-and-remove
  (design §7.6, §10); single-flight;
  edit-counter rules; adoption for Use the other version and for outcomes found
  in `operations`.
- **Verify:** unit (`documentStoreConflict.test.ts`): editing during each
  resolution, the resolution held at the repository boundary by a controlled
  promise (AC-8); version write failing (stubbed `versions` table) aborts each
  resolution (AC-9); deleted and replaced during resolution; **interrupted
  resolution** (AC-30): for Keep my version, Use the other version and Save as a
  new note, cleanup is made to throw after commit, then the operation is
  repeated: one note, one history row per losing version, cleanup completes;
  **concurrent completion of one entry** (AC-31 unit): two stores on two
  connections take over the same entry and are released by one barrier; one
  operation record, one write, both adopt the same outcome. Browser:
  **"concurrent edits show a conflict instead of overwriting"** (AC-2),
  **"simultaneous saves commit exactly one"** (AC-3), **"conflict is detected
  with no messages"** (AC-4: init script removes `BroadcastChannel` and drops
  `storage` listeners in B), **"use the other version keeps mine in history"**
  (AC-5), **"keep my version keeps theirs in history"** (AC-6), **"concurrent
  resolution in two tabs"** (AC-7), **"failed version write keeps the
  conflict"** (AC-9: init script makes `versions` writes fail). Run
  `npm run test:e2e -- tests/e2e/multi-tab.spec.ts --grep "conflict|resolution|simultaneous|history"`.

### T13 — Handwritten pages, Smart Pen and large notebooks

- **Depends on:** T12.
- **Changes:** `InkPageStack.vue` per-page refresh with `history.forget()`;
  release rule extended to "committed and idle" (design §13.1); bases and
  counters dropped on release; messages for unloaded pages ignored; page variant
  of the notice; `InkSurface.vue` reports strokes and lasso moves and ends them
  on `pointerup`, `pointercancel`, `lostpointercapture` and page hide;
  `smartPenStore.ts` records the input fingerprint and validates it on convert
  (all-or-nothing; disabled while the page is in conflict, deleted, deferred or
  reload needed).
- **Verify:** unit `tests/unit/smartPenConversion.test.ts` (AC-21): a result is
  rejected after a recognised stroke is moved, transformed, erased, changed or
  removed, and converts when unchanged; a pending result never defers a refresh.
  Unit `tests/unit/largeNotebook.test.ts` (AC-37): a 300-page notebook with a
  12-page loading window; a spy on the repository's read functions shows that
  revalidation reads only loaded pages; a fake lock manager shows one lifetime
  lock plus one per workspace tab; releasing a page drops its state; a message
  for an unloaded page causes no read. Browser: **"active stroke is not
  interrupted by another tab"** (AC-19: `mouse.down`, `move`, A saves, wait for
  B's deferred note, `mouse.up`; same canvas node; page in conflict),
  **"handwritten pages conflict per page"** (AC-22), **"undo after a page refresh
  does not restore removed strokes"** (AC-23 ink), **"large notebook revalidates
  only loaded pages"** (AC-37: seeded 300 pages; `navigator.locks.query()`
  count; scrolling to a page changed in A shows A's strokes). Run
  `npm run test:e2e -- tests/e2e/multi-tab.spec.ts --grep "stroke|page|large notebook"`,
  then regression `npm run test:e2e -- tests/e2e/notebooks.spec.ts tests/e2e/handwriting.spec.ts`.

### T14 — Library items, deletion, merge and titles across tabs

- **Depends on:** T5, T12, T13.
- **Changes:** `reloadItems(ids)` on `items-changed`/`items-deleted`; removal
  rules including `pendingRemoval` during interactions (design §9.7); deleted
  path with Save as a new note (derived ids) and Discard; `pruneTabs()` skips
  busy and unsaved documents; remote title display rules; `StorageSection.vue`
  merge confirmation with the collision count and Keep both / Replace existing
  choice; merge announcements and self-revalidation.
- **Verify:** unit: Save as a new note with edits made meanwhile (AC-8 part);
  removal recorded while busy is applied only after the interaction ends and
  never re-creates the old id. Browser: **"deleting forever does not resurrect;
  save as a new note"** (AC-10), **"deletion during an active stroke keeps the
  stroke"** and **"deletion during IME composition keeps the text"** (AC-35;
  each waits for B's deletion notice before ending the interaction), **"merge
  restore keeps both versions of an existing document"** (AC-36: backup file
  built in the test and set with `setInputFiles`; B refreshes or conflicts),
  **"concurrent title changes"** (AC-24), **"unsaved title survives a reload and
  a remote rename"** (AC-33). Run
  `npm run test:e2e -- tests/e2e/multi-tab.spec.ts --grep "deleting|deletion|merge|title"`,
  then `npm run test:e2e -- tests/e2e/library.spec.ts`.

### T15 — Liveness, presence and journal claims

- **Depends on:** T8, T9.
- **Changes:** `liveness.ts` (design §11): tab and workspace-tab locks,
  discovery with `locks.query()`, death watches, claims; journal deletion for
  confirmed-closed owners; presence indicator.
- **Verify:** `tests/unit/liveness.test.ts` with a fake lock manager: discovery
  without any message; suspended (holding) tabs count as open; death watch fires
  once; without locks nothing is ever "closed" and no other tab's entry is
  deleted. Browser: **"recovery is offered only after the owning tab closes"**
  (AC-16), **"two tabs recover the same entry once"** (AC-31 browser: A closes
  with a journaled entry; B and C click Recover in the same `Promise.all`; one
  note body, one history row, both show the same content), **"without Web Locks
  nothing is deleted or claimed closed"** (AC-26: init script removes
  `navigator.locks` in both pages), **"presence shows a document open in another
  tab"** (AC-27, B opened before A). Run
  `npm run test:e2e -- tests/e2e/multi-tab.spec.ts --grep "recover|Web Locks|presence"`.

### T16 — Performance, bundle and browsers

- **Depends on:** T7, T13, T15.
- **Verify:** NFR-3 save timings (10 KB, 1 MB, 5 MB; verified and unverified)
  before and after; entry chunk size from `npm run build` (NFR-6); two tabs saving
  together; revalidation time for the 300-page notebook; manual checks in Firefox
  and Safari where available; back/forward cache behaviour. Record results in
  `docs/verification.md` (AC-29).
- **Done when:** budgets met, or misses recorded with the D13 follow-up.

### T17 — Final verification and documentation

- **Depends on:** T1–T16 (every implementation task).
- **Changes:** move planned diagram parts to built and re-export; update
  `docs/architecture.md`, `docs/requirements.md`, `docs/verification.md`,
  `README.md` if affected; check that code comments follow the comment
  guidelines (no requirement, task or feature IDs); check F001 in
  `docs/tasks.md` only when the merge gate holds.
- **Verify:** `npx prettier --check docs specs README.md`, `npm run check`,
  `npm run build`; then the relevant browser specs in one run with 2 workers:
  `npm run test:e2e -- tests/e2e/multi-tab.spec.ts tests/e2e/note-editor.spec.ts tests/e2e/notebooks.spec.ts tests/e2e/handwriting.spec.ts tests/e2e/workspace.spec.ts tests/e2e/library.spec.ts`
  (AC-28). The full suite runs only if the user asks. Report every acceptance
  criterion with its result.

### Dependency overview

```text
T1 ─┬─ T2 ── T3 ── T4 ── T5 ─┐
    └─ T6 ───────────────────┴─ T7 ─┬─ T8 ─┬─ T10 ── T11 ── T12 ── T13 ── T14
                                    └─ T9 ─┤                         │
                                           └──────── T15 ────────── T16
T17 depends on T1–T16.
```

T14 also depends on T5; T16 also depends on T7.

## 4. Acceptance criteria

AC-1 to AC-38 are defined in [spec.md §10](spec.md#10-acceptance-criteria).

- **Mandatory:** every criterion except AC-27 (presence, which verifies the
  SHOULD requirement FR-37). The parts of AC-10 and AC-24 that check library
  refreshes verify FR-13 (SHOULD) and may carry a recorded reason instead.
- **Merge gate (met):** T1–T17 done, every mandatory criterion passing, SHOULD
  criteria passing or recorded with a reason, T16 recorded, and the shared
  definition of done in `docs/tasks.md` holding.

## 5. Testing strategy

### 5.1 Layers

| Layer               | Tool                               | Covers                                                                                                               |
| ------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Pure logic          | Vitest                             | Revisions, fingerprints, reducer, message validation, journal classification, liveness.                              |
| Storage             | Vitest + `fake-indexeddb`          | Migration, guarded writes, conditional saves, operation records, merge collisions, concurrency with two connections. |
| Stores              | Vitest + Pinia + `fake-indexeddb`  | Save queue and epochs, conflict, resolution, recovery, edits during operations, failures, titles, large notebooks.   |
| Browser, two tabs   | Playwright, one context, two pages | Real IndexedDB, BroadcastChannel, `storage` events, Web Locks; UI and accessibility.                                 |
| Regression, one tab | Existing Playwright specs          | `note-editor`, `notebooks`, `handwriting`, `workspace`, `library`.                                                   |
| Measurement         | Build output, traces, manual       | NFR-3, NFR-6, other browsers.                                                                                        |

### 5.2 Deterministic races

No test waits for a fixed time to make a race happen.

- **Helpers** in `tests/unit/support/sync.ts`: `deferred()` (a promise with
  `resolve`/`reject` exposed) and `barrier(n)` (resolves when `n` parties
  arrive).
- **Gates at the repository boundary.** Stores receive repository functions
  through an injectable interface. Tests wrap them with gates **before** the
  transaction starts (to line two tabs up on one barrier) and **after** it has
  committed but before the result returns (to model "committed, cleanup not
  done yet", or to make edits while an operation is in flight). Nothing awaits a
  test promise inside an IndexedDB transaction, because that would make the
  transaction commit early.
- **Crash after commit.** The journal interface's delete is made to throw (unit)
  or `localStorage.removeItem` for journal keys is made a no-op by an init
  script before the page is closed (browser). The next attempt must find the
  operation record.
- **Two tabs in unit tests** are two Pinia stores with two Dexie connections to
  the same `fake-indexeddb` database.
- **Browser races** start both actions in one `Promise.all` and assert
  order-independent outcomes (exactly one commit, one note, one history row).
  Waiting uses visible state (`expect(...)` on status text, notices, content).
- **Interactions** are held open by the test itself (`mouse.down` without
  `mouse.up`; an IME composition not yet committed), and the test waits for the
  visible deferred or deletion notice before ending them.
- **Timers** (stuck saves) use Vitest fake timers.

### 5.3 Multi-tab Playwright spec

File: `tests/e2e/multi-tab.spec.ts` (created in T7, extended through T15).

- **Two tabs** are two pages in one context. Each test has its own context, so
  tests are isolated and may run in parallel on the 2 workers (at most six pages
  at once, for the three-page recovery test).
- **Simultaneous saves (AC-3):** both pages are made dirty, then both flushes are
  triggered together with `Promise.all` over `page.evaluate` calls that set
  `document.visibilityState` to `hidden` and dispatch `visibilitychange` (the
  existing hidden-page handler flushes every pending save). The assertion is
  order-independent: exactly one page is "Saved" and the other shows the conflict
  notice.
- **Fault injection** happens only through `page.addInitScript` before
  navigation, never through application hooks. A fault that must stop before a
  reload is switched off with a `sessionStorage` flag that the init script reads:
  - remove `window.BroadcastChannel`; drop `storage` listeners by wrapping
    `window.addEventListener` (AC-4, AC-11);
  - remove `navigator.locks` (AC-26);
  - make `documents` or `items` writes fail in one page so edits or title drafts
    stay journaled (AC-16, AC-33);
  - make `versions` writes fail (AC-9);
  - seed a v3 database, a pre-F001 journal or a 300-page notebook (AC-13, AC-15,
    AC-37).
- **Older-build writes (AC-14):** `page.evaluate` writes the record through raw
  IndexedDB exactly as an older build would (keep `rev`, new `updatedAt`).
- **Interactions:** pen strokes with `page.mouse.down/move/up` (AC-19, AC-35); IME
  with a CDP session `Input.imeSetComposition` and `Input.insertText` (Chromium
  only; AC-20, AC-35).
- **Hidden tabs:** override `document.visibilityState` and dispatch
  `visibilitychange`; `page.bringToFront()`.
- **Closing a tab:** `page.close({ runBeforeUnload: false })`.

| Test name                                                   | AC    | Task |
| ----------------------------------------------------------- | ----- | ---- |
| pre-F001 library opens and saves                            | AC-13 | T7   |
| legacy recovery journal is offered as a conflict            | AC-15 | T8   |
| backup replacement during editing asks other tabs to reload | AC-11 | T10  |
| older-build write is detected                               | AC-14 | T10  |
| idle tab refreshes when another tab saves                   | AC-1  | T11  |
| undo after a refresh does not restore the old text          | AC-23 | T11  |
| IME composition is not interrupted                          | AC-20 | T11  |
| concurrent edits show a conflict instead of overwriting     | AC-2  | T12  |
| simultaneous saves commit exactly one                       | AC-3  | T12  |
| conflict is detected with no messages                       | AC-4  | T12  |
| use the other version keeps mine in history                 | AC-5  | T12  |
| keep my version keeps theirs in history                     | AC-6  | T12  |
| concurrent resolution in two tabs                           | AC-7  | T12  |
| failed version write keeps the conflict                     | AC-9  | T12  |
| active stroke is not interrupted by another tab             | AC-19 | T13  |
| handwritten pages conflict per page                         | AC-22 | T13  |
| undo after a page refresh does not restore removed strokes  | AC-23 | T13  |
| large notebook revalidates only loaded pages                | AC-37 | T13  |
| deleting forever does not resurrect; save as a new note     | AC-10 | T14  |
| deletion during an active stroke keeps the stroke           | AC-35 | T14  |
| deletion during IME composition keeps the text              | AC-35 | T14  |
| merge restore keeps both versions of an existing document   | AC-36 | T14  |
| concurrent title changes                                    | AC-24 | T14  |
| unsaved title survives a reload and a remote rename         | AC-33 | T14  |
| recovery is offered only after the owning tab closes        | AC-16 | T15  |
| two tabs recover the same entry once                        | AC-31 | T15  |
| without Web Locks nothing is deleted or claimed closed      | AC-26 | T15  |
| presence shows a document open in another tab               | AC-27 | T15  |

### 5.4 Unit test files

| File                                                                                | Tasks             | AC                                              |
| ----------------------------------------------------------------------------------- | ----------------- | ----------------------------------------------- |
| `tests/unit/support/sync.ts` (helpers, no tests)                                    | T3                | —                                               |
| `tests/unit/revision.test.ts`                                                       | T1                | —                                               |
| `tests/unit/schemaV4.test.ts`                                                       | T2                | AC-12                                           |
| `tests/unit/storageSafety.test.ts` (extended)                                       | T2                | AC-13                                           |
| `tests/unit/documentRevisionSave.test.ts`                                           | T3                | AC-3, AC-10, AC-14                              |
| `tests/unit/documentRepository.test.ts` (ext.), `tests/unit/backupRevision.test.ts` | T4                | AC-11, AC-13, AC-36                             |
| `tests/unit/titles.test.ts`                                                         | T5                | AC-24, AC-25, AC-33                             |
| `tests/unit/sessionState.test.ts`                                                   | T6                | —                                               |
| `tests/unit/documentStoreConflict.test.ts`                                          | T7, T10, T12, T14 | AC-2, AC-8, AC-9, AC-18, AC-30, AC-31, AC-34    |
| `tests/unit/recoveryJournal.test.ts`                                                | T8                | AC-15, AC-17, AC-18, AC-30, AC-32, AC-33, AC-38 |
| `tests/unit/coordinationChannel.test.ts`                                            | T9                | —                                               |
| `tests/unit/smartPenConversion.test.ts`                                             | T13               | AC-21                                           |
| `tests/unit/largeNotebook.test.ts`                                                  | T13               | AC-37                                           |
| `tests/unit/liveness.test.ts`                                                       | T15               | AC-26, AC-27                                    |

### 5.5 Edge cases and where they are tested

| Edge case (spec §9)                      | Unit                                   | Browser                                 |
| ---------------------------------------- | -------------------------------------- | --------------------------------------- |
| E1 idle tab refresh                      | documentStoreConflict                  | idle tab refreshes…                     |
| E2 both edit                             | documentStoreConflict                  | concurrent edits…                       |
| E3 simultaneous commits                  | documentRevisionSave                   | simultaneous saves…                     |
| E4 no messages                           | documentStoreConflict                  | conflict is detected with no messages   |
| E5 concurrent resolution                 | documentStoreConflict                  | concurrent resolution…                  |
| E6 editing during resolution             | documentStoreConflict                  | —                                       |
| E7 version write fails                   | documentStoreConflict                  | failed version write…                   |
| E8 deleted or replaced during resolution | documentStoreConflict                  | —                                       |
| E9 deleted forever with edits            | documentStoreConflict                  | deleting forever…                       |
| E10 Trash with edits                     | documentStoreConflict                  | — (manual in T14)                       |
| E11, E12 replace restore                 | backupRevision                         | backup replacement…                     |
| E13 crash with pending edits             | — (documented limit)                   | —                                       |
| E14 closed before journal cleanup        | recoveryJournal                        | —                                       |
| E15 owner alive                          | liveness, recoveryJournal              | recovery is offered only after…         |
| E16 pre-F001 journal                     | recoveryJournal                        | legacy recovery journal…                |
| E17 two tabs recover one entry           | documentStoreConflict, liveness        | two tabs recover the same entry once    |
| E18 older-build write                    | documentRevisionSave                   | older-build write is detected           |
| E19 older-build restore                  | backupRevision (documented limit)      | —                                       |
| E20 active stroke                        | —                                      | active stroke…                          |
| E21 IME                                  | sessionState                           | IME composition…                        |
| E22 Smart Pen result during a refresh    | smartPenConversion                     | —                                       |
| E23 per-page                             | —                                      | handwritten pages conflict per page     |
| E24–E26 titles                           | titles                                 | concurrent title changes                |
| E27 no Web Locks                         | liveness                               | without Web Locks…                      |
| E28 suspended tab                        | liveness                               | —                                       |
| E29 back/forward cache                   | documentStoreConflict                  | — (manual in T16)                       |
| E30 quota and journal fail               | recoveryJournal                        | —                                       |
| E31 newer coordination version           | storageSafety                          | —                                       |
| E32 same document twice in one tab       | documentStoreConflict                  | —                                       |
| E33 crash after commit, before cleanup   | recoveryJournal, documentStoreConflict | —                                       |
| E34 edits during a recovery              | recoveryJournal                        | —                                       |
| E35 unsaved title on reload or failure   | recoveryJournal                        | unsaved title survives…                 |
| E36 remote rename while editing a title  | titles                                 | unsaved title survives…                 |
| E37 stale queued snapshot                | documentStoreConflict                  | —                                       |
| E38, E39 deletion while busy             | documentStoreConflict                  | deletion during an active stroke / IME… |
| E40 Trash or replace while busy          | documentStoreConflict, sessionState    | — (manual in T14)                       |
| E41, E42 merge collisions and repeats    | backupRevision                         | merge restore keeps both…               |
| E43 Smart Pen strokes changed            | smartPenConversion                     | —                                       |
| E44 large handwritten notebook           | largeNotebook                          | large notebook revalidates…             |
| E45 take-over copies edited differently  | recoveryJournal                        | —                                       |
| E46 body recovered, title pending        | recoveryJournal                        | —                                       |
| E47 merge restores a deleted document    | backupRevision                         | merge restore keeps both…               |

### 5.6 Not covered automatically

- Real crashes and power loss (spec §6.1 states the limit); page close and
  failing cleanup stand in.
- Firefox and Safari (Playwright here runs Chromium); manual in T16.
- A real older Paperleaf build running beside F001; simulated with raw IndexedDB
  writes and a raw `versionchange`.
- Real Smart Pen recognition (no engine is bundled); results are injected in
  preview mode.

## 6. Risks

| Risk                                                           | Mitigation                                                                                |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Extra reads per save slow down large documents                 | Measured in T16; D13 after F010.                                                          |
| Serialising all writes through `meta` causes contention        | Writes are short; T16 measures two tabs saving together.                                  |
| Replacing editor state in place has plugin side effects        | Confirmed in T11 against the editor specs; undo and spelling tested.                      |
| Interaction guards defer refreshes or removals for a long time | Guards end on browser events only; a note explains the wait; a deferral never loses data. |
| Operation records accumulate                                   | Pruned at startup when no journal entry refers to them (design §7.7).                     |
| Merge copies surprise users                                    | Confirmation states the count and offers explicit Replace; copies are labelled.           |
| Users find conflict choices confusing                          | Plain wording; every choice reversible through History; Q1 and Q2 in the spec.            |
| Older builds from a stale service-worker cache keep writing    | Detected where possible; documented; F008 update prompt is the fix.                       |

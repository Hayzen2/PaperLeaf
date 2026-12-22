# F001: Multi-tab Editing and Conflict Resolution — Specification

Status: **Complete (revision 3). Merged into `main`** (pull request
[#1](https://github.com/Hayzen2/PaperLeaf/pull/1), merge commit `53944c6`).
The baseline descriptions
below refer to the preceding build. See [verification](../../docs/verification.md)
for measured limits and the performance follow-up. Backlog entry:
[docs/tasks.md](../../docs/tasks.md) (F001). Companion documents:
[design.md](design.md) (how) and [implementation-plan.md](implementation-plan.md)
(task order, tests, traceability).

Revision 3 keeps the architecture and numbering of revision 2. FR-1 to FR-45,
AC-1 to AC-29 and E1 to E32 keep their numbers (some texts were corrected);
new items start at FR-46, AC-30 and E33. It adds durable recovery operation
records, recoverable title drafts, adoption epochs for queued saves, rules for
deletion during an interaction, safe backup merging, Smart Pen input
validation and resource bounds for large handwritten notes.

## 1. Overview

Every Paperleaf tab or window of one browser profile opens the same IndexedDB
database (`paperleaf`). Today each tab keeps its own copy of the documents it has
open and saves it with an unconditional `put`, so the tab that saves last
silently replaces another tab's work.

F001 lets a tab save a document only on top of the revision it last read. When
another tab changed the document, the tab either refreshes (no unsaved edits, no
interaction in progress) or stops autosaving that document and asks the user
how to resolve the conflict. Neither version is lost.

Already built and unchanged: coordination of schema upgrades between tabs
(C001: `StorageNotice.vue`, the `versionchange`/`blocked` handlers in `db.ts`).

### 1.1 Problems in the current implementation

| #   | Problem (today)                                                                                                                                                                                                                                    | Where                                                          |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| P1  | Saves are unconditional (`db.documents.put`). The last tab to save wins and nobody is told.                                                                                                                                                        | `documentRepository.saveDocument`, `documentStore.flush`       |
| P2  | A body save writes the whole record, including `title`, so a stale tab reverts a rename. `documents.title` and `items.title` can disagree.                                                                                                         | `documentStore.update`/`flush`, `libraryRepository.patchItems` |
| P3  | A tab whose document was deleted forever elsewhere re-creates it on its next autosave (`put` upserts).                                                                                                                                             | `saveDocument`                                                 |
| P4  | An idle tab keeps showing old content after another tab saves; its next edit is based on that content.                                                                                                                                             | `documentStore.open` caches records                            |
| P5  | The recovery journal is one localStorage key shared by all tabs. Tabs overwrite and delete each other's entries. Recovery is chosen by comparing timestamps, so a new tab can "recover" edits a live tab is still saving and overwrite newer work. | `documentStore.writeRecovery`/`checkRecovery`                  |
| P6  | The handwritten page stack caches strokes and keeps its own undo history; neither learns about changes from another tab.                                                                                                                           | `InkPageStack.vue`, `inkHistory.ts`                            |
| P7  | Library metadata changed in one tab (rename, Trash, delete) is not seen by other tabs.                                                                                                                                                             | `libraryStore` (in-memory list)                                |
| P8  | Restoring a backup in replace mode clears the database while other tabs keep saving into it from their old in-memory state.                                                                                                                        | `exportService.restoreBackup`                                  |
| P9  | Restoring a backup in merge mode (the default) `bulkPut`s backup documents over existing documents with the same id, silently replacing current content.                                                                                           | `exportService.restoreBackup`, `StorageSection.vue`            |
| P10 | A title typed in the last 400 ms before a crash or reload is lost; titles are never journaled.                                                                                                                                                     | `DocumentEditor.vue` (`onTitle`)                               |

## 2. Goals and non-goals

### Goals

- Among tabs running an F001 build, no save silently replaces a revision the
  saving tab has not seen.
- Unsaved edits, including title drafts, survive conflicts and storage failures
  within the limits stated in §6.
- Users learn promptly and in plain language that another tab changed their
  document, and every choice they are offered is reversible through version
  history.
- Recovery and conflict resolution are idempotent: repeating them after a crash
  never duplicates notes or history entries.
- Autosave, version history, recovery, handwritten pages, Smart Pen, backup and
  export keep working as today in the single-tab case.
- Existing databases and backups keep working, through an additive schema
  migration (v3 to v4).

### Non-goals

- Real-time collaboration, shared cursors, operational transforms or CRDTs.
- Automatic merging of different edits to the same text, ink page or title.
- Synchronisation between devices, browser profiles or browsers. No backend or
  external service is added.
- Synchronising workspace layout, open tabs, settings or other localStorage
  preferences across tabs.
- A fully live library tree across tabs: F001 refreshes only the items needed to
  keep open documents and titles correct (FR-13).
- Enforcing revision checks in builds older than F001. Their writes are detected
  where possible (FR-6) but cannot be prevented (§6.3).
- Guarantees against abrupt browser or OS termination, storage eviction or a
  full disk beyond those in §6.

## 3. Definitions

| Term                            | Meaning                                                                                                                                                                                                                                  |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tab                             | One loaded Paperleaf page (browser tab, window or installed app window). Each load gets a random **tab id**, kept only in memory, so a duplicated or reloaded tab is a new tab.                                                          |
| F001 build                      | A Paperleaf build that implements this specification. **Older build**: any build before it.                                                                                                                                              |
| Document                        | A `documents` record: note, chapter, typed page or handwritten page. Each handwritten page is its own document.                                                                                                                          |
| Loaded document                 | A document whose record this tab holds in memory: documents of open workspace tabs, handwritten pages inside the page-stack loading window, and any document with unsaved or conflicting edits.                                          |
| Body                            | The parts of a document covered by revisions: `content` and `page`. Titles are not part of the body (FR-39).                                                                                                                             |
| Revision                        | `rev = { n, token, at }` on a document: a counter, a unique token, and the `updatedAt` value written with it.                                                                                                                            |
| Verified / unverified record    | Verified: `rev.at` equals `updatedAt`, so the body was last written by an F001 build. Unverified: no `rev`, or `rev.at` differs (saved before F001, or last written by an older build).                                                  |
| Base                            | What a tab knows about the revision its edits start from: **verified** (a token), **unverified** (a content fingerprint) or, only for pre-F001 journal entries, **unknown**.                                                             |
| Own commit / adopted revision   | A revision this tab wrote itself / a revision written elsewhere that this tab took over (refresh, Use the other version, recovery, equal-body adoption).                                                                                 |
| Adoption epoch                  | A per-document counter in the tab that increases whenever it adopts a revision. Own commits do not change it.                                                                                                                            |
| Database generation             | A random identifier in the `meta` store (schema v4). It changes only when the whole library is replaced from a backup.                                                                                                                   |
| Recovery operation              | A recovery or conflict resolution identified durably by the **snapshot id** of the journal part it completes (a random id naming one exact body or title draft), recorded in the `operations` store (schema v4) in the same transaction. |
| Title draft                     | Title text typed in this tab but not yet committed, together with its **expected title**: the item title when editing started.                                                                                                           |
| Stale tab                       | A tab whose base for a loaded document differs from storage, or whose generation differs from the stored one.                                                                                                                            |
| Conflict                        | A stale document that also has unsaved edits in this tab.                                                                                                                                                                                |
| Interaction in progress         | Input held by the user that ends on its own: IME composition, a pointer-held pen, pencil, highlighter, eraser or shape stroke, or a pointer-held lasso move or transform.                                                                |
| Committed / journaled / pending | An edit stored in IndexedDB / copied to the recovery journal but not committed / held only in this tab's memory.                                                                                                                         |
| Confirmed closed                | A tab whose lifetime lock has been released (Web Locks). Without that evidence a tab is **unconfirmed**, never "closed".                                                                                                                 |

## 4. User stories

- **US-1** With Paperleaf open in two windows, when I edit a note in one, the
  other shows my latest text without my doing anything.
- **US-2** If I accidentally edit the same note in two tabs, I am told before
  anything is overwritten and can keep either version; the other stays in
  version history.
- **US-3** While I am drawing a stroke or composing text with an input method,
  nothing from another tab interrupts, closes or rebuilds what I am working on.
- **US-4** If a tab crashes or the browser is closed mid-save, I am offered my
  unsaved edits and title, they are never applied on top of newer work without
  asking, and recovering twice never creates duplicates.
- **US-5** If I restore a backup in one tab, other tabs stop writing into the
  restored library and ask me to reload, keeping their unsaved edits.
- **US-6** If I merge a backup, nothing already in my library is replaced unless
  I choose so, and replaced content stays in history.
- **US-7** If I rename a document in two tabs at once, neither rename is silently
  lost, and the library and the editor always show the same title.
- **US-8** After upgrading Paperleaf, my library opens without loss, and a tab
  still running the old version is asked to reload.

## 5. Functional requirements

**MUST** requirements are required for F001 to be checked in `docs/tasks.md`.
**SHOULD** requirements are expected unless a recorded technical reason
prevents them.

### 5.1 Revisions and safe saves

- **FR-1 (MUST)** Every body write by an F001 build sets `rev = { n: previous + 1,
token: new unique token, at: updatedAt }` in the same IndexedDB transaction.
  This covers autosave, version restore, recovery, conflict resolution, Smart Pen
  conversion, handwritten page edits, duplicate, import, sample seeding and
  backup restore (merge and replace).
- **FR-2 (MUST)** A body save commits only if, inside one `readwrite`
  transaction, the database generation equals the tab's generation and the
  stored record still matches the tab's base: a verified record with the same
  token for a verified base, or an unverified record with the same content
  fingerprint for an unverified base. Otherwise nothing is written.
- **FR-3 (MUST)** A save of a document that no longer exists fails as "deleted"
  and writes nothing. No save, conflict resolution or recovery re-creates a
  deleted document under its old id; unsaved work from a deleted document is
  kept only through Save as a new note (new ids). This rule is about stale
  writes from open tabs. An explicit backup restore (merge or replace) may add a
  document under the id it has in the backup, because the user chose to restore
  it; tabs that still hold the deleted document see a revision they never read
  and get a conflict, never an overwrite (FR-50).
- **FR-4 (MUST)** A queued save uses the revision produced by this tab's
  previous successful save of that document only if the snapshot was taken after
  that save's snapshot and in the same adoption epoch, so a tab never conflicts
  with itself.
- **FR-5 (MUST)** FR-2 and FR-3 alone prevent stale overwrites. They must not
  depend on messages, presence detection or timers.
- **FR-48 (MUST)** Each queued snapshot records the adoption epoch it was taken
  in. When the tab adopts a revision, every queued snapshot of that document from
  an earlier epoch is withdrawn, never written. Withdrawn snapshots are older
  states of the tab's latest body, so adoption is allowed only when that latest
  body has no unsaved edits, equals the adopted body, or is written to version
  history in the adopting transaction (or was written there by the recorded
  operation the tab is completing, FR-46); otherwise the document enters conflict
  instead. Local edits made after the adoption form new snapshots in
  the new epoch and save normally.

### 5.2 Older builds and compatibility safeguards

- **FR-6 (MUST)** When an F001 build reads an unverified record whose `rev`
  exists (an older build wrote it after an F001 build), it treats the record as
  changed by another writer: tabs with unsaved edits enter conflict, clean tabs
  refresh, and a one-time notice says a tab running an older Paperleaf changed
  the document and suggests reloading other Paperleaf tabs.
- **FR-7 (MUST)** The v4 schema upgrade makes every open older tab with a
  database connection lose it, so those tabs cannot write until they reload.
  Tabs of builds from C001 onwards show their existing reload notice and journal
  unsaved edits first.
- **FR-8 (MUST)** The `meta` store holds `coordinationVersion`. A tab that finds
  a higher value than it supports stops writing, journals unsaved edits and
  shows the existing "newer version" reload notice.

### 5.3 Database generation and backup restore

- **FR-9 (MUST)** Schema v4 adds a `meta` store with a database generation,
  created by the upgrade if absent.
- **FR-10 (MUST)** Restoring a backup in replace mode clears the stores, writes
  the backup and stores a new generation in one transaction. Merge restores keep
  the generation and follow FR-50.
- **FR-11 (MUST)** Every write transaction of an F001 build (document bodies,
  versions, library items, titles, restores, imports, recovery operations)
  checks the generation first. On a mismatch it writes nothing and the tab
  enters the **reload needed** state: all unsaved edits and title drafts are
  journaled, autosave stops, and a reload notice is shown. Queued saves fail the
  same way.
- **FR-50 (MUST) Backup merge.** A merge restore never silently replaces existing
  content:
  - a backup document whose id does not exist is added;
  - a backup document whose body equals the stored body is skipped;
  - a backup document whose body differs is, by default, added as a copy with a
    new id next to the original ("Title (from backup)"); merging the same backup
    again adds no further copy;
  - only if the user explicitly chooses "Replace existing documents with the
    backup's versions" before the restore is the stored body replaced, and the
    replaced body is written to version history (reason `restore`) in the same
    transaction;
  - existing containers (notebooks, folders) keep their settings; backup
    children are merged into them;
  - backup versions are added once, never duplicated by a repeated merge;
  - the confirmation states how many documents collide and what will happen.
    After commit the restoring tab announces every replaced document's revision
    and every added item. Other tabs revalidate the bodies of affected loaded
    documents (refresh or conflict) and reload affected items.

### 5.4 Notification and revalidation

- **FR-12 (MUST)** After committing a write, a tab announces it to other tabs
  (document ids, revision numbers and tokens, or item ids, or "library
  replaced"), never content or titles. Receivers re-read IndexedDB rather than
  trusting the message.
- **FR-13 (SHOULD)** When another tab renames, moves to Trash, restores, merges or
  deletes items, this tab reloads those items, updates displayed titles (except
  title drafts, FR-40) and closes tabs of documents that are no longer visible,
  after FR-27 and FR-49.
- **FR-14 (MUST)** A tab revalidates its loaded documents and the generation when
  it becomes visible, regains focus, is restored from the back/forward cache, or
  detects a gap in another tab's message sequence.
- **FR-51 (MUST) Bounded scope.** Revalidation, bases and presence cover only
  loaded documents. Handwritten pages follow the existing page-stack window:
  loaded within two screens of the viewport, released beyond five, and never
  released while they have unsaved, journaled or conflicting edits. A page
  loaded later is read fresh from IndexedDB. Messages about documents that are
  not loaded are ignored.

### 5.5 Applying changes from other tabs

- **FR-15 (MUST) Interactions in progress.** While an interaction is in progress
  in a document, changes from other tabs (refresh, deletion, Trash, library
  replacement, resolution results) are not applied to it and its view is not
  closed or rebuilt. They are applied when the interaction ends. Interactions
  end on their own (`pointerup`, `pointercancel`, `lostpointercapture`,
  `compositionend`, blur), so deferral cannot deadlock with conflict
  resolution.
- **FR-16 (MUST) Clean refresh.** A document with no unsaved edits and no
  interaction in progress loads the new revision in place: the text editor and
  the canvases are updated, not destroyed or re-mounted; the caret and scroll
  position are kept as closely as possible; a polite status message ("Updated
  from another tab") is announced.
- **FR-17 (MUST) Conflict state.** A stale document with unsaved edits (unless the
  stored body equals this tab's body, in which case the tab adopts the stored
  revision silently):
  - stops autosaving (other documents keep saving);
  - journals the unsaved edits at once;
  - shows a conflict notice in the document area (not a modal) and the status
    "Not saved: changed in another tab";
  - stays editable; further edits stay journaled;
  - makes closing the tab warn through `beforeunload`.
- **FR-18 (MUST) Undo.** After a clean refresh or "Use the other version", undo
  in that document cannot bring back content from before the change. Undo after
  "Keep my version" keeps working.
- **FR-19 (MUST) Handwritten pages.** Revisions, refreshes and conflicts apply to
  each handwritten page separately. A conflict on one page does not stop
  autosave, undo or drawing on other pages of the same note.
- **FR-20 (MUST) Smart Pen.** When recognition starts, the tab records its input:
  the page, the stroke ids and a fingerprint of those strokes' data. A result is
  converted only if the strokes currently on the page still have exactly that
  fingerprint; if any was moved, transformed, erased, changed or removed, the
  result is rejected with "The handwriting changed after recognition. Recognize
  it again." Pending recognition never defers refreshes and never blocks
  resolution, deletion or reload; those simply make the result stale.
- **FR-49 (MUST) Deletion during an interaction.** If the document is deleted
  forever, moved to Trash, or the library is replaced while an interaction is in
  progress, the view stays open and unchanged until the interaction ends, and a
  notice says what happened. When it ends, the result is captured in memory and
  the journal, then: deleted → FR-27 (Save as a new note or Discard; never
  re-created under the old id); Trash → the pending save completes into the
  trashed document, then the tab closes; library replaced → FR-11.

### 5.6 Conflict resolution

- **FR-21 (MUST)** The conflict notice offers **Use the other version** and **Keep
  my version** (with confirmation). When the document was deleted elsewhere, it
  offers **Save as a new note** and **Discard** (with confirmation) instead.
- **FR-22 (MUST)** Each resolution is one transaction that re-checks the
  generation and the recovery operation record (FR-46). Keep my version and Use
  the other version also re-check that the stored revision is still the one shown
  in the notice and write the losing version to version history (reason
  `conflict`) together with the winner. Save as a new note creates the item and
  its document together. If anything fails, nothing is written.
- **FR-23 (MUST)** Resolution actions are single-flight per document in a tab
  (buttons disabled while one runs). If another tab changes or resolves the
  document first, the transaction refuses and the notice shows the newer
  revision.
- **FR-24 (MUST)** Edits made while a resolution runs are never lost: after "Keep
  my version" or "Save as a new note" they are saved on top of the result; "Use
  the other version" is cancelled and the notice stays, because the user kept
  editing their version.
- **FR-25 (MUST)** If the document is deleted elsewhere, a version-history write
  fails, storage is full, or the library was replaced while a resolution runs,
  the resolution writes nothing, the conflict (or reload needed) state stays, the
  journal entry is kept, and the reason is shown.
- **FR-26 (MUST)** The body and the title draft of a journal entry are
  separate parts, completed and removed separately. A part is removed only after
  the transaction that completes it has committed, and only if the entry still
  holds the same snapshot of that part. If newer edits were journaled
  meanwhile, the part is kept and rewritten with the new base. Completing one
  part never removes or marks the other; the entry is deleted only when no
  part is left.
- **FR-46 (MUST) Recovery operations.** Clean recovery, conflict recovery, Keep my
  version, Use the other version, Save as a new note and title recovery each
  carry as operation id the snapshot id of every journal part they complete. A
  snapshot id is created whenever a part's content or base changes and is never
  reused for different content; a tab that takes over another tab's entry keeps
  the snapshot ids until it edits a part, which then gets a new id in that tab
  only. The transaction that applies the operation first looks the ids up in the
  `operations` store: parts already recorded are not written again and their
  recorded outcome is returned (for example the id of the note already
  created); the remaining parts are applied and recorded in the same
  transaction. A crash between commit and journal cleanup, or two tabs
  completing the same unchanged snapshot, therefore produce one result, while
  two tabs that edited a recovered entry differently never share an id. A
  record is pruned only when no journal entry or marker refers to its snapshot
  and the tab that wrote it is confirmed closed. localStorage resolved markers
  only help cleanup.

### 5.7 Deletion and replacement elsewhere

- **FR-27 (MUST)** Deleted forever in another tab: with no unsaved edits and no
  interaction in progress, the tab closes and says why; with unsaved edits,
  FR-21 applies; during an interaction, FR-49 applies first. A document moved to
  Trash is not deleted: pending saves complete, then FR-13 closes the tab.
- **FR-28 (MUST)** Library replaced in another tab: FR-11 applies, whether or not
  the "library replaced" message arrives.

### 5.8 Persistence states, crash recovery and warnings

- **FR-29 (MUST)** The store tracks each document's unsaved edits as committed,
  journaled or pending, and the status bar distinguishes "Saved", "Saving…" and
  "Not saved" (with the reason).
- **FR-30 (MUST)** Unsaved edits and title drafts are journaled when the page is
  hidden or closing (as today for bodies), when a save or rename fails, on
  conflict, on reload needed, and when a save or rename has stayed uncommitted
  for 5 seconds.
- **FR-31 (MUST)** Each journal entry records its document, owning tab, database
  generation and an entry id, plus a body part (with its base: verified token or
  unverified fingerprint) and/or a title part (draft and expected title). Each
  part carries its own snapshot id (FR-46). Tabs write only their own entries.
- **FR-32 (MUST)** Recovery never uses timestamps to decide safety. A body is
  offered as a **clean recovery** only when its base matches the stored record
  exactly; otherwise (including all pre-F001 entries, whose base is unknown, and
  entries from another database generation) it is offered as a **conflict**
  (FR-21 choices) or, if the document is gone, as Save as a new note / Discard.
- **FR-33 (MUST)** Recovery is idempotent: a part whose snapshot is already
  recorded (FR-46), or whose body or title already equals the stored one, is
  resolved without being offered; repeating a recovery after an interruption
  cannot write twice, create a second note or add a second history entry.
- **FR-34 (MUST)** A tab never deletes or rewrites another tab's journal entries
  unless that tab is confirmed closed and this tab holds the entry's claim. Where
  it may not delete an entry, it records that the entry was resolved instead. The
  pre-F001 journal key is read but never written or removed.
- **FR-35 (MUST)** Entries of tabs that are alive are not offered. Entries of
  unconfirmed tabs are offered only where liveness cannot be determined, marked
  "may belong to another open tab".
- **FR-36 (MUST)** When persistence fails, the user is told plainly what is at risk:
  storage full ("Not saved: browser storage is full"), journal also unavailable
  ("These changes exist only in this tab. Don't close it; export or copy them"),
  and, in Settings › Storage, whether the browser may evict the library (existing
  persistent-storage request).

### 5.9 Tab presence

- **FR-37 (SHOULD)** A document open in another live tab shows "Also open in
  another tab". Discovery must not depend on startup messages: it uses the set of
  held locks where Web Locks exist, and messages only as an addition. Suspended
  tabs count as open. Without positive evidence the indicator is hidden; the
  interface never states that no other tab has the document open.
- **FR-38 (MUST)** No correctness rule depends on presence. Presence only drives
  the indicator and the permission to delete another tab's journal entries
  (FR-34).

### 5.10 Titles

- **FR-39 (MUST)** The library item's `title` is the only authoritative title.
  `documents.title` is a copy, written in the same transaction as every title
  change, for older builds and backups. Body saves never write titles. The
  editor, history, export and tabs read the item title.
- **FR-40 (MUST)** When the user starts editing a title, the tab fixes the
  **expected title** (the item title at that moment). It stays fixed until a
  rename commits (then it becomes the committed title) or the user resolves a
  title conflict. A remote rename never changes the expected title or the draft;
  it is shown as a hint ("Renamed to ‘X’ in another tab"). A rename commits only
  if the stored item title equals the expected title; otherwise nothing is
  written and the field offers "Keep mine / Use ‘X’".
- **FR-41 (MUST)** Renames are queued per item; a rename typed while another is in
  flight is checked against the title that rename commits, so typing never
  self-conflicts.
- **FR-47 (MUST) Title recovery.** Title drafts, including pending, failed and
  conflicting ones, are journaled with their expected title (FR-30) and survive
  reload, backup replacement and storage failure. Recovery offers them as: clean
  (stored title equals the expected title), already applied (stored title equals
  the draft; resolved silently), or a title conflict (Keep mine / Use ‘X’). A
  title draft from a replaced library is offered as Copy title or Discard. The
  title part is completed independently of the body part (FR-26): resolving
  the body leaves an unresolved title draft offered.

### 5.11 Compatibility and degraded browsers

- **FR-42 (MUST)** The v3 to v4 upgrade only adds the `meta` store (with its row)
  and the empty `operations` store. It runs in the version-change transaction
  (rolled back on failure), is idempotent, and leaves items, documents and
  versions untouched. Records stay unverified until their first F001 body save.
- **FR-43 (MUST)** Backups made before and after F001 restore. Restored documents
  get fresh revisions; the generation and recovery operations are not part of
  backups; the backup format version is unchanged.
- **FR-44 (MUST)** With a single tab, saving, status text, version snapshots,
  recovery, backup and export behave as before F001, except that merging a
  backup no longer replaces existing documents silently (FR-50).
- **FR-45 (MUST)** Without BroadcastChannel, without `storage` events and without
  Web Locks, every MUST requirement except prompt notification (NFR-5) still
  holds; changes are then found on save and on revalidation (FR-14).

## 6. Persistence guarantees and limits

### 6.1 What is guaranteed

| Edit state | Survives tab close or crash | Survives browser or OS crash              | Notes                                                                                    |
| ---------- | --------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| Committed  | Yes                         | As durable as the browser makes IndexedDB | Subject to storage eviction unless persistent storage is granted.                        |
| Journaled  | Yes, if the write completed | Usually; not guaranteed                   | localStorage is flushed to disk by the browser at its own pace.                          |
| Pending    | No                          | No                                        | At most the autosave or title delay plus serialisation (or 5 s for a stuck save, FR-30). |

A tab that is closed normally journals pending edits on `pagehide` (built
today for bodies). A crash, a killed process or power loss does not run that
handler, so pending edits can be lost. Paperleaf does not claim otherwise.

### 6.2 Storage failures

Quota exhaustion, an aborted transaction or a closed connection keep edits
pending and journal them (FR-30, FR-36). If the journal write also fails, the
edits exist only in the tab's memory and the user is told (FR-36). Eviction of
site data by the browser removes IndexedDB, including recovery operation
records, and the journal; F001 does not change that.

### 6.3 Concurrency guarantees by build

| Writers                                                                              | Guarantee                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F001 builds only                                                                     | No silent overwrite of document bodies or titles; no writes into a replaced database; losing versions kept in history; recovery operations applied at most once.                                                                                                                                                                                         |
| F001 build and an older build at once                                                | The older build can overwrite anything unconditionally; F001 cannot prevent it. F001 tabs detect such writes when the older build kept `rev` (FR-6) and never overwrite them silently. Writes that the older build makes indistinguishable (identical content) are harmless. An older build restoring a backup does not change the generation (§9, E19). |
| Older build opened before the v4 upgrade                                             | Loses its database connection at the upgrade (FR-7); it must reload.                                                                                                                                                                                                                                                                                     |
| Older build loaded after the upgrade (for example from a stale service-worker cache) | Opens the newer database and writes unconditionally until updated. The F008 update prompt is the long-term fix.                                                                                                                                                                                                                                          |

## 7. Non-functional requirements

| ID     | Area              | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------ | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-1  | Integrity         | Among F001 builds, zero silent overwrites: an overwrite of a revision the writer did not read is refused or explicitly chosen, and the replaced revision is kept in version history in the same transaction.                                                                                                                                                                                                                                                                                                                                                                                                        |
| NFR-2  | Data safety       | Unsaved edits and title drafts are never discarded without an explicit user action, within the limits of §6.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| NFR-3  | Save latency      | A body save adds one read of the record and of the `meta` row inside its transaction. Target: p95 autosave time grows by at most 20 % for a 1 MB verified document on a mid-range laptop. Fingerprints are computed only for unverified records, Smart Pen inputs and merge collisions.                                                                                                                                                                                                                                                                                                                             |
| NFR-4  | Typing latency    | No cross-tab work runs on keystrokes. Message handlers only queue work; revalidation and journal writes never block input.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| NFR-5  | Notification      | With both tabs active and messages available, another tab's save is reflected within 1 second of its commit. Hidden or suspended tabs reflect it when they become visible.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| NFR-6  | Startup and size  | At most 4 KB gzip added to the entry chunk, no new dependency, no new worker, no delay to first paint; coordination starts after the library loads.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| NFR-7  | Resource use      | No polling timers. Messages under 1 KB with no content (batched announcements are split). Held locks per tab: one lifetime lock plus one per open workspace tab (at most 12), plus a short-lived claim while deleting an orphaned journal entry; handwritten pages hold none. One queued request per other known tab. Revalidation reads only loaded documents: workspace tab documents (at most 12) plus handwritten pages inside the page-stack loading window plus documents with unsaved or conflicting edits. The only timer is the 5-second stuck-save journal, armed only while a save or rename is pending. |
| NFR-8  | Memory            | No extra in-memory copy of document content for conflict detection: per loaded document a tab keeps its base (a token, or a fingerprint for unverified records), a revision number, an edit counter and an adoption epoch. Released pages keep nothing.                                                                                                                                                                                                                                                                                                                                                             |
| NFR-9  | Privacy           | Content, strokes, images and titles never appear in messages or lock names, and nothing leaves the device.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| NFR-10 | Accessibility     | Notices are keyboard reachable, labelled, wrap at 320 px and work in light and dark appearance. Only the conflict, deletion, reload-needed and older-build notices use `role="alert"`; refreshes use a polite live region. Focus is never moved by a remote change.                                                                                                                                                                                                                                                                                                                                                 |
| NFR-11 | Visual stability  | Refreshes do not re-mount editors or canvases and cause no layout shift beyond the content change; notices use the existing banner pattern.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| NFR-12 | Compatibility     | Current Chromium, Firefox and Safari. BroadcastChannel and Web Locks are feature-detected and never required for correctness (FR-45).                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| NFR-13 | Testability       | Coordination logic is pure, injectable TypeScript with unit tests; races are tested with controlled promises and barriers, never with arbitrary delays; browser behaviour is covered by a two-page Playwright spec run with at most 2 workers.                                                                                                                                                                                                                                                                                                                                                                      |
| NFR-14 | Honest guarantees | Interface text and documentation claim only what §6 guarantees; nothing says edits are "always saved" or that no other tab is open.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

## 8. Data and schema impact

| Change                                                                                         | Schema version | Notes                                                                                                                 |
| ---------------------------------------------------------------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------- |
| New store `meta` (key `key`), row `database`: `{ generation, coordinationVersion }`            | **v4** (new)   | Required: the generation must change in the same transaction as a replace restore (FR-10). See design §4.3.           |
| New store `operations` (key `id` = snapshot id): `{ id, part, kind, documentId, by, outcome }` | **v4** (new)   | Required: recovery completion must be recorded in the same transaction as its effect (FR-46). Pruned per design §7.7. |
| `documents.rev?: { n, token, at }`                                                             | none           | Optional, not indexed.                                                                                                |
| `items.importedFrom?: { id, fingerprint }`                                                     | none           | Optional, not indexed; marks copies added by a merge so a repeated merge adds no second copy (FR-50).                 |
| `DocumentVersion.reason` adds `'conflict'` ("Before conflict")                                 | none           | Type change only. Merge replacements use the existing `'restore'` reason.                                             |
| Recovery journal v2 keys in localStorage (bodies and title drafts)                             | none           | The pre-F001 key is read only.                                                                                        |

The v4 number moves the schema changes planned by F010 (attachments store) and
F011 (`*tags` index) to v5 or later; their feature IDs are unchanged.

## 9. Edge cases and failure scenarios

| #   | Scenario                                                                                         | Required outcome                                                                                                                                                               | FR                  |
| --- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- |
| E1  | A saves while B is idle on the same document.                                                    | B refreshes in place.                                                                                                                                                          | FR-16               |
| E2  | A and B both edit; A saves first.                                                                | B's save is refused; B enters conflict.                                                                                                                                        | FR-2, FR-17         |
| E3  | A and B commit at the same instant.                                                              | IndexedDB serialises them; exactly one commits; the other is a conflict.                                                                                                       | FR-2                |
| E4  | B receives no messages at all (no BroadcastChannel, no `storage` events, or suspended).          | B's next save is refused; B revalidates when visible.                                                                                                                          | FR-5, FR-14         |
| E5  | Both tabs press Keep my version at once.                                                         | One commits; the other's transaction refuses and its notice shows the newer revision.                                                                                          | FR-23               |
| E6  | The user types while Keep my version / Use the other version / Save as a new note runs.          | Typed edits are kept per FR-24.                                                                                                                                                | FR-24               |
| E7  | The version-history write fails during a resolution (quota or error).                            | Nothing written; conflict stays; journal kept; reason shown.                                                                                                                   | FR-25               |
| E8  | The document is deleted, or the library replaced, during a resolution.                           | The resolution refuses; deleted or reload-needed path.                                                                                                                         | FR-25, FR-27        |
| E9  | A deletes the document forever while B has unsaved edits.                                        | No resurrection; Save as a new note or Discard.                                                                                                                                | FR-3, FR-27         |
| E10 | A moves the document to Trash while B has unsaved edits.                                         | B's pending save completes into the trashed document; then B's tab closes.                                                                                                     | FR-27               |
| E11 | A restores a backup (replace) while B is editing, and B misses the message.                      | B's next write fails the generation check; B journals and asks to reload.                                                                                                      | FR-10, FR-11        |
| E12 | B has a save queued when the library is replaced.                                                | The queued save is refused; edits journaled.                                                                                                                                   | FR-11               |
| E13 | A tab crashes with pending, uncommitted edits.                                                   | Edits made since the last journal or commit may be lost (§6); committed and journaled edits are not.                                                                           | FR-29, §6           |
| E14 | A tab is closed after its save committed but before it removed its journal entry.                | The entry equals the stored content and is resolved silently.                                                                                                                  | FR-33               |
| E15 | A new tab starts while an older tab is alive with journal entries.                               | They are not offered (with Web Locks); offered as "may belong to another open tab" without Web Locks.                                                                          | FR-35               |
| E16 | A pre-F001 journal entry exists after the upgrade.                                               | Offered as a conflict (unknown base), never applied automatically; the old key is not modified.                                                                                | FR-32, FR-34        |
| E17 | Two tabs recover the same orphaned entry at once.                                                | One transaction applies it and records the operation; the other finds the record and only adopts the outcome; only the claim holder deletes the entry.                         | FR-33, FR-34, FR-46 |
| E45 | Two tabs take over the same entry, then each edits the recovered text differently.               | Each edit gets a new snapshot id in its own tab; their operations never share an id and are checked against the stored revision as usual.                                      | FR-46               |
| E46 | An entry holds a body and a title draft; the body is recovered first.                            | Only the body part is recorded and removed; the title draft stays journaled and offered until resolved.                                                                        | FR-26, FR-47        |
| E47 | Another tab deleted a document forever, and the user then merges a backup that contains it.      | The merge may add it under its old id (explicit restore); a tab still holding it gets a conflict, not an overwrite.                                                            | FR-3, FR-50         |
| E18 | An older build edits a document an F001 tab has open.                                            | Detected as an unverified change where `rev` was kept; refresh or conflict; older-build notice.                                                                                | FR-6                |
| E19 | An older build restores a backup.                                                                | The generation does not change; documents whose stored revision differs from an F001 tab's base conflict on save; missing documents follow the deleted path. Documented limit. | §6.3                |
| E20 | B is in the middle of a pen stroke when A's save of the same page arrives.                       | The stroke completes undisturbed; the page then conflicts (B has an edit) and nothing is lost.                                                                                 | FR-15, FR-19        |
| E21 | B is composing with an IME when A's save arrives.                                                | Composition is not interrupted; the change is applied or becomes a conflict after composition ends.                                                                            | FR-15               |
| E22 | A Smart Pen result is waiting when another tab changes that page.                                | The page refreshes normally (no deferral); confirming the result checks the stroke fingerprint and rejects it if the strokes changed.                                          | FR-20               |
| E23 | Page 2 conflicts while the writer draws on page 3 of the same note.                              | Page 3 keeps saving and undoing normally.                                                                                                                                      | FR-19               |
| E24 | Both tabs rename the same document.                                                              | The second rename is refused and offers Keep mine / Use ‘X’.                                                                                                                   | FR-40               |
| E25 | The writer keeps typing a title while their previous rename is in flight.                        | Queued; checked against the title that rename commits; no self-conflict.                                                                                                       | FR-41               |
| E26 | A body save is in flight while another tab renames.                                              | The body save does not write titles; both changes persist.                                                                                                                     | FR-39               |
| E27 | Web Locks are unavailable (old browser, insecure context, policy).                               | No presence indicator; no deletion of other tabs' entries; correctness unchanged.                                                                                              | FR-34, FR-45        |
| E28 | A tab is suspended or frozen in the background.                                                  | It holds its locks, counts as open, and revalidates on resume.                                                                                                                 | FR-14, FR-37        |
| E29 | A tab returns from the back/forward cache.                                                       | Revalidates before its next save.                                                                                                                                              | FR-14               |
| E30 | Quota is exhausted and the journal write also fails.                                             | "These changes exist only in this tab" warning.                                                                                                                                | FR-36               |
| E31 | The `meta` store reports a higher `coordinationVersion`.                                         | Stop writing, journal, show the newer-version notice.                                                                                                                          | FR-8                |
| E32 | The same document is open in the text editor and, as a page, in a page stack of one tab.         | One record in the store; no self-conflict.                                                                                                                                     | FR-4                |
| E33 | A recovery or resolution commits, then the tab dies before journal cleanup.                      | The next attempt finds the operation record: no second note, no second history entry; the entry is cleaned up.                                                                 | FR-33, FR-46        |
| E34 | Edits are made while a recovery's transaction runs.                                              | The entry is not removed; it is rewritten with the newer body on top of the new base.                                                                                          | FR-26               |
| E35 | A title is typed, then the tab reloads (or the library is replaced, or storage fails).           | The draft and its expected title are journaled and offered after reload.                                                                                                       | FR-30, FR-47        |
| E36 | Another tab renames while this tab is editing the title.                                         | Draft and expected title stay; a hint shows the remote title; the commit is refused and offers Keep mine / Use ‘X’.                                                            | FR-40               |
| E37 | A snapshot is queued when the tab adopts another revision (Use the other version, recovery).     | The queued snapshot is withdrawn, not written; edits after the adoption save on the adopted base.                                                                              | FR-4, FR-48         |
| E38 | The document is deleted forever while B is mid-stroke.                                           | The stroke completes; B keeps the view, then offers Save as a new note or Discard; nothing re-created.                                                                         | FR-49               |
| E39 | The document is deleted forever while B is composing with an IME.                                | Composition completes; same as E38.                                                                                                                                            | FR-49               |
| E40 | The document is moved to Trash, or the library replaced, while B is mid-stroke.                  | The stroke completes; Trash: save completes, tab closes; replaced: journaled, reload notice.                                                                                   | FR-49               |
| E41 | A merged backup contains a document id that exists with a different body.                        | Default: a copy "(from backup)" is added; nothing replaced. Explicit replace: old body kept as a "Before restore" version.                                                     | FR-50               |
| E42 | The same backup is merged twice.                                                                 | No second copy and no duplicate versions.                                                                                                                                      | FR-50               |
| E43 | Strokes recognised by Smart Pen are moved, transformed or erased before the result is confirmed. | The result is rejected and the user is asked to recognise again.                                                                                                               | FR-20               |
| E44 | A handwritten note with hundreds of pages is open while another tab saves pages.                 | Only loaded pages are revalidated or hold bases; unloaded pages are read fresh when loaded.                                                                                    | FR-51               |

## 10. Acceptance criteria

Tests are named in [implementation-plan.md §5](implementation-plan.md#5-testing-strategy).
"Two pages" means two Playwright pages in one browser context, which share
IndexedDB, localStorage, BroadcastChannel and Web Locks like real tabs. Races are
driven with controlled promises or barriers, never with arbitrary delays.

### Saving and notification

- **AC-1** Text saved in page A appears in page B (same note, no unsaved edits)
  within 1 second, without a dialog, the editor element is not re-created, and
  B's status stays "Saved". (FR-12, FR-16, NFR-5, NFR-11)
- **AC-2** Both pages type different text. Storage ends with exactly one of the two
  texts; the other page shows the conflict notice and "Not saved: changed in
  another tab"; its text is in the journal. (FR-2, FR-17)
- **AC-3** Simultaneous saves: both pages flush the same document at the same moment
  (unit: two concurrent saves released by one barrier and a second IndexedDB
  connection; browser: both flushes started together). Exactly one commits.
  (FR-2, E3)
- **AC-4** With BroadcastChannel removed and `storage` events suppressed in page B,
  AC-2 still ends in a conflict in B, found when B saves or becomes visible.
  (FR-5, FR-14, FR-45, E4)

### Resolution

- **AC-5** Use the other version: B shows the stored text, and History lists B's
  text as "Before conflict". (FR-21, FR-22)
- **AC-6** Keep my version (confirmed): B's text is stored, A refreshes to it, and
  History lists A's text as "Before conflict". (FR-21, FR-22)
- **AC-7** Concurrent resolution: A and B are both in conflict on one document and
  both choose Keep my version at once. One commits; the other shows the newer
  revision; both texts are retrievable. (FR-23, E5)
- **AC-8** Editing during resolution (unit, the resolution held by a controlled
  promise before its transaction): edits made after a resolution starts are saved on top of the
  result for Keep my version and Save as a new note, and cancel Use the other
  version with the notice still shown. (FR-24, E6)
- **AC-9** Failed version-history write: with version writes failing, Keep my
  version and Use the other version change nothing, the notice stays with an
  error, and the journal entry remains. (FR-25, FR-26, E7)
- **AC-10** Deleted forever in A while B has unsaved edits: nothing is re-created;
  Save as a new note creates a note with B's text; Discard asks first. (FR-3,
  FR-27, E9)

### Database generation, backups and older builds

- **AC-11** Backup replacement during active editing: A restores a backup (replace)
  while B has unsaved edits and a title draft. B shows the reload notice and
  journals both; with messages disabled in B, B's next save is refused by the
  generation check. (FR-10, FR-11, FR-28, FR-47, E11, E12)
- **AC-12** Migration (unit): a v3 database with items, documents, versions and
  journal entries upgrades to v4 with only `meta` (with its row) and an empty
  `operations` store added; running the upgrade logic twice changes nothing; a
  failure rolls back to v3. (FR-9, FR-42)
- **AC-13** Backward compatibility (unit and browser): a database written before
  F001 opens and its documents save (becoming verified); backups made before and
  after F001 restore with fresh revisions; a tab of the previous build open
  during the upgrade shows its reload notice. (FR-7, FR-42, FR-43)
- **AC-14** Older-build write (unit and browser): a write that keeps `rev` but
  changes `updatedAt` and content (as an older build does) is detected: a clean
  tab refreshes, a dirty tab enters conflict, and the older-build notice appears.
  (FR-6, E18)
- **AC-36** Backup merge with existing ids (unit and browser): merging a backup that
  contains an existing document with a different body adds a "(from backup)" copy
  and changes nothing existing; merging it again adds nothing; with "Replace
  existing documents" chosen, the stored body is replaced and the old one is
  listed as "Before restore"; page B, which has that document open, refreshes
  (clean) or enters conflict (dirty); a document deleted forever and then
  merged back is added under its old id, and a tab still holding it shows a
  conflict, not an overwrite. (FR-3, FR-12, FR-50, E41, E42, E47)

### Recovery

- **AC-15** Legacy recovery journal: a pre-F001 `paperleaf.recovery` entry is offered
  as a conflict (never applied automatically) and the legacy key is unchanged
  afterwards. (FR-32, FR-34, E16)
- **AC-16** Owner-aware recovery: page A has journaled, uncommitted edits (writes
  failing in A). A new page C does not offer them while A is open; after A is
  closed, B and C offer them; recovering with an unchanged stored revision
  restores A's text as a clean recovery. (FR-31, FR-32, FR-35, E15)
- **AC-17** Claims (unit): a tab without the claim never deletes another tab's
  entry; markers hide only the marked snapshot, so a part changed afterwards is
  offered again. (FR-34)
- **AC-18** Persistence warnings (unit): quota failure shows "browser storage is
  full"; a failing journal also shows "exist only in this tab". (FR-36, E30)
- **AC-30** Interrupted recovery (unit, failure injected after commit and before
  journal cleanup): for clean recovery, Keep my version, Use the other version
  and Save as a new note, the repeated attempt writes nothing new: one note, one
  history entry per losing version, and the entry is cleaned up. (FR-33, FR-46,
  E33)
- **AC-31** Concurrent recovery of one entry (unit with two connections released by
  one barrier; browser with two pages): exactly one operation record, one note or
  body write, and both tabs end showing the same outcome. (FR-46, E17)
- **AC-32** Journal cleanup keeps newer edits (unit): edits made after the recovery
  transaction commits and before its cleanup (held there by a controlled
  promise) remain in the journal entry, rewritten on the new base. (FR-26, E34)

### Interactions, pages and titles

- **AC-19** Active handwriting during an external update: page B holds a pen stroke
  down on page 1 while A saves page 1. B's stroke completes, the canvas element is
  the same node before and after, and page 1 ends in conflict in B. (FR-15,
  FR-19, E20)
- **AC-20** IME composition (browser, Chromium): a composition in progress in B is
  not interrupted by A's save; after it ends, B is in conflict. (FR-15, E21)
- **AC-21** Smart Pen stale result (unit and preview mode): a result whose strokes
  were moved, transformed, erased or removed after recognition is rejected with
  the "recognize it again" message; an unchanged result converts. (FR-20, E22,
  E43)
- **AC-22** Per-page conflicts: strokes on page 1 in A and on page 2 in B both
  persist; strokes on page 1 in both conflict on page 1 only, while page 2 keeps
  saving. (FR-19, E23)
- **AC-23** Undo after refresh: after a clean refresh, Ctrl+Z neither restores the
  old text (typed) nor removed strokes (handwritten). (FR-18)
- **AC-24** Concurrent title changes: A and B rename the same document; the second
  rename offers Keep mine / Use ‘X’; the library, tab and editor show the same
  title in each page; a body save in flight in B does not revert A's title.
  (FR-39, FR-40, E24, E26)
- **AC-25** Title typed during an in-flight rename (unit, the previous rename held by
  a controlled promise): no self-conflict; the last typed title is stored. (FR-41,
  E25)
- **AC-33** Unsaved title recovery and remote rename (unit and browser): a title
  draft journaled before reload is offered after reload; if A renamed the
  document meanwhile, it is offered as a title conflict; while B edits the
  title, a rename in A shows a hint but leaves B's draft and expected title
  unchanged, and B's commit is refused with Keep mine / Use ‘X’. (FR-40, FR-47,
  E35, E36)
- **AC-34** Stale queued snapshot (unit, save queue held by a controlled promise):
  a snapshot queued before an adoption is withdrawn and never written; an edit
  made after the adoption saves on the adopted base without a conflict. (FR-4,
  FR-48, E37)
- **AC-35** Deletion during an interaction (browser): A deletes the document forever
  while B holds a pen stroke, and in another test while B composes with an IME.
  B's view stays until the interaction ends, then offers Save as a new note with
  the new stroke or text; storage never contains the old id again. Trash and
  replace variants follow FR-49. (FR-3, FR-49, E38, E39, E40)
- **AC-37** Large handwritten note (unit with a 300-page layout, and browser): a
  revalidation reads only loaded pages; held locks stay at one per tab plus one
  per open workspace tab; scrolling to a page another tab changed shows its
  current content. (FR-51, NFR-7, NFR-8, E44)
- **AC-38** Snapshot identity and partial completion (unit, two stores on two
  connections, barriers): (a) two tabs take over one entry and each edits it
  differently; their operations have different ids, neither is reported as
  already done, and the second is refused or conflicts against the first's
  revision; (b) for an entry with a body and a title draft, recovering the body
  records only the body snapshot and leaves the title offered; the key is
  removed only after the title is resolved; a crash between the two leaves the
  title recoverable; (c) a record whose tab is still open, or whose snapshot is
  still referenced, is not pruned. (FR-26, FR-46, FR-47, E45, E46)

### Presence, degraded browsers and regressions

- **AC-26** With Web Locks removed in both pages: no presence indicator; journal
  entries of the other page are offered marked "may belong to another open tab"
  and never deleted by this page; AC-2 behaves the same. (FR-34, FR-35, FR-37,
  FR-45, E27)
- **AC-27** Presence: B shows "Also open in another tab" while A has the document
  open, including when B started before A, and hides it after A closes. (FR-37)
- **AC-28** Single-tab regressions: `note-editor`, `notebooks`, `handwriting`,
  `workspace` and `library` specs pass unchanged. (FR-44)
- **AC-29** `npm run check` and `npm run build` pass; the entry chunk grows by at
  most 4 KB gzip; NFR-3 is measured and recorded. (NFR-3, NFR-6)

## 11. Dependencies and module boundaries

- No backlog feature is required first. F009 and F010 depend on F001.
- F001 owns schema v4; F010 and F011 move to the next free version.
- New code: `src/features/documents/` (revisions, conditional saves, conflict
  state, resolution, operations) and `src/features/documents/coordination/`
  (tab identity, channel, liveness, journal). `src/storage/db.ts` gains
  `db.version(4)`; `src/features/export/exportService.ts` gains merge collision
  handling. See [design.md §3](design.md#3-architecture).

## 12. Open questions

- **Q1** Should "Keep my version" keep its confirmation, given that the other
  version stays restorable? Current answer: yes.
- **Q2** Should "Save as a new note" also be offered for ordinary conflicts?
  Current answer: no, to keep the notice short.
- **Q3** Should the older-build notice name the old version? Older builds do not
  record a version, so it cannot today.
- **Q4** Should the merge default be "keep both" (current answer) or should the
  confirmation require an explicit choice every time collisions exist?

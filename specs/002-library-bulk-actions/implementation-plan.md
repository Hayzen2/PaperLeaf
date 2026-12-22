# F002: Library Bulk Actions — Implementation Plan

Status: **Revision 3. Complete: T1–T16 done, performance results
approved by the user, merged into `main`** (pull request
[#2](https://github.com/Hayzen2/PaperLeaf/pull/2), merge commit `3bf915f`).
Schema v5 and fractional positions keep single-item moves and reorders within 100 ms, with two approved exceptions
(see `docs/verification.md`). Requirements: [spec.md](spec.md).
Design: [design.md](design.md). No deadlines or time estimates.

Revision 2 adds a task for the library update queue (T6), renumbers the later
tasks, extends the storage tasks with in-transaction selection filtering,
stored ancestor checks, ordering from stored records, the combined Undo
hierarchy check and the stamp audit, and adds the deterministic tests listed in
§5.5. Performance budgets are mandatory.

## 1. Workflow

- Work was done on branch **`feat/002-library-bulk-actions`**, created from
  `feat/001-multi-tab-editing` because F002 reuses F001's guarded writes and
  coordination. F001 was confirmed in the ancestry before T1:
  `git merge-base --is-ancestor b2d9bc7 HEAD` (exit code 0; checked for
  revision 2). F001 reached `main` first with a merge commit that
  kept its commits, so no rebase was needed.
- F002 adds **no backlog dependency**. Containing F001's commits was a
  sequencing condition, so F001 was merged first.
- One commit per task was allowed on the branch, each with `npm run check` and
  `npm run build` passing.
- **Merge gate (D16, met; F002 is merged):** nothing from F002 was to reach
  `main` until F001 was approved for `main`, **T1–T16 were done** and **every
  acceptance criterion passed**
  (§4). A partial state, such as bulk tags without conflict-safe Undo or a tree
  selection without the checked move, had to stay on the branch.
- The user approved the commits, pushes and the merge. CI runs on every
  push (`npm ci`, `npm run check`, `npm run build`);
  after a push, check it with `gh run list` and `gh run view`.
- Follow `AGENTS.md` and `CLAUDE.md`, including the code comment guidelines:
  comments explain behaviour and reasons in plain English and never cite
  specification documents or requirement, task or feature IDs.
- Playwright: at most 2 workers (`playwright.config.ts` keeps `workers: 2`), one
  run at a time, only the spec files named in the task, through
  `npm run test:e2e -- <files> [--grep "<name>"]`. Never the full suite unless the
  user asks.
- Focused unit runs use `npx vitest run <file>`; `npm run check` runs them all.
- Report exact commands, pass/fail counts and anything not run.
- F002 was checked in `docs/tasks.md` once T16 was done.

## 2. Traceability

### 2.1 Functional requirements

| FR    | Summary                                                | Design            | Decision    | Acceptance criteria | Tasks            | Tests (unit · browser)                                                 |
| ----- | ------------------------------------------------------ | ----------------- | ----------- | ------------------- | ---------------- | ---------------------------------------------------------------------- |
| FR-1  | One shared, in-memory selection                        | §4                | D1          | AC-1, AC-6          | T1, T7, T9, T10  | librarySelection, selectionStore · "selection is shared…"              |
| FR-2  | Selection separate from opening                        | §5.2              | D3          | AC-2, AC-27         | T9, T10          | · "pointer selection in the tree", library.spec                        |
| FR-3  | Pointer rules, ranges, missing anchor                  | §4, §5.2          | D1          | AC-2, AC-6          | T1, T9, T10      | librarySelection · "pointer selection…"                                |
| FR-4  | Tree keyboard                                          | §5.2              | D3          | AC-3                | T10              | · "tree keyboard selection"                                            |
| FR-5  | Select all shown; search matches only                  | §4, §5.2          | D1          | AC-3, AC-6          | T1, T9, T10      | librarySelection · "tree keyboard selection"                           |
| FR-6  | Esc guards                                             | §5.2              | —           | AC-3                | T7, T10          | selectionStore · "tree keyboard selection"                             |
| FR-7  | Count and not shown                                    | §5.4              | D2          | AC-4                | T1, T7, T9       | librarySelection · "selection survives navigation…"                    |
| FR-8  | Distinct selected and active states, ARIA              | §13.1, §13.2      | D3, D4      | AC-5, AC-29         | T10, T15         | · "tree selection states…", visual                                     |
| FR-9  | Labelled checkboxes, touch visibility                  | §13.1             | D4          | AC-5, AC-29         | T9, T10, T15     | · "tree selection states…", responsive                                 |
| FR-10 | Kept across navigation, collapse, search               | §5.3              | D2          | AC-1, AC-4          | T7, T9, T10      | selectionStore · "selection survives navigation…"                      |
| FR-11 | Pruned when items stop being visible                   | §5.3, §10.2       | D2          | AC-6, AC-18, AC-19  | T1, T7, T14      | librarySelection, selectionStore · "remote deletion…", "remote moves…" |
| FR-12 | Cleared on library replacement or reload needed        | §5.3              | D2          | AC-4                | T7, T14          | selectionStore · "selection survives navigation…"                      |
| FR-13 | Selection after operations                             | §5.1              | D2          | AC-7, AC-26         | T8               | bulkActions · "bulk move…"                                             |
| FR-14 | Toolbars in browser header and sidebar footer          | §13.3             | D4          | AC-26, AC-29        | T9, T10          | · "export and Trash from both toolbars"                                |
| FR-15 | Disabled states with reasons                           | §13.2             | —           | AC-26               | T8, T9           | bulkActions · "export and Trash from both toolbars"                    |
| FR-16 | Single flight across the tab                           | §6.5, §11         | D21         | AC-25, AC-26, AC-37 | T8, T9, T10      | bulkActions · "simultaneous actions from both toolbars run once"       |
| FR-17 | Progress and feedback                                  | §6, §11           | —           | AC-28               | T8, T15          | bulkActions · "large library…"                                         |
| FR-18 | Destination picker contents                            | §7.6              | —           | AC-9                | T2, T11          | bulkPlan · "invalid destinations are not offered"                      |
| FR-19 | Incompatible kinds explained                           | §7.6              | D6          | AC-9                | T2, T11          | bulkPlan · "invalid destinations are not offered"                      |
| FR-20 | Top-level items only; recomputed in the transaction    | §7.2, §7.3        | D7, D17     | AC-7, AC-8          | T2, T4           | bulkPlan, bulkRepository · "bulk move…"                                |
| FR-21 | Only parent and order change                           | §7.3              | D5          | AC-7, AC-17         | T4               | bulkRepository · "bulk move…"                                          |
| FR-22 | Hierarchy rules re-checked on stored data              | §7.1, §7.3        | D5, D6      | AC-9, AC-10         | T4, T11          | bulkRepository · "invalid destinations…", "crossing moves…"            |
| FR-23 | Appended in tree order after stored children           | §7.4              | D18         | AC-7, AC-34         | T2, T4           | bulkPlan, bulkRepository · "bulk move…"                                |
| FR-24 | Single move, drag and drop, page reorder use the check | §7.3, §7.5        | D11         | AC-11, AC-27        | T11              | bulkRepository · library.spec, notebooks regression                    |
| FR-25 | Picker cap of 100 rows (SHOULD)                        | §7.6, §12         | D13         | AC-28               | T11, T15         | bulkPlan · "large library…"                                            |
| FR-26 | Tag summary (all, some)                                | §8.1              | —           | AC-12               | T2, T12          | bulkPlan · "bulk tags…"                                                |
| FR-27 | Tag deltas preserve unrelated tags                     | §8.1              | D5          | AC-12, AC-13        | T2, T4, T12      | bulkPlan, bulkRepository · "bulk tags…", "concurrent tag change…"      |
| FR-28 | Normalized comparison; duplicates removed when written | §8.1              | —           | AC-12, AC-38        | T2, T4           | bulkPlan, bulkRepository                                               |
| FR-29 | Only changed items written                             | §8.1              | D5          | AC-12               | T4               | bulkRepository                                                         |
| FR-30 | Single-item tags use deltas                            | §8.1              | D11         | AC-13               | T12              | bulkRepository · "concurrent tag change…"                              |
| FR-31 | Favourite control for mixed state                      | §8.2              | —           | AC-14               | T2, T13          | bulkPlan · "bulk favourites…"                                          |
| FR-32 | Explicit favourite value; nothing else written         | §8.2              | D5, D7      | AC-14               | T4, T13          | bulkRepository · "bulk favourites…"                                    |
| FR-33 | Single-item favourite (menus, right panel)             | §8.2              | D11         | AC-14               | T13              | bulkActions · "bulk favourites…"                                       |
| FR-34 | Export from both surfaces, order kept                  | §2                | —           | AC-26               | T2, T9, T10      | bulkPlan · "export and Trash from both toolbars", library.spec         |
| FR-35 | Trash: confirmation, atomic, top-level in transaction  | §8.3              | D2, D7, D17 | AC-26, AC-32        | T4, T8, T9       | bulkRepository, bulkActions · "export and Trash…", library.spec        |
| FR-36 | Workspace tabs after Trash follow F001                 | §8.3              | —           | AC-26, AC-27        | T8, T14          | bulkActions · multi-tab regression                                     |
| FR-37 | Single-item Trash uses the same path                   | §8.3              | D11         | AC-26               | T8               | bulkActions · library.spec                                             |
| FR-38 | One guarded transaction per operation                  | §6.3              | D5          | AC-15               | T4, T5           | bulkRepository, bulkUndo                                               |
| FR-39 | Writes computed from stored rows and chains            | §6.3, §7, §8      | D5, D17     | AC-13, AC-20        | T4               | bulkRepository · "stale tab without messages…"                         |
| FR-40 | Vanished or hidden items skipped by reason             | §7.1, §8          | D6          | AC-16, AC-35        | T4, T8           | bulkRepository · "vanished items are skipped"                          |
| FR-41 | Metadata only                                          | §6.3              | D5          | AC-17               | T4               | bulkRepository                                                         |
| FR-42 | Field stamps on every stamped-field write              | §9.2              | D8          | AC-22, AC-33        | T3, T4, T11      | bulkStamps, bulkRepository                                             |
| FR-43 | Memory refreshed through the update queue              | §10.1             | D10, D22    | AC-15, AC-36        | T6, T8           | libraryUpdateQueue, bulkActions                                        |
| FR-44 | Storage failures change nothing                        | §11               | D10         | AC-15               | T4, T5, T8       | bulkRepository, bulkUndo, bulkActions                                  |
| FR-45 | One Undo per operation                                 | §9.3              | D9          | AC-7, AC-22         | T5, T8           | bulkUndo · "bulk move…"                                                |
| FR-46 | Stamp and value checks                                 | §9.4              | D8          | AC-22, AC-33        | T5               | bulkUndo · "undo after later changes…"                                 |
| FR-47 | Conflict: nothing first, then "Undo the others"        | §9.4              | D9          | AC-22, AC-31        | T5, T8           | bulkUndo · "undo after later changes…"                                 |
| FR-48 | Move Undo only after the combined check                | §9.5              | D9, D19     | AC-23, AC-31        | T5               | bulkUndo                                                               |
| FR-49 | Undo of Trash in place; hidden ancestor reported       | §9.6              | D9          | AC-24               | T5               | bulkUndo · "undo after later changes…"                                 |
| FR-50 | Undo once                                              | §9.4              | D9          | AC-25               | T5, T8           | bulkUndo · "export and Trash from both toolbars"                       |
| FR-51 | Undo lifetime, cap, tab-wide registry                  | §9.3, §6.5        | D9, D21     | AC-25, AC-37        | T8               | bulkActions                                                            |
| FR-52 | Announcements, ids only                                | §10.2             | D12         | AC-21               | T8               | bulkActions                                                            |
| FR-53 | Open dialogs follow reloads                            | §7.6, §8.1, §10.2 | —           | AC-18, AC-38        | T11, T12, T14    | bulkPlan · "remote deletion…", "tag choices survive…"                  |
| FR-54 | Open documents unaffected by move, tags, favourite     | §7.3, §10.2       | —           | AC-17, AC-27        | T4, T14          | bulkRepository · multi-tab regression                                  |
| FR-55 | Correctness without messages                           | §10.2             | D12         | AC-10, AC-20        | T4, T14          | bulkRepository · "crossing moves…", "stale tab without messages…"      |
| FR-56 | All selected ids enter the transaction                 | §6.2, §7.2        | D17         | AC-32               | T4, T8           | bulkRepository · "selected descendant moved out in another tab…"       |
| FR-57 | Result categories add up to the selection              | §6.4              | D6          | AC-8, AC-16, AC-32  | T4, T8           | bulkRepository, bulkActions                                            |
| FR-58 | Stored ancestor checks, bounded reads                  | §7.1              | D17         | AC-35               | T2, T4           | bulkPlan, bulkRepository                                               |
| FR-59 | Ordering from stored records only                      | §7.4              | D18         | AC-34               | T2, T4           | bulkPlan, bulkRepository                                               |
| FR-60 | Insertion target gone: append and say so               | §7.5              | D18         | AC-34               | T2, T4, T11      | bulkPlan, bulkRepository                                               |
| FR-61 | No inherited stamps on new or re-created rows          | §9.2              | D20         | AC-33               | T3               | bulkStamps                                                             |
| FR-62 | Fresh stamps for stamped fields a merge changes        | §9.2              | D20         | AC-33               | T3               | bulkStamps                                                             |
| FR-63 | Combined hierarchy check, iterated                     | §9.5              | D19         | AC-23, AC-31        | T2, T5           | bulkPlan, bulkUndo                                                     |
| FR-64 | One operation state per tab                            | §6.5              | D21         | AC-37               | T8, T9, T10, T11 | bulkActions · "simultaneous actions from both toolbars run once"       |
| FR-65 | Library update queue                                   | §10.1             | D22         | AC-36               | T6               | libraryUpdateQueue                                                     |
| FR-66 | Failure phases                                         | §11               | D23         | AC-36               | T6, T8           | libraryUpdateQueue, bulkActions                                        |
| FR-67 | Tag choices survive reloads                            | §8.1              | —           | AC-38               | T2, T12          | bulkPlan · "tag choices survive a remote tag change"                   |
| FR-68 | Fractional positions                                   | §7.4, §7.5        | D24         | AC-39               | T4, T15          | fractionalOrder · bulkPlan "inserts into a gap" · library-scale        |

### 2.2 Non-functional requirements

| NFR    | Summary                                        | Design       | Verified by                                                                                | Tasks         |
| ------ | ---------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------ | ------------- |
| NFR-1  | No stale values, cycles or half operations     | §6, §7, §9   | AC-10, AC-13, AC-15, AC-20, AC-22, AC-31, AC-32                                            | T4, T5, T14   |
| NFR-2  | Selection within 50 ms (mandatory budget)      | §12          | AC-28 measurement                                                                          | T15           |
| NFR-3  | 1,000 items within 1 s, root included (budget) | §12          | AC-28 measurement                                                                          | T15           |
| NFR-4  | Ids only; at most 10 Undo records              | §4, §9.3     | Unit tests (store contents, record cap)                                                    | T7, T8        |
| NFR-5  | Entry chunk +3 KB gzip; lazy dialogs           | §12          | AC-30 (build output)                                                                       | T11, T12, T15 |
| NFR-6  | Accessibility                                  | §13          | AC-3, AC-5, AC-29; F015 walkthrough follow-up                                              | T9, T10, T15  |
| NFR-7  | No layout shift or flicker                     | §13.1, §13.3 | AC-29 (layout assertions)                                                                  | T9, T10, T15  |
| NFR-8  | Tokens, components, themes                     | §13.1        | AC-29 (light and dark screenshots)                                                         | T10, T15      |
| NFR-9  | Ids only in messages                           | §10.2        | AC-21                                                                                      | T8            |
| NFR-10 | Pure logic, deterministic tests                | §3.1         | Unit test files in §5.4                                                                    | All           |
| NFR-11 | Schema v5; old data and backups                | §14, §9.2    | AC-17, AC-33, `rootOrder` and `rootOrderMigration` tests, existing schema and backup tests | T3, T16       |
| NFR-12 | Honest messages                                | §11          | AC-36; review of interface text in T8 and T16                                              | T8, T16       |
| NFR-13 | Memory never moves back to an older state      | §10.1        | AC-36                                                                                      | T6            |

## 3. Tasks

- [x] T1 — Selection model (pure)
- [x] T2 — Bulk planning and stored hierarchy (pure)
- [x] T3 — Field stamps on all item writers
- [x] T4 — Checked bulk transactions
- [x] T5 — Conflict-safe Undo transactions
- [x] T6 — Library update queue
- [x] T7 — Selection store and lifecycle
- [x] T8 — Shared bulk operation store and actions
- [x] T9 — Browser on the shared selection and toolbar
- [x] T10 — Tree multi-selection and sidebar toolbar
- [x] T11 — Move dialog, single move, drag and drop and page reordering
- [x] T12 — Bulk tags dialog
- [x] T13 — Bulk favourites
- [x] T14 — Multiple tabs
- [x] T15 — Large libraries, responsive layout and performance
- [x] T16 — Final verification and documentation

Ordered by dependency. Each task lists its dependencies, what it changes, the
requirements it covers, how it is verified and when it is done. Race tests use
`deferred()` and `barrier()` from `tests/unit/support/sync.ts` (F001), never
fixed delays.

### T1 — Selection model (pure)

- **Depends on:** none.
- **Changes:** `src/features/library/selection.ts`: `toggle`, `range`,
  `selectAll`, `deselectShown`, `prune`, `notShownCount` (design §4).
- **Covers:** FR-3, FR-5, FR-7, FR-11 (logic).
- **Verify:** `tests/unit/librarySelection.test.ts` (AC-6): toggle adds and
  removes and moves the anchor; range adds in the given order in both
  directions and never removes; range with an anchor missing from `shown`
  toggles and moves the anchor; select all adds only the selectable ids;
  deselect shown keeps not-shown ids; prune drops ids for which `keep` is
  false and clears a dropped anchor; not-shown count; each function returns a
  new set and leaves its input unchanged.
  `npx vitest run tests/unit/librarySelection.test.ts`.
- **Done when:** the module has no Vue, Pinia or IndexedDB import; check and
  build pass.

### T2 — Bulk planning and stored hierarchy (pure)

- **Depends on:** none.
- **Changes:** `src/features/library/bulk.ts` (design §7, §8, §9.5):
  in-memory planning (`topLevel`, `treeOrder`, `destinations`, `kindConflict`,
  `tagSummary`, `favouriteSummary`, `tagRows` for dialog choices); stored
  hierarchy (`storedView` with `status` and `chain`, `classify`,
  `topLevelStored`, `moveRuleStored`); ordering (`placeOrders` for append and
  insert, with the insertion-target fallback); `applyTagChange` with
  normalized comparison and first-occurrence deduplication;
  `combinedCheck`; `stampChanges`, `equalValue`. `types.ts` gains
  `StampedField` and `LibraryItem.stamps`.
- **Covers:** FR-18 to FR-20, FR-23, FR-26 to FR-28, FR-31, FR-34, FR-58 to
  FR-60, FR-63, FR-67 (logic).
- **Verify:** `tests/unit/bulkPlan.test.ts`:
  - top-level drops selected descendants (deep nesting, several branches);
    tree order equals folder order within one folder;
  - destinations exclude selected items, descendants, trashed, detached and
    incompatible containers; `kindConflict` names pages and notebooks;
  - **stored view:** `missing`, `in-trash` (item and ancestor), `detached` for
    a two-item and a three-item stored cycle (the walk ends), visible at the
    root for a missing parent;
  - **ordering:** append after the maximum stored order; equal orders sorted by
    title then id; insert before a present sibling moves over as few
    siblings; a missing insertion sibling appends and returns the note;
  - **tags:** summary by normalized form; `applyTagChange` keeps unrelated tags
    in order, removes every spelling of a removed tag, never adds a second
    copy, and collapses stored duplicates to the first spelling; an item whose
    result equals its stored list is reported unchanged; `tagRows` keeps
    choices when the summary changes, adds new tags as "leave" and keeps a
    chosen tag that no item holds any more;
  - **combined check:** each reversion valid alone but a cycle together (X back
    into A inside Y, Y back into B inside X) → both removed; removing one
    unsafe entry makes another unsafe → removed in the next round; an original
    parent in Trash, missing or detached → unsafe; independent safe entries
    stay; the loop ends for 200 entries;
  - `stampChanges` stamps exactly the stamped fields present in a patch
    (`parentId` or `order` → `place`, `trashedAt` → `trash`); `equalValue` for
    each field.
    `npx vitest run tests/unit/bulkPlan.test.ts`.
- **Done when:** pure and synchronous; check and build pass.

### T3 — Field stamps on all item writers

- **Depends on:** T2.
- **Changes** (design §9.2): `libraryRepository.patchItems` adds key-path
  stamps for stamped fields in `changes`; `createItem` and sample seeding write
  no stamps; `duplicateItems` removes `stamps` from copies;
  `exportService.parseBackup` removes `stamps` from every backup item; backup
  creation omits `stamps`; `importFiles` and `replaceLibrary` write rows
  without stamps; `mergeBackup` adds rows (including re-added deleted ids) and
  "from backup" copies without stamps, and stamps any stamped field it changes
  on an existing item with the merge's operation id; `operations.ts` Save as a
  new note writes no stamps. No behaviour change otherwise.
- **Covers:** FR-42 (existing writers), FR-61, FR-62, NFR-11.
- **Verify:** `tests/unit/bulkStamps.test.ts` (`fake-indexeddb`, AC-33):
  restore from Trash stamps `trash` (and `place` on the root fallback); a
  `lastOpenedAt`, excerpt, rename or configure patch leaves stamps unchanged;
  other fields' stamps are kept; rows from create, seeding, duplicate, import,
  Save as a new note, merge additions, merge copies and replace restore have no
  stamps; a written backup contains no `stamps`; a backup file carrying
  `stamps` is stripped by `parseBackup`; **"undo after delete and backup
  merge"**: an item trashed by a recorded operation, deleted forever and merged
  back under its id has no stamps, and `undoChecked` reports it as a conflict;
  a merge leaves the stamps of unchanged existing items equal. Regression:
  `npx vitest run tests/unit/documentRepository.test.ts tests/unit/backupRevision.test.ts tests/unit/libraryTree.test.ts`.
- **Done when:** existing unit tests pass unchanged; a search for `stamps` in
  every item writer matches the audit table.

### T4 — Checked bulk transactions

- **Depends on:** T2, T3.
- **Changes:** `src/features/library/bulkRepository.ts`: `loadChains`,
  `siblingsAround` (`[parentId+order]` index; root through the `rootOrder` index, schema v5),
  `moveChecked` (all selected ids, optional `beforeId`), `tagsChecked`,
  `favouriteChecked`, `trashChecked`, each through `guardedWrite([items])`,
  returning `BulkOutcome` and Undo entries; `BulkRefused` (design §6–§8).
- **Covers:** FR-20 to FR-23, FR-27 to FR-29, FR-32, FR-35, FR-38 to FR-42,
  FR-44, FR-54 to FR-60.
- **Verify:** `tests/unit/bulkRepository.test.ts` (`fake-indexeddb`):
  - **move** (AC-7, AC-8): ids, documents, revisions, version rows, tags,
    favourites and `updatedAt` unchanged; only `parentId`, `order` and
    `stamps.place` written; appended after the stored children; items already
    in the destination unchanged; a selected descendant carried;
  - **invalid moves** (AC-9): destination missing, trashed, under a trashed
    ancestor, detached, equal to a moving item, inside a moving item (nested by
    a raw write after planning), incompatible kind → `BulkRefused`, nothing
    written;
  - **crossing moves** (AC-10): two connections, X into Y and Y into X released
    by one barrier → exactly one commits, no stored cycle;
  - **selection filtering** (AC-32): a selected descendant moved out of a
    selected container by a raw write on the second connection, gated before
    the transaction starts → moved (and, in a second case, trashed) on its own;
    an unselected item moved into a selected container → not written; outcome
    lists partition the selected ids for every operation;
  - **root and container ordering** (AC-34): two moves to the root and two to
    one container on two connections released by one barrier → distinct orders
    after all existing children and a deterministic final order; a spy on the
    library store proves no in-memory read; root moves read only
    the rows around the position; an insertion sibling moved or deleted before commit →
    appended with the note;
  - **stored ancestors** (AC-35): tags, favourites, move and Trash skip items
    whose container was trashed by a raw write after planning; a stored cycle →
    detached, skipped, refused as a destination, operation finishes; a missing
    parent → visible at the root; a spy shows only item reads, at most selected
    rows plus distinct ancestors;
  - **tags** (AC-12, AC-13, AC-38): deltas on stored tags; a tag written by a
    second connection after planning survives; stored duplicates collapse;
    unchanged items not written; `updatedAt` only on changed items;
  - **favourite and Trash:** explicit values, only changed items written;
    Trash of top-level items only;
  - **vanished items** (AC-16): rows deleted or trashed by a raw write before
    commit are skipped by reason;
  - **metadata only** (AC-17): `documents` and `versions` are not in scope and
    are never accessed;
  - **rollback** (AC-15): `items.update` made to throw on the n-th call, and a
    quota error → nothing written, error rethrown; a generation change →
    `LibraryReplaced`.
    `npx vitest run tests/unit/bulkRepository.test.ts`.
- **Done when:** no bulk write goes through `patchItems` or outside
  `guardedWrite`, and no transaction reads the in-memory library (checked by
  search in review).

### T5 — Conflict-safe Undo transactions

- **Depends on:** T4.
- **Changes:** `undoChecked(record, undoId, mode)` in `bulkRepository.ts` using
  `combinedCheck` for moves; `UndoConflict` (design §9.4–§9.6).
- **Covers:** FR-38, FR-44 to FR-50, FR-63.
- **Verify:** `tests/unit/bulkUndo.test.ts`:
  - for each of move, tags, favourite and Trash: nothing changed → every entry
    reverted and stamps replaced; a later change of one item by a second
    connection → `'all'` writes nothing, `'others'` reverts only the unchanged
    items (AC-22); favourite change-and-change-back conflicts (E25); a rename,
    excerpt sync or `lastOpenedAt` change does not block Undo;
  - move Undo with the original parent trashed, deleted or moved inside the
    item conflicts for that item only (AC-23);
  - **combined cycles** (AC-31): two moves recorded in one operation, then a
    raw write that makes their reversions form a cycle together → both
    conflict, nothing written in `'all'` and in `'others'`, no stored cycle;
  - **partial Undo with interacting changes** (AC-31): first attempt reports a
    conflict; a barrier lets the second connection move an original parent
    under another entry; `'others'` then also refuses that entry and writes
    only the still-safe ones;
  - Trash Undo never changes `parentId` and reports items still hidden under a
    trashed ancestor (AC-24);
  - two concurrent Undo calls on two connections released by one barrier
    revert once (AC-25); a failing write rolls back (AC-15).
    `npx vitest run tests/unit/bulkUndo.test.ts`.
- **Done when:** Undo never writes an entry whose stamp, value or combined
  hierarchy check fails.

### T6 — Library update queue

- **Depends on:** none (uses the existing library store).
- **Changes:** `libraryStore.ts`: `refresh(ids?, { preserve })` serialised on
  one promise chain, reading IndexedDB when each task runs; the pending patch
  overlay for existing optimistic single-item patches; `reloadItems` becomes a
  call to `refresh`; `coordinator.ts` keeps calling it (design §10.1).
- **Covers:** FR-43, FR-65, FR-66 (refresh failure), NFR-13.
- **Verify:** `tests/unit/libraryUpdateQueue.test.ts` (Pinia +
  `fake-indexeddb`, `deferred()` gates around `bulkGet`):
  **"delayed local refresh does not overwrite a newer remote reload"**: a local
  refresh is gated while a second connection writes newer data and a remote
  reload is queued; both complete in either release order and the store shows
  the newer stored row; an in-flight `touchOpened` patch survives a reload and
  disappears when its write fails; a failing refresh rejects only its own task
  and the next task still runs; a full reload replaces the items once.
  `npx vitest run tests/unit/libraryUpdateQueue.test.ts`, then regression
  `npx vitest run tests/unit/coordinationChannel.test.ts tests/unit/documentStoreConflict.test.ts`.
- **Done when:** every in-memory update from storage goes through `refresh`
  (checked by search); existing unit tests pass.

### T7 — Selection store and lifecycle

- **Depends on:** T1, T6.
- **Changes:** `src/features/library/selectionStore.ts` (design §4, §5.3,
  §5.4): state, surface registry, `has`, `notShown`, `orderedIds`, reducer
  wrappers, pruning watcher on `library.items` (not visible: deleted, in Trash,
  under Trash, detached) with a batch announcement for remote removals,
  clearing on reload needed and library replacement, the document-level Esc
  listener with its guards.
- **Covers:** FR-1, FR-6, FR-7, FR-10 to FR-12, NFR-4.
- **Verify:** `tests/unit/selectionStore.test.ts` (Pinia + `fake-indexeddb`):
  shared state between two registered surfaces; not-shown counts per surface;
  pruning after an item is deleted, trashed, placed under a trashed ancestor or
  detached, and not after a move or rename; one announcement per pruned batch;
  cleared on `reload-needed`; Esc ignored inside inputs, textareas,
  contenteditable, menus and dialogs and when `defaultPrevented`; the store
  holds ids only. `npx vitest run tests/unit/selectionStore.test.ts`.
- **Done when:** not yet used by views; check and build pass.

### T8 — Shared bulk operation store and actions

- **Depends on:** T4, T5, T6, T7.
- **Changes:** `src/features/library/bulkStore.ts` (design §6.5): `running`,
  `exporting`, busy state with a 300 ms threshold, the tab-wide Undo registry
  (cap 10, registered at commit), `run`, `runUndo`, `runExport` with
  synchronous single-flight checks; result toasts with the outcome categories,
  notes and Undo (at least 10 s); conflict toast with "Undo the others";
  phase-2 handling (refresh through the queue, announce, toast) that never
  reports "nothing changed"; after Trash, flush pending saves of affected
  loaded documents and `workspace.pruneTabs()`. `useBulkActions.ts` is a thin
  wrapper. `useLibraryActions.trash/trashMany`, `itemActions.ts`,
  `RightPanel.vue` (favourite) and `libraryStore.setTags/toggleFavorite/move`
  delegate to the store.
- **Covers:** FR-13, FR-15 to FR-17, FR-35 to FR-37, FR-40, FR-43 to FR-45,
  FR-47, FR-50 to FR-52, FR-56, FR-57, FR-64, FR-66, NFR-12.
- **Verify:** `tests/unit/bulkActions.test.ts` (Pinia + `fake-indexeddb`, toast
  and announce stubbed):
  - **"simultaneous actions run once"** (AC-37): two `useBulkActions()`
    instances call Trash in one `Promise.all` → one transaction; Trash and a
    move from two entry points → the second returns `null`; a running Undo
    blocks a new operation; both instances see the same `running` and the same
    Undo record;
  - memory changes only after commit and not at all on a pre-commit failure;
  - **post-commit failure** (AC-36): `refresh` made to reject after commit →
    success toast with counts and Undo, a full reload queued, never "nothing
    was changed"; an `announce` failure gives the same report;
  - all selected ids are passed to the repository, in tree order (AC-32);
  - selection kept after move, tags and favourite; trashed items dropped after
    Trash; announcements contain only ids, split under 1 KB for 1,000 ids
    (AC-21); the 11th operation releases the oldest record; Undo used twice
    reverts once;
  - **"Trash keeps busy documents open"**: a loaded document with pending
    edits is flushed before its tab is pruned; busy or unsaved tabs stay open
    (FR-36).

  Regression:
  `npm run test:e2e -- tests/e2e/library.spec.ts --grep "several library items"`.

- **Done when:** no component or composable holds its own operation flag or
  Undo list (checked by search); the existing selection, export and Trash test
  passes unchanged.

### T9 — Browser on the shared selection and toolbar

- **Depends on:** T8.
- **Changes:** `LibraryBrowser.vue` uses the selection store and registers its
  surface; the folder watcher no longer clears the selection;
  `SelectionToolbar.vue` (browser variant: Select all, count with not shown,
  Move, Tags, Favourites, Export, Trash, Clear; overflow menu by width) bound to
  `bulkStore`; Ctrl/Cmd+A in the browser body; export passes ids in tree order;
  Trash confirmation with the not-shown count.
- **Covers:** FR-1 to FR-3, FR-5, FR-7, FR-9, FR-10, FR-14 to FR-16, FR-34,
  FR-35, FR-64.
- **Verify:** create `tests/e2e/library-bulk.spec.ts` with **"pointer
  selection in the browser"** (AC-2 browser part), **"selection survives
  navigation, collapse and search"** (AC-4 browser part) and **"export and
  Trash from both toolbars"** (browser part, AC-26: one-folder export file name
  as today; double click exports once; Trash with not-shown items asks with the
  count; Undo restores). Run
  `npm run test:e2e -- tests/e2e/library-bulk.spec.ts tests/e2e/library.spec.ts`.
- **Done when:** the browser behaves as before for one-folder selections.

### T10 — Tree multi-selection and sidebar toolbar

- **Depends on:** T9.
- **Changes:** `LibraryTree.vue`: checkbox in the icon slot, Ctrl/Cmd+click and
  Shift+click, Space, Shift+Space, Shift+Arrow, Ctrl/Cmd+A, Delete through
  `bulkStore`, `aria-multiselectable`, `aria-selected` for selection,
  `aria-current="page"` for the active document, selected styles (design §13);
  surface registration (rows, and matches only while searching).
  `LibrarySidebar.vue`: sidebar toolbar variant in place of the footer.
- **Covers:** FR-1 to FR-9, FR-14, FR-16, FR-34, FR-64.
- **Verify:** add to `library-bulk.spec.ts`: **"selection is shared between
  the browser and the tree"** (AC-1), **"pointer selection in the tree"**
  (AC-2 tree part, plain click opens without changing the selection),
  **"tree keyboard selection"** (AC-3, including search mode and Esc in the
  search field and the editor), **"tree selection states and labels"** (AC-5),
  the tree part of **"export and Trash from both toolbars"** (AC-26:
  cross-folder export once each in tree order), and **"simultaneous actions
  from both toolbars run once"** (AC-37: Trash clicked in both toolbars in one
  `Promise.all`, then the toolbar and Delete; one confirmation, one toast, one
  Undo). Run
  `npm run test:e2e -- tests/e2e/library-bulk.spec.ts --grep "tree|shared|toolbars"`,
  then regression `npm run test:e2e -- tests/e2e/library.spec.ts tests/e2e/workspace.spec.ts`.
- **Done when:** drag and drop, rename (F2), arrows, Enter and context menus
  behave as before.

### T11 — Move dialog, single move, drag and drop and page reordering

- **Depends on:** T9, T10.
- **Changes:** `MoveDialog.vue` takes `ids: string[]`, loads asynchronously,
  computes destinations with `bulk.destinations`, filters itself, renders at
  most 100 rows, explains kind conflicts, recomputes on reload and closes if
  the selection empties; confirm whether `Command` can disable its own filter
  (otherwise `Combobox` with `ignore-filter`); the single-item Move to…,
  `LibraryTree` drag and drop and `useNotebooks` page reordering call
  `bulkStore.run('move', …)` with `beforeId` where they insert;
  `libraryStore.move` and its in-memory `reorder`/`nextOrder` writes are
  removed.
- **Covers:** FR-18 to FR-25, FR-42 (renumbered siblings), FR-53, FR-60,
  FR-64.
- **Verify:** unit in `bulkRepository.test.ts`: drag and drop refuses a
  destination nested inside the dragged item by another connection, and stamps
  renumbered siblings (AC-11). Browser in `library-bulk.spec.ts`: **"bulk move
  keeps content, order and history"** (AC-7, AC-8: open a moved note and check
  its text; History still lists its versions; one Undo), **"invalid
  destinations are not offered"** (AC-9). Run
  `npm run test:e2e -- tests/e2e/library-bulk.spec.ts --grep "move|destinations"`,
  then `npm run test:e2e -- tests/e2e/library.spec.ts --grep "dragging"` and the
  test that reorders handwritten pages:
  `npm run test:e2e -- tests/e2e/notebooks.spec.ts --grep "inherit and override"`.
- **Done when:** the existing drag-and-drop and page reordering tests pass
  unchanged.

### T12 — Bulk tags dialog

- **Depends on:** T9.
- **Changes:** `TagsDialog.vue` takes `ids: string[]`, loads asynchronously,
  shows rows from `bulk.tagRows(summary, choices)` with tri-state toggles
  (leave, add to all, remove from all), an add field with suggestions; keeps
  `choices` across reloads; closes if the selection empties; saving calls
  `bulkStore.run('tags', …)` with a `TagChange` built from the choices;
  single-item Edit tags… uses it with one id.
- **Covers:** FR-26 to FR-30, FR-53, FR-67.
- **Verify:** browser in `library-bulk.spec.ts`: **"bulk tags add, remove and
  leave mixed tags"** (AC-12) and **"concurrent tag change keeps the other
  tab's tag"** (AC-13, two pages). Run
  `npm run test:e2e -- tests/e2e/library-bulk.spec.ts --grep "tag"`.
- **Done when:** the single-item tag flow works as before for one tab.

### T13 — Bulk favourites

- **Depends on:** T9.
- **Changes:** Favourites control in both toolbars (Add, Remove, or both with
  "k of N"); item menus and the right panel call `bulkStore.run('favourite', …)`
  with their label's value.
- **Covers:** FR-31 to FR-33.
- **Verify:** browser **"bulk favourites with a mixed selection"** (AC-14,
  includes Undo, the Favourites section count and the right panel action). Run
  `npm run test:e2e -- tests/e2e/library-bulk.spec.ts --grep "favourites"`.
- **Done when:** the single-item favourite action behaves as before for one tab.

### T14 — Multiple tabs

- **Depends on:** T11, T12, T13.
- **Changes:** fixes found by the two-page tests only; announcement, queue and
  pruning paths are already in place from T6–T8.
- **Covers:** FR-11, FR-12, FR-36, FR-53 to FR-56, FR-67, NFR-1.
- **Verify:** add to `library-bulk.spec.ts` (two pages in one context):
  **"crossing moves in two tabs leave no cycle"** (AC-10 browser),
  **"remote deletion removes items from the selection"** (AC-18, with an open
  Tags dialog that updates, and one that closes when the selection empties),
  **"remote moves and renames keep the selection"** (AC-19), **"stale tab
  without messages keeps newer tags and forms no cycle"** (AC-20: init script
  removes `BroadcastChannel` and drops `storage` listeners in B, as in
  `multi-tab.spec.ts`), **"vanished items are skipped"** (AC-16 browser),
  **"undo after later changes in another tab"** (AC-22 browser: tags and
  Trash), **"selected descendant moved out in another tab moves on its own"**
  (AC-32 browser: B selects a folder and one of its notes, A drags the note
  elsewhere, B moves the selection; the note goes to the destination and the
  toast counts add up) and **"tag choices survive a remote tag change"** (AC-38
  browser: B opens Tags and chooses "remove old"; A adds "draft"; B's summary
  shows "draft" and keeps "remove old"; after saving, items have "draft" and
  not "old"). Run
  `npm run test:e2e -- tests/e2e/library-bulk.spec.ts --grep "tabs|remote|stale|vanished|undo after|another tab"`,
  then regression
  `npm run test:e2e -- tests/e2e/multi-tab.spec.ts --grep "title|deleting|trash"`.
- **Done when:** every two-page test passes and the F001 regressions are
  unchanged.

### T15 — Large libraries, responsive layout and performance

- **Depends on:** T10, T11, T12, T13.
- **Changes:** fixes found by measurement only.
- **Covers:** FR-8, FR-9, FR-17, FR-25, NFR-2 to NFR-8.
- **Verify:** browser **"large library selection and bulk operations"**
  (AC-28: 10,000 seeded items; select all, a Shift range and clear measured
  with `performance.now()` around the action until the count updates; commit
  times of a 1,000-item tag change, a move into a container, a move to the root
  and Trash; picker renders at most 100 rows);
  **"bulk toolbars at phone, tablet and desktop widths"** (AC-29: 320, 768 and
  1280 px; every action reachable; bounding boxes of the header, footer and
  rows unchanged when the selection appears). Light and dark screenshots of
  selected and active rows are compared against new baselines created with
  `--update-snapshots` only after the user approves them. Entry chunk size
  from `npm run build` (AC-30). Run
  `npm run test:e2e -- tests/e2e/library-bulk.spec.ts --grep "large library|widths"`,
  then `npm run test:e2e -- tests/e2e/responsive.spec.ts tests/e2e/visual.spec.ts`.
  Record results, with the machine description, in `docs/verification.md`.
- **Result:** the large-library test is in `tests/e2e/library-scale.spec.ts`
  (it needs tracing off and the production build, so it is kept apart from
  the functional spec); the widths test is "toolbars at phone, tablet and
  desktop widths" in `library-bulk.spec.ts`. New light and dark baselines of
  selected rows were not created: they need the user's approval first, and the
  existing visual baselines still pass. The final code
  met NFR-2 and the 1,000-item part of NFR-3 in 6 of 6 runs (selection
  medians 12–18 ms, operations at most 195 ms). The user approved these
  results: the budget is verified under the tested conditions, not under
  heavy load. The single-item part of NFR-3 was measured afterwards: moves
  into a folder pass, but 5 of 20 moves to the root took over 100 ms. The
  schema v5 root order index fixed this: 0 of 384 commits over 100 ms, with
  10 or 10,010 root items. Fractional
  positions and the `[parentId+order]` index then did the same for reorders and
  for folders with 10,000 items: 0 of 690 commits over, slowest 9 ms. The user
  approved two exceptions, recorded under D25.
- **Done when:** NFR-2 and NFR-3 are met. A miss is fixed, or recorded with
  its measurement and cause and explicitly approved by the user as a
  deviation; without that approval the task is not done and the merge gate
  does not hold.

### T16 — Final verification and documentation

- **Depends on:** T1–T15.
- **Changes:** Archify diagrams (design §16): new `library-selection-flow` and
  `bulk-operation-flow`, updated `component-architecture`,
  `database-relationships`, `import-export-flow` and
  `multi-tab-coordination-flow`, with sources and exports;
  `docs/architecture.md` (multi-select section, known gaps),
  `docs/requirements.md`, `docs/verification.md`, `README.md` if affected;
  keyboard shortcut reference in `shortcuts.ts` (Space, Shift+Space,
  Shift+Arrow, Ctrl/Cmd+A); check that comments follow the guidelines (no
  requirement, task or feature IDs); check F002 in `docs/tasks.md` only when
  the merge gate holds.
- **Verify:** `git merge-base --is-ancestor b2d9bc7 HEAD`;
  `npx prettier --check docs specs README.md`, `npm run check`,
  `npm run build`; then the relevant browser specs in one run with 2 workers:
  `npm run test:e2e -- tests/e2e/library-bulk.spec.ts tests/e2e/library.spec.ts tests/e2e/workspace.spec.ts tests/e2e/responsive.spec.ts`
  (AC-27), and `npm run test:e2e -- tests/e2e/multi-tab.spec.ts --grep "title|deleting|trash"`.
  The full suite runs only if the user asks. Report every acceptance criterion
  with its result.

### Dependency overview

```text
T1 ─────┐
T6 ─────┴─ T7 ─────┐
T2 ── T3 ── T4 ── T5 ┴─ T8 ── T9 ─┬─ T10 ─┬─ T11 ─┐
                                   ├───────┼─ T12 ─┼─ T14 ─┐
                                   └───────┴─ T13 ─┤       ├─ T16
                                                   └─ T15 ─┘
```

T7 depends on T1 and T6; T8 on T4–T7; T11 on T9 and T10; T12 and T13 on T9;
T14 on T11–T13; T15 on T10–T13; T16 on everything.

## 4. Acceptance criteria and merge gate

AC-1 to AC-39 are defined in [spec.md §9](spec.md#9-acceptance-criteria).

- **Mandatory:** every criterion. The part of AC-28 that checks the picker cap
  verifies FR-25 (SHOULD) and may carry a recorded reason instead.
- **Performance:** NFR-2 and NFR-3 are mandatory budgets checked by AC-28
  and AC-39. A miss fails the criterion unless the user explicitly approves the recorded deviation
  (measurement, machine, cause). "Recorded with a follow-up" alone is not
  enough.
- **Merge gate (met):** F001 approved for `main` and still in the ancestry
  (`git merge-base --is-ancestor`); T1–T16 done; every criterion passing or, for
  AC-28 and AC-39 only, an approved deviation; T15 measurements recorded; the shared
  definition of done in `docs/tasks.md` holding.

## 5. Testing strategy

### 5.1 Layers

| Layer             | Tool                               | Covers                                                                                                         |
| ----------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Pure logic        | Vitest                             | Selection reducer, planning, stored view, ordering, tag deltas and duplicates, combined Undo check, stamps.    |
| Storage           | Vitest + `fake-indexeddb`          | Checked transactions, Undo, stamp audit, backups, two-connection races, rollback.                              |
| Stores            | Vitest + Pinia + `fake-indexeddb`  | Update queue, selection lifecycle and pruning, tab-wide operation store, Undo registry, announcements, phases. |
| Browser, one tab  | Playwright                         | Pointer and keyboard selection, toolbars, dialogs, export and Trash, accessibility, simultaneous actions.      |
| Browser, two tabs | Playwright, one context, two pages | Remote changes, invalidation, crossing moves, stale tabs, Undo after remote changes, filtering, tag choices.   |
| Regression        | Existing specs                     | `library`, `workspace`, `responsive`, `visual`, notebooks page reordering, F001 library-related `multi-tab`.   |
| Measurement       | Build output, timings              | NFR-2, NFR-3, NFR-5.                                                                                           |

### 5.2 Deterministic races and failures

- **Two connections** to one `fake-indexeddb` database stand for two tabs in
  unit tests; both run checked transactions released by one `barrier(2)`.
- **Changes before the transaction starts** are made with a raw write on the
  second connection after planning and before the transaction (a `deferred()`
  gate at the repository boundary). Nothing awaits a test promise inside a
  transaction, which would commit it early.
- **Changes between Undo attempts** are made while the test holds the
  conflict result, before calling `'others'`.
- **Queue races** gate `bulkGet` with `deferred()` and release the gates in
  both orders.
- **Failure injection** wraps `items.update` to throw on the n-th call, or
  throws a `QuotaExceededError`, inside the transaction, so the abort path is
  real; post-commit failures reject `refresh` or `announce` after the
  transaction resolves.
- **Browser races** start both actions in one `Promise.all` and assert
  order-independent outcomes (exactly one committed move, one toast, no
  cycle).
- **No messages** is simulated with the init script used by
  `multi-tab.spec.ts` (remove `BroadcastChannel`, drop `storage` listeners).
- **Timers** (busy threshold, Undo lifetime) use Vitest fake timers.

### 5.3 Playwright spec

File: `tests/e2e/library-bulk.spec.ts` (created in T9, extended through T15).
Each test has its own context; two-page tests open two pages in it. Waiting
uses visible state (count text, toasts, tree rows), never fixed delays.

| Test name                                                      | AC           | Task    |
| -------------------------------------------------------------- | ------------ | ------- |
| pointer selection in the browser                               | AC-2         | T9      |
| selection survives navigation, collapse and search             | AC-4         | T9      |
| export and Trash from both toolbars                            | AC-25, AC-26 | T9, T10 |
| selection is shared between the browser and the tree           | AC-1         | T10     |
| pointer selection in the tree                                  | AC-2         | T10     |
| tree keyboard selection                                        | AC-3         | T10     |
| tree selection states and labels                               | AC-5         | T10     |
| simultaneous actions from both toolbars run once               | AC-37        | T10     |
| bulk move keeps content, order and history                     | AC-7, AC-8   | T11     |
| invalid destinations are not offered                           | AC-9         | T11     |
| bulk tags add, remove and leave mixed tags                     | AC-12        | T12     |
| concurrent tag change keeps the other tab's tag                | AC-13        | T12     |
| bulk favourites with a mixed selection                         | AC-14        | T13     |
| crossing moves in two tabs leave no cycle                      | AC-10        | T14     |
| remote deletion removes items from the selection               | AC-18        | T14     |
| remote moves and renames keep the selection                    | AC-19        | T14     |
| stale tab without messages keeps newer tags and forms no cycle | AC-20        | T14     |
| vanished items are skipped                                     | AC-16        | T14     |
| undo after later changes in another tab                        | AC-22        | T14     |
| selected descendant moved out in another tab moves on its own  | AC-32        | T14     |
| tag choices survive a remote tag change                        | AC-38        | T14     |
| large library selection and bulk operations                    | AC-28        | T15     |
| bulk toolbars at phone, tablet and desktop widths              | AC-29        | T15     |

### 5.4 Unit test files

| File                                    | Tasks   | AC                                                         |
| --------------------------------------- | ------- | ---------------------------------------------------------- |
| `tests/unit/librarySelection.test.ts`   | T1      | AC-6                                                       |
| `tests/unit/bulkPlan.test.ts`           | T2      | AC-9 (planning), AC-12, AC-31, AC-34, AC-35, AC-38 (logic) |
| `tests/unit/bulkStamps.test.ts`         | T3      | AC-33                                                      |
| `tests/unit/bulkRepository.test.ts`     | T4, T11 | AC-7 to AC-13, AC-15 to AC-17, AC-32, AC-34, AC-35, AC-38  |
| `tests/unit/fractionalOrder.test.ts`    | T4      | AC-39                                                      |
| `tests/unit/bulkUndo.test.ts`           | T5      | AC-15, AC-22 to AC-25, AC-31, AC-33                        |
| `tests/unit/libraryUpdateQueue.test.ts` | T6      | AC-36                                                      |
| `tests/unit/selectionStore.test.ts`     | T7      | AC-4 (clearing), AC-6, AC-18 (pruning)                     |
| `tests/unit/bulkActions.test.ts`        | T8      | AC-15, AC-21, AC-25, AC-26 (FR-36), AC-32, AC-36, AC-37    |

### 5.5 Deterministic tests added in revision 2

| Scenario                                                 | Unit test (file → case)                                        | Browser test                                                  | AC    |
| -------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------- | ----- |
| Combined Undo cycles                                     | bulkPlan → combined check; bulkUndo → combined cycles          | —                                                             | AC-31 |
| Partial Undo with interacting hierarchy changes          | bulkUndo → partial Undo with interacting changes               | —                                                             | AC-31 |
| Selected descendants moved before the transaction starts | bulkRepository → selection filtering                           | selected descendant moved out in another tab moves on its own | AC-32 |
| Undo after delete plus backup restore                    | bulkStamps → undo after delete and backup merge                | —                                                             | AC-33 |
| Root ordering under concurrency                          | bulkRepository → root and container ordering                   | —                                                             | AC-34 |
| Metadata actions on descendants of trashed containers    | bulkRepository → stored ancestors                              | —                                                             | AC-35 |
| Delayed local updates racing remote reloads              | libraryUpdateQueue → delayed local refresh does not overwrite… | —                                                             | AC-36 |
| Simultaneous actions from both toolbars                  | bulkActions → simultaneous actions run once                    | simultaneous actions from both toolbars run once              | AC-37 |
| Remote tag updates while choices are pending             | bulkPlan → `tagRows` keeps choices                             | tag choices survive a remote tag change                       | AC-38 |
| Existing duplicate tags                                  | bulkPlan → `applyTagChange` duplicates; bulkRepository → tags  | —                                                             | AC-38 |

### 5.6 Coverage of the requested test areas

| Area                                         | Unit                                   | Browser                                                    |
| -------------------------------------------- | -------------------------------------- | ---------------------------------------------------------- |
| Selection consistency, browser and tree      | selectionStore                         | selection is shared…                                       |
| Keyboard and pointer interactions            | librarySelection, selectionStore (Esc) | pointer selection… (both), tree keyboard selection         |
| Invalid and circular moves                   | bulkPlan, bulkRepository, bulkUndo     | invalid destinations…, crossing moves…                     |
| Parent and descendant selections             | bulkPlan, bulkRepository               | bulk move keeps content…, selected descendant moved out…   |
| Bulk tag and favourite changes               | bulkPlan, bulkRepository               | bulk tags…, bulk favourites…, tag choices survive…         |
| Transaction rollback on failure              | bulkRepository, bulkUndo, bulkActions  | —                                                          |
| Concurrent metadata changes from another tab | bulkRepository (two connections)       | concurrent tag change…, stale tab without messages…        |
| Selection invalidation after remote deletion | selectionStore                         | remote deletion removes items…                             |
| Undo after subsequent metadata changes       | bulkUndo, bulkStamps                   | undo after later changes in another tab                    |
| In-memory consistency and shared state       | libraryUpdateQueue, bulkActions        | simultaneous actions from both toolbars run once           |
| Export and Trash regressions                 | bulkActions                            | export and Trash from both toolbars, library.spec          |
| Large libraries and responsive layouts       | bulkPlan (picker cap)                  | large library…, bulk toolbars at … widths, responsive spec |

### 5.7 Edge cases and where they are tested

| Edge case (spec §8)             | Unit                           | Browser                                  |
| ------------------------------- | ------------------------------ | ---------------------------------------- |
| E1 tree then browser            | selectionStore                 | selection is shared…                     |
| E2, E3 collapse, search         | librarySelection               | selection survives navigation…           |
| E4 anchor not shown             | librarySelection               | pointer selection in the tree            |
| E5 select all while searching   | librarySelection               | tree keyboard selection                  |
| E6 Esc in editor or field       | selectionStore                 | tree keyboard selection                  |
| E7 parent and descendants       | bulkPlan, bulkRepository       | bulk move keeps content…                 |
| E8, E10 invalid destination     | bulkRepository                 | invalid destinations…                    |
| E9 crossing moves               | bulkRepository                 | crossing moves in two tabs…              |
| E11 incompatible kinds          | bulkPlan                       | invalid destinations…                    |
| E12 already in destination      | bulkRepository                 | bulk move keeps content…                 |
| E13 vanished items              | bulkRepository                 | vanished items are skipped               |
| E14 concurrent tag added        | bulkRepository                 | concurrent tag change…                   |
| E15 tag already present         | bulkPlan                       | bulk tags…                               |
| E16 mixed favourites            | bulkPlan                       | bulk favourites…                         |
| E17 failure halfway             | bulkRepository, bulkActions    | —                                        |
| E18–E25 Undo conflicts          | bulkUndo                       | undo after later changes…                |
| E26, E27 remote changes         | selectionStore                 | remote deletion…, remote moves…          |
| E28 no messages                 | bulkRepository                 | stale tab without messages…              |
| E29 library replaced            | bulkRepository, selectionStore | — (covered by F001 tests)                |
| E30 Trash with busy document    | bulkActions                    | multi-tab regression                     |
| E31 double export               | bulkActions                    | export and Trash from both toolbars      |
| E32 cross-folder export         | bulkPlan                       | export and Trash from both toolbars      |
| E33 hidden items in Trash       | —                              | export and Trash from both toolbars      |
| E34, E35 large library          | —                              | large library…                           |
| E36 older build                 | bulkUndo (raw write)           | —                                        |
| E37 drag and drop refused       | bulkRepository                 | —                                        |
| E38 handwritten pages moved     | bulkRepository                 | —                                        |
| E39 selection empties in dialog | —                              | remote deletion removes items…           |
| E40 Undo record cap             | bulkActions                    | —                                        |
| E41 combined Undo cycle         | bulkPlan, bulkUndo             | —                                        |
| E42 change between attempts     | bulkUndo                       | —                                        |
| E43 descendant moved out        | bulkRepository                 | selected descendant moved out…           |
| E44 item moved into container   | bulkRepository                 | —                                        |
| E45 delete and backup merge     | bulkStamps                     | —                                        |
| E46 concurrent root moves       | bulkRepository                 | —                                        |
| E47 trashed container           | bulkRepository                 | —                                        |
| E48 stored cycle                | bulkPlan, bulkRepository       | —                                        |
| E49 missing parent              | bulkPlan, bulkRepository       | —                                        |
| E50 local and remote race       | libraryUpdateQueue             | —                                        |
| E51 post-commit failure         | bulkActions                    | —                                        |
| E52 both toolbars, Delete key   | bulkActions                    | simultaneous actions from both toolbars… |
| E53 tag choices and reload      | bulkPlan                       | tag choices survive…                     |
| E54 stored duplicate tags       | bulkPlan, bulkRepository       | —                                        |
| E55 insertion target moved      | bulkPlan, bulkRepository       | —                                        |

### 5.8 Not covered automatically

- Firefox and Safari (Playwright here runs Chromium); manual check in T15.
- Screen-reader walkthroughs: role and name assertions only; full walkthroughs
  belong to F015.
- Real touch hardware: `hasTouch` emulation only.
- A real older Paperleaf build: simulated with raw IndexedDB writes.
- Browser-level races for combined Undo cycles, root ordering and the update
  queue: their timing cannot be controlled through the interface, so they are
  covered by deterministic unit tests on several connections.

## 6. Risks

| Risk                                                                     | Mitigation                                                                                                                                                                            |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Space changing from "open" to "toggle" in the tree surprises users       | Enter still opens; the shortcut reference lists both; decided in spec Q1.                                                                                                             |
| A kept selection hides items from view and leads to unintended Trash     | "M not shown" count in both toolbars; Trash always confirms when not-shown items are included; Undo.                                                                                  |
| Many `update` calls in one transaction exceed the 1 s budget             | Resolved: writes are one `bulkPut` of rows read and merged in the same transaction; unchanged items are skipped. 1,000-item operations took at most 195 ms on the final code.         |
| Reading root siblings through the `kind` index is slow in large roots    | Resolved: the `kind` scan read every note (~1 s); the `rootOrder` index (schema v5) reads only the rows around the position. One item: at most 74 ms with 10,010 root items or fewer. |
| Reading ancestor chains level by level adds round trips for deep trees   | One `bulkGet` per level with each id read once; library depth is small; included in the T15 timings.                                                                                  |
| Rendering every row of a large browser folder slows selection            | Found in T15: folders over 150 items render only rows near the viewport, list and grid.                                                                                               |
| The update queue delays a refresh behind a slow full reload              | Full reloads are rare (revalidation); the queue holds no lock on IndexedDB; measured indirectly by the selection and operation timings.                                               |
| The command list cannot disable its built-in filtering                   | Confirmed: it cannot. The picker uses the Reka `Listbox` parts that `Command` is built on, with its own filtering.                                                                    |
| Stamps grow item rows                                                    | Four short ids at most per item; only on items changed by F002-era writers; backups carry none.                                                                                       |
| Older builds change values without stamps or write cycles                | Value comparison catches every change except writing back the exact same value; cycles make items detached and skipped, never repaired (spec §7).                                     |
| Toolbars overflow on small screens                                       | Width-based overflow menu; AC-29 checks 320 px.                                                                                                                                       |
| Changing `aria-selected` semantics breaks a test or a user's expectation | Only `LibraryTree.vue` uses it for the active row; AC-5 covers the new meaning; F015 repeats walkthroughs.                                                                            |

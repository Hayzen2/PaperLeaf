# F002: Library Bulk Actions — Design

Status: **Complete (revision 3). Merged into `main`** (pull request
[#2](https://github.com/Hayzen2/PaperLeaf/pull/2), merge commit `3bf915f`).
Revision 3 records what changed during implementation (§17).
Requirements:
[spec.md](spec.md). Tasks and tests:
[implementation-plan.md](implementation-plan.md). Baseline descriptions refer
to the F001 build on `feat/001-multi-tab-editing` (commit `b2d9bc7`, an
ancestor of `feat/002-library-bulk-actions`).

Revision 2 keeps the architecture, scope and schema v4, and corrects: the
selection passed to transactions (§6.2), stored ancestor checks for every
operation (§7.1), ordering from stored records only (§7.4), insertion targets
(§7.5), the combined hierarchy check for Undo (§9.5), stamp rules for every
item writer including backups (§9.2), the duplicate tag rule and tag choices
(§8.1), one tab-wide operation state (§6.5), the library update queue (§10.1)
and failure phases (§11).

## 1. Summary

| Concern      | Mechanism                                                                                                                                                                                                                                 | Guarantees                                                                                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Selection    | One Pinia store of item ids per tab, shared by the browser and the tree; pure reducer functions for toggle, range, select all and pruning.                                                                                                | Both surfaces always show the same selection; selection never opens documents.                     |
| Bulk changes | One `guardedWrite` transaction over `items` per operation. It receives every selected id, reads the stored rows and their ancestor chains, classifies each item, recomputes top-level items, and computes every write from stored values. | Atomic; no stale values; no cycles or invalid nesting across tabs; no document reads or writes.    |
| Undo         | Per-field stamps (`stamps.favorite`, `.tags`, `.place`, `.trash`) set to the operation id. Undo reverts an entry only if stamp and value still match and, for moves, the combined resulting hierarchy is valid.                           | Undo never overwrites a later change and never commits a cycle; repeated Undo is a no-op.          |
| Shared state | One tab-wide Pinia store for the running operation, the running export and the Undo registry, used by every entry point.                                                                                                                  | One operation at a time per tab, whatever starts it.                                               |
| Memory sync  | One serialized library update queue. Own results and remote reloads both re-read IndexedDB inside it.                                                                                                                                     | The in-memory library never moves back to an older stored state.                                   |
| Other tabs   | Existing `items-changed` / `items-deleted` announcements and F001 revalidation; the selection store prunes items that stop being visible.                                                                                                 | Other tabs refresh and drop vanished items from their selection; correctness never needs messages. |

Schema v5 adds two indexes (§14). No store, dependency, worker or
polling timer is added. The dialogs and the transaction module load on first use.

## 2. Review of the current implementation

Findings from the source that shape the design (problem numbers from spec
§1.2):

- **Selection** lives in `LibraryBrowser.vue` as a component `ref<Set>` with an
  anchor, scoped to the open folder (`watch(folderId, clearSelection)`). The
  tree has none, and its rows set `aria-selected` from `workspace.activeId`
  (P1).
- **Writes.** `libraryStore.patch()` applies changes in memory, then
  `patchItems()` runs `db.items.update(id, changes)` in a `guardedWrite`
  transaction. The values come from memory: `toggleFavorite` negates
  `item.favorite`, `setTags` writes the array the dialog started with, `move`
  validates with `moveError(index, …)` and computes sibling orders with
  `reorder(index, …)` from the in-memory index (P5, P6).
- **Cycles are invisible.** `indexItems` places an item at the root only when
  its parent is missing. Items in a cycle have parents, so no root reaches
  them and `flattenTree` never shows them (P5).
- **Trash.** `trashMany` loops `moveToTrash(id)`, one transaction per item
  (P3). Its Undo calls `restore(id)`, which writes `trashedAt: null` and may set
  `parentId: null` (P4).
- **Memory updates race.** `patch()` updates memory before its write, and the
  coordinator's `reloadItems(ids)` replaces rows when it finishes. Neither is
  ordered against the other (P9).
- **Item writers** (audited for stamps, §9.2): `createItem`, `duplicateItems`
  (spreads the source row), `patchItems`, `writeTitle`, `loadLibrary` (legacy
  normalization and sample seeding), `importFiles`, `mergeBackup` (adds
  backup rows as they are, spreads them into "from backup" copies, and updates
  title, excerpt, words and `updatedAt` of replaced documents),
  `replaceLibrary` (bulk-writes backup rows), `operations.ts` (recovery's Save
  as a new note adds a row; recovery updates excerpt and words). Every restore
  path goes through `parseBackup`.
- **Other entry points** that change stamped fields: `useNotebooks.ts`
  reorders handwritten pages through `library.move` with a position;
  `RightPanel.vue` toggles the favourite.
- **Export** (`exportService.collect`) takes ids in the given order and exports
  nested selections once. The browser passes the folder's display order.
- **Tokens.** `--selected` and `--sidebar-accent` have the same value, so the
  selected state cannot be shown by background colour alone next to the active
  row (§13).
- **IndexedDB.** Root items have `parentId: null`, which IndexedDB does not
  index. The `kind` index exists and covers every row (§7.4).

## 3. Architecture

```mermaid
flowchart LR
  subgraph Views
    B["LibraryBrowser.vue"]
    T["LibraryTree.vue"]
    TB["SelectionToolbar.vue<br/>(browser and sidebar)"]
    MD["MoveDialog.vue (ids[])"]
    TD["TagsDialog.vue (ids[])"]
    O["Item menus, RightPanel,<br/>page reordering, Delete key"]
  end
  subgraph Application
    SS["selectionStore.ts<br/>(ids only)"]
    SEL["selection.ts (pure)"]
    BS["bulkStore.ts<br/>(tab-wide operation state,<br/>Undo registry)"]
    PL["bulk.ts (pure planning,<br/>stored hierarchy, stamps)"]
    LS["libraryStore.ts<br/>(library update queue)"]
  end
  subgraph Persistence
    BR["bulkRepository.ts<br/>(checked transactions)"]
    GW["guardedWrite.ts (F001)"]
    DB[("IndexedDB items + meta")]
  end
  CO["coordinator.ts (F001)"]
  B & T --> SS
  TB & MD & TD & O --> BS
  SS --> SEL
  BS --> PL
  BS --> BR --> GW --> DB
  BR --> PL
  BS -- "refresh(written ids)" --> LS
  BS -- "announce items-changed" --> CO
  CO -- "refresh(ids)" --> LS
  LS -- "items" --> SS
```

### 3.1 Modules

```text
src/features/library/
├── selection.ts            # NEW pure: toggle, range, select all shown, prune, not-shown count
├── selectionStore.ts       # NEW Pinia: ids, anchor, surface registry, pruning watcher, Esc
├── bulk.ts                 # NEW pure: stored hierarchy view, top-level items, tree order,
│                           #     destinations, tag and favourite summaries, tag changes,
│                           #     order placement, combined Undo validation, stamp helpers
├── bulkRepository.ts       # NEW checked transactions (loaded on first use)
├── bulkStore.ts            # NEW Pinia: running operation, running export, Undo registry,
│                           #     busy state, result and failure reporting
├── useBulkActions.ts       # NEW thin composable over bulkStore for components
├── bulkMessages.ts         # NEW wording of results, failures and Undo conflicts
├── undoCountdown.ts        # NEW pausable 10-second Undo countdown (hover and focus)
├── SelectionToolbar.vue    # NEW toolbar, variants 'browser' (bottom bar) and 'tree' (footer)
├── TrashConfirmDialog.vue  # NEW AlertDialog for Trash confirmation (Q5), mounted once
├── SelectCheckbox.vue      # NEW single-element checkbox for rows and "Select all"
├── useRowWindow.ts         # NEW rows near the viewport for large browser folders
├── LibraryBrowser.vue      # selection moved to the store; bottom toolbar; windowed rows
├── LibraryTree.vue         # multi-select rows, checkbox in the icon slot, keyboard, ARIA;
│                           #     drag and drop through bulkStore
├── LibrarySidebar.vue      # sidebar toolbar in place of the footer while selecting
├── MoveDialog.vue          # ids or the selection; Reka Listbox with own filtering, 100-row cap
├── TagsDialog.vue          # ids or the selection; tri-state rows; choices kept across reloads
│                           #     (both dialogs are mounted once in WorkspaceShell, async)
├── itemActions.ts          # single-item actions call bulkStore with one id
├── useLibraryActions.ts    # trash/trashMany/move delegate to bulkStore
├── libraryRepository.ts    # patchItems stamps; createItem/duplicateItems write no stamps
├── libraryStore.ts         # library update queue: refresh(ids), pending patch overlay;
│                           #     move/setTags/toggleFavorite delegate to bulkStore
├── tree.ts                 # unchanged rules (canContain, compareSiblings, reorder) reused
└── types.ts                # + LibraryItem.stamps
src/features/export/
├── exportService.ts        # backups written without stamps; parseBackup strips stamps;
│                           #     importFiles writes no stamps
└── mergeBackup.ts          # rows added without stamps; fresh stamps for changed stamped fields
src/features/notebooks/useNotebooks.ts      # page reordering through bulkStore
src/features/workspace/RightPanel.vue       # favourite through bulkStore
src/features/workspace/WorkspaceShell.vue   # hosts the dialogs and the selection live region
src/features/documents/coordinator.ts       # reloads through the library update queue
```

The tree shows the modules as first built. A later cleanup moved some of them
without changing the design. Paths are inside `src/features/`:

| As built                                          | Now                                                                                                                                             |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `library/*.vue`                                   | `library/components/`                                                                                                                           |
| `library/selection.ts`, `selectionStore.ts`       | `library/selection/selectionModel.ts`, `selectionStore.ts`                                                                                      |
| `library/bulk.ts`                                 | `library/bulk/` (`storedHierarchy`, `destinations`, `tagChanges`, `undoFields`, `undoMoves`) and `library/ordering/` (`treeOrder`, `placement`) |
| `library/order.ts`                                | `library/ordering/positions.ts`                                                                                                                 |
| `library/bulkRepository.ts` and other `bulk*`     | `library/bulk/`, with stored placement in `library/ordering/storedPlacement.ts`                                                                 |
| `combinedCheck`                                   | `validateCombinedUndoMoves` in `library/bulk/undoMoves.ts`                                                                                      |
| `library/itemActions.ts`                          | `library/composables/useItemActions.ts`                                                                                                         |
| `library/useLibraryActions.ts`, `useRowWindow.ts` | `library/composables/`                                                                                                                          |
| `library/libraryRepository.ts`                    | `library/persistence/libraryRepository.ts`                                                                                                      |
| `library/libraryStore.ts`                         | `library/state/libraryStore.ts`, pending patches in `library/state/pendingPatches.ts`                                                           |
| `library/tree.ts`                                 | `library/libraryTree.ts`                                                                                                                        |
| `export/exportService.ts` (backups, import)       | `export/backup/`, `export/importNotes.ts`                                                                                                       |
| `workspace/*.vue`                                 | `workspace/components/`                                                                                                                         |

Boundaries:

- **Pure modules** (`selection.ts`, `bulk.ts`, `tree.ts`) have no Vue, Pinia or
  IndexedDB imports. `bulk.ts` runs in memory to plan and inside transactions to
  re-plan against stored rows; it is synchronous, so calling it inside a
  transaction never lets the transaction commit early.
- **`bulkRepository.ts`** only reads and writes IndexedDB, always through
  `guardedWrite`, and returns ids and Undo entries. It never announces or
  touches Vue state. Every function takes an optional database so tests can use
  several connections.
- **`bulkStore.ts`** is the only caller of `bulkRepository.ts` and the only
  holder of operation state. `useBulkActions()` returns the store's actions and
  computed state; creating it many times creates no new state (§6.5).
- **`libraryStore.ts`** owns the in-memory items and the only path that changes
  them from storage (§10.1).
- **Views** read the selection store and call `useBulkActions`; they never call
  the repository.

## 4. Selection state model

```ts
// selection.ts (pure)
export type Surface = 'browser' | 'tree'

export interface SelectionState {
  /** Selected item ids. Replaced, never mutated, so Vue sees each change. */
  ids: ReadonlySet<string>
  /** Start of Shift ranges: the last item toggled without Shift. */
  anchor: string | null
}

/** Ids a surface shows right now, in its display order. */
export type ShownOrder = readonly string[]

export function toggle(state: SelectionState, id: string): SelectionState
export function range(state: SelectionState, id: string, shown: ShownOrder): SelectionState
export function selectAll(state: SelectionState, selectable: ShownOrder): SelectionState
export function deselectShown(state: SelectionState, shown: ShownOrder): SelectionState
export function prune(state: SelectionState, keep: (id: string) => boolean): SelectionState
export function notShownCount(state: SelectionState, shown: ReadonlySet<string>): number
```

- `range` finds the anchor and target in `shown`; if the anchor is absent it
  falls back to `toggle` and moves the anchor (FR-3). It only adds.
- `selectAll` takes the **selectable** order: for the browser the open folder's
  children; for the tree its rows, or while searching only the matching rows
  (FR-5).
- `prune` keeps the anchor only if it is still selected or still visible.

```ts
// selectionStore.ts (Pinia)
export const useSelectionStore = defineStore('librarySelection', () => {
  const state = shallowRef<SelectionState>({ ids: new Set(), anchor: null })
  /** Each mounted surface registers getters for its shown and selectable ids. */
  const surfaces = new Map<Surface, { shown: () => ShownOrder; selectable: () => ShownOrder }>()
  const count = computed(() => state.value.ids.size)
  function has(id: string): boolean
  function notShown(surface: Surface): number
  /** All selected ids, in library tree order, for operations and export. */
  function orderedIds(): string[]
  // toggle, range, selectAll, deselectShown, clear: wrap the reducer; pruning: §5.3
})
```

- Only ids and one anchor are stored (NFR-4). Item objects always come from
  the library store.
- `has(id)` is the only per-row read; the tree renders only its virtual window
  (§12).
- The store is per tab and never persisted (FR-1).

## 5. Selection lifecycle and interactions

### 5.1 Lifecycle

```mermaid
stateDiagram-v2
  [*] --> Empty
  Empty --> Selecting: toggle, range or select all
  Selecting --> Selecting: navigation, collapse, search change,<br/>remote move or rename
  Selecting --> Selecting: item stops being visible (pruned, announced)
  Selecting --> Busy: any bulk operation or Undo of this tab starts
  Busy --> Selecting: committed (Trash prunes trashed items)
  Busy --> Selecting: refused or failed before commit (nothing changed)
  Selecting --> Empty: Esc, Clear, last item pruned
  Selecting --> Empty: library replaced or reload needed
  Busy --> Empty: library replaced or reload needed
```

"Busy" is the tab-wide operation state of §6.5, so an operation started from a
menu or the right panel also disables both toolbars.

### 5.2 Pointer and keyboard

| Input                                    | Browser                                         | Tree                                                                           |
| ---------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------ |
| Click row                                | Open (document) or enter folder (built)         | Open document or toggle expansion (built)                                      |
| Click checkbox                           | Toggle (built)                                  | Toggle                                                                         |
| Ctrl/Cmd+click row                       | Toggle (built)                                  | Toggle                                                                         |
| Shift+click row or checkbox              | Range in folder order (built)                   | Range in row order                                                             |
| Space on focused row                     | — (checkbox is a native control: Space toggles) | Toggle (Q1)                                                                    |
| Shift+Space                              | Range to the focused checkbox                   | Range to the focused row                                                       |
| Shift+ArrowUp / Shift+ArrowDown          | —                                               | Move focus and add the new row                                                 |
| Ctrl/Cmd+A (focus in surface, not field) | Select all shown                                | Select all selectable rows                                                     |
| Esc                                      | Clear (built), with the guards below            | Clear                                                                          |
| Enter                                    | Activate the focused button (built)             | Open or expand (built)                                                         |
| Delete                                   | —                                               | Trash the selection if the focused row is selected, otherwise the focused item |

**Esc guards** (FR-6). One document-level listener in the selection store
replaces the browser's listener. It ignores the event when
`event.defaultPrevented`, or when the target is inside `[role="menu"]`,
`[role="dialog"]`, `[role="alertdialog"]`, `[role="listbox"]`, an `input`, a
`textarea` or a `[contenteditable]` element; otherwise it clears a non-empty
selection and calls `preventDefault()`. The workspace Esc handler (leaving
distraction-free mode) runs first and returns early when it handles the key.

**Ctrl/Cmd+A** is handled on the tree container and the browser body only, so
the editor and fields keep their native select-all.

**Focus.** Selecting never moves focus. After a dialog closes, focus returns to
the control that opened it. After Trash empties the selection and its toolbar
disappears, focus moves to the browser heading button or the tree's tabbable
row. Remote changes never move focus (F001 NFR-10).

### 5.3 Pruning and lifecycle events

- The store watches `library.items` (a `shallowRef` replaced on every change by
  the update queue, §10.1) and runs
  `prune(state, (id) => library.get(id) && visibleInMemory(id))`, where
  `visibleInMemory` walks the in-memory parents with a visited set: hidden
  under Trash or detached (cycle) means not visible; a missing parent ends the
  walk as visible. Cost is O(selected × depth).
- Pruning caused by a reload from another tab is announced once per batch in
  the polite live region. Pruning after this tab's own Trash is reported by
  that operation's toast.
- Reload needed (`documents.stopped`, `storageNotice` `reload-needed` or
  `changed-elsewhere`) clears the selection and disables the toolbars (FR-12).
- Navigation, collapse and search change only what surfaces report as shown.

### 5.4 Not shown

Each surface registers `shown()`: the browser returns the open folder's
children; the tree returns its `rows` ids (all rows, not only the virtual
window). `notShown(surface)` counts selected ids outside that set (FR-7,
FR-35).

## 6. Bulk operation pipeline and transaction boundaries

### 6.1 Steps

```mermaid
sequenceDiagram
  participant U as User
  participant V as Entry point (toolbar, menu, dialog, key, drop)
  participant S as bulkStore (tab-wide)
  participant R as bulkRepository
  participant D as IndexedDB (items, meta)
  participant Q as Library update queue
  participant C as Other tabs
  U->>V: Choose action
  V->>S: run(kind, selectedIds, input)
  alt another operation running
    S-->>V: ignored (controls already disabled)
  else
    S->>S: mark running; new operation id
    S->>R: apply(op, all originally selected ids)
    R->>D: guardedWrite([items]): check generation
    R->>D: read selected rows + ancestor chains (level by level)
    R->>R: classify, recompute top-level, plan writes from stored values
    alt hierarchy rule fails (move)
      R-->>S: refused; nothing written
    else
      R->>D: write changed fields + stamps
      D-->>R: commit
      R-->>S: result (ids by outcome, Undo entries)
      S->>S: register Undo record (phase 2 starts here)
      S->>Q: refresh(written ids)
      S->>C: announce items-changed (ids only)
      S->>U: toast with counts and Undo
    end
    S->>S: clear running
  end
```

Phase 1 ends at commit; phase 2 is everything after it (§11).

### 6.2 What enters the transaction

Every operation passes **all originally selected ids**, in library tree order
(`selectionStore.orderedIds()`), plus its input (destination, tag change,
favourite value, insertion sibling). The transaction never receives a list
already reduced to top-level items, so a change made by another tab between
planning and commit is evaluated on stored data (FR-56).

### 6.3 Inside the transaction

**Scope.** `guardedWrite([db.items], work)`. `guardedWrite` adds `meta`, so the
generation and coordination version are checked first (F001 §5.1).
`documents` and `versions` are not in scope, which enforces FR-41: touching
them would throw.

**Rules:**

1. Only IndexedDB calls and synchronous code; no awaiting of timers, messages or
   UI, which would commit the transaction early.
2. Load the selected rows and their stored chains with `loadChains` (§7.1).
3. Classify each selected id with the stored view (§7.1): `missing`,
   `in-trash`, `detached` or `visible`.
4. For Move and Trash, recompute top-level items among the visible selected ids
   from the stored chains (§7.2).
5. Compute each write from stored values only; write with
   `items.update(id, changes)`, where `changes` holds the operation's fields,
   `updatedAt` for tags, and key-path stamps (§9.2).
6. A refusal throws `BulkRefused(reason)`, which aborts the transaction and is
   converted to a result afterwards.

### 6.4 Results

```ts
interface BulkOutcome {
  changed: string[] // written by this operation
  carried: string[] // selected, but moved or trashed with a selected ancestor (Move, Trash)
  unchanged: string[] // already in place or already holding the value
  skipped: { deleted: string[]; inTrash: string[]; detached: string[] }
  note?: 'insertion-target-moved' // FR-60
}
type BulkResult =
  | { status: 'done'; opId: string; outcome: BulkOutcome; undo: UndoRecord | null }
  | { status: 'nothing'; outcome: BulkOutcome } // committed no write: every id unchanged or skipped
  | { status: 'refused'; reason: string } // move hierarchy rule; nothing written
  | { status: 'failed'; error: unknown } // storage error before or at commit; nothing written
```

The lists of `BulkOutcome` partition the originally selected ids, which a unit
test asserts for every operation (FR-57). `nothing` is returned only when the
transaction wrote no row; it is a pre-commit fact, never a post-commit guess
(FR-66).

### 6.5 Tab-wide operation state

```ts
// bulkStore.ts (Pinia; one instance per tab)
export const useBulkStore = defineStore('libraryBulk', () => {
  const running = shallowRef<{ opId: string; kind: BulkKind; label: string } | null>(null)
  const exporting = ref(false)
  const undo = new Map<string, UndoRecord>() // capped at 10; §9.3
  const busyVisible = ref(false) // true after 300 ms of running
  async function run(
    kind: BulkKind,
    ids: readonly string[],
    input: BulkInput,
  ): Promise<BulkResult | null>
  async function runUndo(opId: string, mode: 'all' | 'others'): Promise<UndoResult | null>
  async function runExport(format: ExportFormat, ids: readonly string[]): Promise<void>
  return { running, exporting, busyVisible, run, runUndo, runExport }
})
```

- `run` and `runUndo` check and set `running` synchronously, before their first
  `await`, so two calls in the same tick (both toolbars, toolbar and Delete
  key, two composable instances) start one operation; the other returns
  `null` (FR-16, FR-64).
- Every entry point calls this store: both toolbars, `itemActions.ts`,
  `RightPanel.vue`, `LibraryTree.vue` (Delete, drag and drop),
  `useNotebooks.ts` (page reordering), `MoveDialog.vue`, `TagsDialog.vue` and
  each Undo toast. `useLibraryActions.trash`, `trashMany` and `move` delegate
  to it.
- `useBulkActions()` is a thin wrapper that returns the store's actions and
  computed flags; it holds no state of its own.

## 7. Stored hierarchy, moves and ordering

### 7.1 Stored view and ancestor checks

```ts
// bulk.ts (pure)
export type StoredStatus = 'visible' | 'in-trash' | 'detached' | 'missing'
export interface StoredView {
  rows: ReadonlyMap<string, LibraryItem>
  status(id: string): StoredStatus
  /** Ancestor ids from the parent upwards; stops at a missing parent or a repeated id. */
  chain(id: string): readonly string[]
}
export function storedView(rows: ReadonlyMap<string, LibraryItem>): StoredView
```

```ts
// bulkRepository.ts: inside the transaction
async function loadChains(database: PaperleafDb, ids: readonly string[]) {
  const rows = new Map<string, LibraryItem>()
  let wanted = [...new Set(ids)]
  while (wanted.length) {
    const found = await database.items.bulkGet(wanted)
    const next = new Set<string>()
    for (const row of found) {
      if (!row) continue
      rows.set(row.id, row)
      // A parent already loaded or already requested is not read again, so a cycle ends the loop.
      if (row.parentId && !rows.has(row.parentId) && !wanted.includes(row.parentId))
        next.add(row.parentId)
    }
    wanted = [...next]
  }
  return rows
}
```

- **Bounded reads.** Only item records; one `bulkGet` per tree level; each id is
  read at most once. A stored cycle stops the loop because its ids are already
  loaded. Reads ≤ selected rows + their distinct ancestors (FR-58, NFR-3).
- **Status.** `missing` when the row is absent; `detached` when the walk from
  the item repeats an id; `in-trash` when the item or an ancestor has
  `trashedAt`; otherwise `visible`. A missing parent ends the walk and counts as
  visible at the root, matching `indexItems`.
- **Every operation** (Move, Tags, Favourites, Trash) classifies the selected
  ids with this view and writes only `visible` ones. The others are reported in
  `skipped` by reason (FR-40, FR-58).

### 7.2 Top-level items inside the transaction

`topLevelStored(view, visibleIds)`: an id is top-level when no other selected
visible id appears in its stored `chain`. This is computed from the stored
chains loaded in the same transaction, so:

- a selected item that another tab moved out of a selected container is now
  top-level and is moved or trashed itself (`changed`) (E43);
- a selected item still inside a selected container is `carried`;
- an unselected item that another tab moved into a selected container is not
  in the selection and is never written; it travels with its container (E44).

### 7.3 Checked move

```ts
export function moveChecked(
  opId: string,
  selectedIds: readonly string[], // every originally selected id, in tree order
  destination: string | null,
  at: { beforeId?: string } = {}, // drag and drop or page reordering
  database = db,
): Promise<MoveResult> {
  return guardedWrite([database.items], async () => {
    const rows = await loadChains(
      database,
      destination ? [...selectedIds, destination] : selectedIds,
    )
    const view = storedView(rows)
    if (destination && view.status(destination) !== 'visible')
      throw new BulkRefused(refusalFor(view.status(destination)))
    const outcome = classify(view, selectedIds) // skipped by reason, visible ids
    const tops = topLevelStored(view, outcome.visible) // the rest are carried
    for (const id of tops) {
      const reason = moveRuleStored(view, id, destination) // kind, self, inside the moving item
      if (reason) throw new BulkRefused(reason)
    }
    // Items already in the destination are rewritten only when a drop or page reorder places them.
    const targets = tops.filter((id) => rows.get(id)!.parentId !== destination || at.beforeId)
    const siblings = await storedChildren(database, destination) // §7.4
    const orders = placeOrders(siblings, targets, at) // §7.4, §7.5 (pure)
    for (const [id, order] of orders)
      await database.items.update(id, {
        ...(targets.includes(id) ? { parentId: destination } : {}), // siblings only get a new order
        order,
        'stamps.place': opId,
      })
    // returns outcome (changed, carried, unchanged, skipped, note) and Undo entries
  })
}
```

- **Cycle check.** The destination's stored chain is complete in `view`. Moving
  `t` under `d` is refused when `d === t` or `t` is in `chain(d)`. IndexedDB
  serialises overlapping `items` transactions, so the second of two crossing
  moves reads the first one's result and is refused (E9).
- **Kind check** uses `canContain(dest?.kind ?? null, item.kind)` from `tree.ts`.
- **Destination status:** `missing`, `in-trash` and `detached` all refuse the
  move with a specific reason (FR-22).
- Moves write only `parentId`, `order` and the `place` stamp (FR-21). Document
  records, revisions, versions, titles and `updatedAt` are untouched. After the
  refresh the destination is expanded (existing `setExpanded(parentId, true)`).

### 7.4 Ordering from stored records

Siblings are read inside the same transaction:

- For a container: through the `[parentId+order]` index (schema v5, §14).
- For the library root: through the `rootOrder` index (schema v5, §14).
  IndexedDB does not index a null parent, so no index on `parentId` can find
  root items. `rootOrder` is a copy of `order` that exists only on root items
  outside the Trash.

A list can hold the whole library, so only a few rows are read: the last ones
when appending, or the insertion sibling and the rows on both sides of it. All
rows that share the outermost position are included, because the index does not
sort those by title. If they leave no room, four times as many are read.

**Keeping the index right.** A small Dexie middleware
(`src/storage/rootOrder.ts`) works out `rootOrder` for every item written, in
the same transaction as the write. No writer sets the field, and a wrong value
passed in is corrected. Schema v3 builds can still write without it, so rows
used for ordering are checked first; a wrong one makes the transaction repair
the whole index and read again. Loading the library repairs it as well.

Only rows that are not in Trash count as siblings. Orphans (missing parent)
are displayed at the root but are not read here; with deterministic tie-breaking
that only affects their relative position, never structure.

`placeOrders(siblings, targets, placement, destination, known)` (pure). `known`
says whether the rows reach the start and the end of the list:

- **Append** (bulk move, Move to…): the last position + 1024 (or 1024 when
  empty), then + 1024 for each further target in tree order (FR-23).
- **Insert** (`beforeId`): evenly between the two neighbours. Whole numbers are
  used while they fit, fractions after that. Only the targets are written.
- **No room** (equal positions, or no number left between them): neighbours
  are spread out together with the targets. The range starts with one
  neighbour and doubles, first after the position, then before it, then on
  both sides, until every gap allows about 10 more halvings (FR-68).
- **Not enough rows**: the result is `incomplete` and nothing is decided until
  more rows have been read.

`order.ts` holds the number rules. A usable position is a number no larger
than 2^53, so adding 1024 always changes it. Others sort last. A position near
3,000 can be halved more than 40 times; one as large as a timestamp, which
imported files get, about 12 times before neighbours move over.

Display order stays `compareSiblings` (order, then title, then id), so equal
orders sort the same way in every tab.

No order is computed from the in-memory library; the revision 1 fallback for
root moves is removed (FR-59). Two tabs appending to the same destination are
serialised by IndexedDB, and the second reads the first one's orders, so orders
never collide (E46).

### 7.5 Insertion targets

For drag and drop and page reordering, `beforeId` names the sibling to insert
before:

1. If `beforeId` is among the stored, non-trashed children of the destination,
   the item gets a position just before it (§7.4). Usually no sibling is
   written. Each neighbour that has to move over is written with the
   operation's `place` stamp and its own Undo entry (FR-42, FR-68).
2. If `beforeId` is missing, trashed, detached or no longer a child of the
   destination, the item is appended (§7.4) and the outcome carries
   `note: 'insertion-target-moved'`; the toast says "Placed at the end because
   the item next to it moved" (FR-60, Q7).
3. If the destination fails §7.3, the drop is refused and nothing is written.

Siblings that another tab moved away meanwhile are not in the stored list and
are never rewritten, which removes today's stale sibling writes.

### 7.6 Planning in memory (picker)

`bulk.topLevel(index, ids)` and `bulk.destinations(index, tops)` run on the
in-memory index only to build the picker: the root (when every top kind may be
at the root) and every visible, non-detached container that passes
`moveError` for every top item. When none passes, `bulk.kindConflict(tops)`
names the kinds with no common parent (FR-19). The picker recomputes on reload
(FR-53), filters by title and path itself and renders at most 100 rows (FR-25).
The shared `Command` list always filters its own items, so the picker is
built from Reka `ListboxRoot`, `ListboxFilter` and `ListboxItem` (§17). The commit
re-checks everything (§7.3).

## 8. Tags, favourites and Trash

### 8.1 Tags

```ts
// bulk.ts
export interface TagSummaryRow {
  tag: string // normalized
  on: number // selected items holding it in any spelling
  of: number // selected item count
}
export function tagSummary(items: readonly LibraryItem[]): TagSummaryRow[]

export interface TagChange {
  add: ReadonlySet<string> // normalized
  remove: ReadonlySet<string> // normalized; disjoint from add
}

/**
 * Stored tags after a change. Tags are compared by normalized form; each
 * normalized tag is kept once, at its first position and spelling, so stored
 * duplicates disappear whenever the item is written.
 */
export function applyTagChange(stored: readonly string[], change: TagChange): string[] {
  const seen = new Set<string>()
  const next: string[] = []
  for (const tag of stored) {
    const key = normalizeTag(tag)
    if (!key || change.remove.has(key) || seen.has(key)) continue
    seen.add(key)
    next.push(tag)
  }
  for (const tag of change.add) if (!seen.has(tag)) (seen.add(tag), next.push(tag))
  return next
}
```

- **Duplicate rule (resolves the revision 1 contradiction).** FR-28 and this
  function agree: an item written by a tag change ends without duplicates,
  keeping the first spelling; removing a tag removes every spelling. An item is
  written only when `applyTagChange` returns a list different from the stored
  one, so an item that holds duplicates is cleaned when it is part of a tag
  change, and only then (E54).
- **In the transaction:** classify (§7.1); for each visible id compute
  `next = applyTagChange(stored.tags, change)`; if it differs from `stored.tags`
  (length or any position), write
  `{ tags: next, updatedAt: now, 'stamps.tags': opId }`; otherwise `unchanged`.
  Stored tags that are not in `add` or `remove`, including tags added by
  another tab after the dialog opened, are kept (E14).
- **Dialog choices** (FR-67). The dialog keeps
  `choices: Map<normalizedTag, 'leave' | 'add' | 'remove'>`, separate from the
  summary. When items reload, the summary recomputes from the library store and
  the rows are the union of summary tags and tags with a choice: counts update,
  new tags start as "leave", and a tag with a choice stays listed even at "on 0
  of N". On save, `TagChange` is built from the choices only (rows left at
  "leave" contribute nothing) and applied to the current selection ids, re-read
  in the transaction (E53).
- The single-item dialog is the same component with one id (FR-30).

### 8.2 Favourites

- The control shows Add, Remove or both (FR-31) from
  `favouriteSummary(selected visible items)`.
- **In the transaction:** classify; for each visible id, `unchanged` when
  `stored.favorite === value`, else write
  `{ favorite: value, 'stamps.favorite': opId }`. `updatedAt` is unchanged
  (FR-32).
- The item menus and the right panel call the same operation with the value in
  their label (FR-33).

### 8.3 Trash

- **In the transaction:** classify; recompute top-level items (§7.2); for each
  top-level visible id write `{ trashedAt: now, 'stamps.trash': opId }`; the
  other visible selected ids are `carried`.
- **Phase 2:** `documents.flush(id)` for each loaded document inside a trashed
  item that has pending edits, then `workspace.pruneTabs()`, which already
  keeps busy, unsaved, conflicting and title-draft tabs open (FR-36). The F001
  coordinator closes them later when they are clean.

## 9. Field stamps and conflict-safe Undo

### 9.1 Why stamps

| Option                                                            | Verdict  | Reason                                                                                                                                                                                                    |
| ----------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compare values only (revert if the value equals what was written) | Rejected | Misses change-and-change-back (A→B→A) and cannot tell an Undo-able value from the same value set later by someone else (E25).                                                                             |
| One revision token per item                                       | Rejected | Excerpt and word-count sync after every document save, `lastOpenedAt` and renames would change it, so Undo of a move would conflict as soon as the user typed in a moved note.                            |
| Undo log in a new IndexedDB store (schema v5)                     | Rejected | Undo lives only as long as its toast; persisting it adds a migration, pruning and recovery rules for no user benefit. v5 is reserved for F010 and F011.                                                   |
| Undo records in localStorage                                      | Rejected | Not transactional with IndexedDB and not needed after the tab closes.                                                                                                                                     |
| **Per-field stamps on items**                                     | Adopted  | Exact (a random id per operation, no ABA), scoped to the field Undo would write, so unrelated changes never block Undo. Optional, unindexed field: no migration. Cost: one small object per changed item. |

```ts
// types.ts
export type StampedField = 'favorite' | 'tags' | 'place' | 'trash'
export interface LibraryItem {
  // …existing fields
  /** Id of the last operation that changed each field; lets Undo detect later changes. */
  stamps?: Partial<Record<StampedField, string>>
}
```

### 9.2 Stamp rules for every item writer

Stamps are written with Dexie key-path updates (`{ 'stamps.place': opId }`),
which set one stamp and keep the others without an extra read; Dexie creates
the `stamps` object when it is missing (checked in `setByKeyPath` of Dexie 4).

| Writer                                                  | Stamped fields it changes                       | Rule                                                                                                                                 |
| ------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `bulkRepository` operations                             | Its own field                                   | Key-path stamp with the operation id.                                                                                                |
| `bulkRepository` Undo                                   | The record's field                              | Key-path stamp with the Undo's own new id, so a repeat finds no match.                                                               |
| `patchItems` (restore from Trash, configure, others)    | Any present in `changes`                        | `bulk.stampChanges` adds one fresh id per call for each stamped field present (`parentId`/`order` → `place`, `trashedAt` → `trash`). |
| `syncDocumentMeta`, `touchOpened`, `writeTitle`         | None                                            | No stamp; ordinary editing, opening and renaming never block Undo.                                                                   |
| `createItem`, sample seeding, `importFiles`             | New row                                         | Written without `stamps`.                                                                                                            |
| `duplicateItems`                                        | New rows                                        | `stamps` removed from each copy (today it spreads the source row).                                                                   |
| `operations.ts` Save as a new note                      | New row                                         | Written without `stamps`. Recovery's excerpt and word updates change no stamped field.                                               |
| `loadLibrary` legacy normalization                      | None (changes kind and writing fields)          | Keeps existing stamps; must stamp if it ever changes a stamped field.                                                                |
| `parseBackup` (every restore)                           | —                                               | Removes `stamps` from every backup item before merge or replace.                                                                     |
| Backup creation                                         | —                                               | Writes items without `stamps`.                                                                                                       |
| `mergeBackup`: added rows (new ids or re-added old ids) | New or re-created row                           | Written without `stamps` (already stripped by `parseBackup`; asserted again before `add`).                                           |
| `mergeBackup`: "from backup" copies                     | New row                                         | Written without `stamps`.                                                                                                            |
| `mergeBackup`: existing items                           | None today (title, excerpt, words, `updatedAt`) | If a merge rule changes a stamped field, a key-path stamp with the merge's operation id; other stamps untouched (FR-62).             |
| `replaceLibrary`                                        | Re-created rows                                 | Written without `stamps`; the generation changes too, so older Undo records are refused by `guardedWrite`.                           |
| Older builds                                            | Values only                                     | Keep old stamps; the value check catches the change (§9.4).                                                                          |

Consequence: an item deleted forever and merged back under its old id has no
stamps, so any Undo record that still names it finds no match and treats it as a
conflict (E45). Unchanged existing items keep all their stamps through a merge.

### 9.3 Undo records

```ts
interface UndoEntry<V> {
  id: string
  before: V // value before the operation
  after: V // value the operation wrote
}
interface UndoRecord {
  opId: string
  field: StampedField
  label: string // "Moved 12 items to ‘Archive’"
  entries: UndoEntry<unknown>[] // only items the operation actually wrote
}
// favourite: boolean; tags: string[]; trash: number | null; place: { parentId, order }
```

`bulkStore` keeps records in one tab-wide `Map<opId, UndoRecord>` capped at 10
(the oldest goes first and its toast loses Undo) and deletes a record when its
toast closes, expires or is used (FR-51, NFR-4). Records are registered as soon
as the transaction commits, before phase 2, so a post-commit failure never
loses Undo (FR-66).

### 9.4 Undo transaction

```ts
export function undoChecked(
  record: UndoRecord,
  undoId: string,
  mode: 'all' | 'others',
  database = db,
) {
  return guardedWrite([database.items], async () => {
    const ids = record.entries.map((e) => e.id)
    const parents =
      record.field === 'place'
        ? record.entries.flatMap((e) => (e.before as Place).parentId ?? [])
        : []
    const view = storedView(await loadChains(database, [...ids, ...parents]))
    // Step 1: entries whose stamp and value still match.
    let candidates = record.entries.filter((e) => {
      const stored = view.rows.get(e.id)
      return (
        stored &&
        stored.stamps?.[record.field] === record.opId &&
        equalValue(record.field, readField(stored, record.field), e.after)
      )
    })
    // Step 2: for moves, the combined hierarchy check (§9.5).
    if (record.field === 'place') candidates = combinedCheck(view, candidates)
    const conflicts = ids.filter((id) => !candidates.some((e) => e.id === id))
    if (conflicts.length && mode === 'all') throw new UndoConflict(conflicts, candidates.length)
    for (const entry of candidates)
      await database.items.update(entry.id, {
        ...writeField(record.field, entry.before),
        ...(record.field === 'tags' ? { updatedAt: Date.now() } : {}),
        [`stamps.${record.field}`]: undoId,
      })
    return {
      reverted: candidates.map((e) => e.id),
      conflicts,
      stillHidden: hiddenAfter(view, candidates),
    }
  })
}
```

- **First attempt** (`'all'`): any conflict aborts, nothing is written, and the
  toast offers "Undo the other N" (FR-47).
- **Second attempt** (`'others'`): a new transaction reloads the rows and
  repeats steps 1 and 2 from scratch, so changes made between the attempts are
  seen (E42).
- **Once only** (FR-50): the record is marked in flight in the tab-wide store
  before the call and deleted after success; two concurrent attempts on two
  connections are serialised by IndexedDB, and the second finds the stamps
  replaced by the first Undo's id.
- `equalValue` compares booleans and numbers with `===`, tag arrays item by
  item, and places by `parentId` and `order`.

### 9.5 Combined hierarchy check for move Undo

`combinedCheck(view, candidates)` (pure, in `bulk.ts`) validates the whole
proposed result, not each entry alone:

```ts
export function combinedCheck(
  view: StoredView,
  candidates: UndoEntry<Place>[],
): UndoEntry<Place>[] {
  let kept = candidates
  for (;;) {
    // Proposed parent of every loaded row: stored, overridden by each kept reversion.
    const parent = new Map([...view.rows.values()].map((r) => [r.id, r.parentId]))
    for (const e of kept) parent.set(e.id, e.before.parentId)
    const bad = new Set<string>()
    for (const e of kept) {
      const p = e.before.parentId
      const item = view.rows.get(e.id)!
      if (p !== null) {
        const target = view.rows.get(p)
        if (!target) {
          bad.add(e.id)
          continue
        } // original parent missing
        if (!canContain(target.kind, item.kind)) {
          bad.add(e.id)
          continue
        } // kinds are fixed; defensive
      } else if (!canContain(null, item.kind)) {
        bad.add(e.id)
        continue
      }
      // Walk the proposed chain from the item: a repeat is a cycle; trash or detachment is unsafe.
      const seen = new Set([e.id])
      for (let at = parent.get(e.id) ?? null; at !== null; at = parent.get(at) ?? null) {
        if (seen.has(at)) {
          bad.add(e.id)
          break
        } // cycle in the result
        seen.add(at)
        const row = view.rows.get(at)
        if (!row) break // missing ancestor: root, as displayed
        if (row.trashedAt) {
          bad.add(e.id)
          break
        } // original parent in Trash
      }
    }
    if (!bad.size) return kept
    kept = kept.filter((e) => !bad.has(e.id)) // remove and check the smaller set again
  }
}
```

- **Combined cycles.** The proposed parent map applies every kept reversion at
  once, so two reversions that are each valid against stored data but close a
  loop together (X back into A inside Y, Y back into B inside X) are both found
  on the cycle and both removed (E41).
- **Fixed point.** Removing entries can change the result for the rest, so the
  check repeats until it removes nothing. The set only shrinks, so it ends in
  at most `candidates.length` rounds.
- **Detached and trashed parents.** A walk that meets an item in Trash marks
  the entry unsafe; a walk that repeats an id (including a cycle already in the
  stored data) marks it unsafe; a missing ancestor ends the walk as root, as
  the tree displays it.
- **Completeness of the walk.** The proposed chains pass only through entry
  items, their original parents and those parents' stored ancestors, all loaded
  by `loadChains` in the same transaction, so no unread row is ever needed.
- **Partial Undo.** "Undo the others" runs `undoChecked(…, 'others')`, which
  repeats step 1 and this check on freshly read rows; it never reuses the first
  attempt's candidate list.
- The original `order` value is written back; ties with renumbered siblings are
  resolved by `compareSiblings`, which can change the item's position among its
  siblings but never its parent.

### 9.6 Undo of Trash

An entry reverts when `trashedAt` and the stamp are unchanged. `parentId` is
never touched, unlike `restore()`'s root fallback (FR-49). An item whose stored
chain passes an item in Trash after the revert is counted in `stillHidden`, so
the toast can say "1 item is inside an item in the Trash" (E22).

## 10. Multi-tab synchronization

### 10.1 Library update queue

```ts
// libraryStore.ts
let queue = Promise.resolve()
/** Re-reads items from IndexedDB, one refresh at a time, and applies them. */
function refresh(ids?: readonly string[], options: { preserve?: Set<string> } = {}): Promise<void> {
  const task = queue.then(async () => {
    const rows = ids ? await db.items.bulkGet([...ids]) : await db.items.toArray()
    applyStored(rows, ids, options.preserve) // replaces items once; re-applies pending patches
  })
  queue = task.catch(() => undefined)
  return task
}
```

- **One path.** The coordinator's reloads (messages, revalidation), this tab's
  bulk results (`refresh(changedIds)`) and full reloads all call `refresh`.
  Today's `reloadItems` becomes a call to it, keeping its `preserve` set and
  title-draft handling.
- **Read when run.** Each task reads IndexedDB when its turn comes, after every
  earlier task has applied. A later task therefore reads data at least as new
  as any earlier one, and a slower local update can never apply an older
  snapshot over a newer one (E50, NFR-13). No row captured before a task starts
  is ever applied.
- **Pending patches.** Existing optimistic single-item patches (`touchOpened`,
  `configure`, `syncDocumentMeta`, restore from Trash) register
  `pending[id] = changes` until their write settles. `applyStored` re-applies a
  pending patch on top of the freshly read row, so a reload during that window
  does not hide it; when the write fails, the patch is dropped and the next
  refresh shows the stored state.
- **Cost.** A bulk result costs one `bulkGet` of the changed ids after commit;
  remote reloads cost what they cost today.

### 10.2 Cross-tab behaviour

| Situation                                                     | Mechanism                                                                                                                                     |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| This tab commits a bulk operation or Undo                     | `refresh(changed)`, then `announce({ type: 'items-changed', ids })` with the written ids, split under 1 KB. No titles or tags (FR-52).        |
| Another tab commits                                           | Coordinator → `refresh(ids)` (same queue). The selection store's watcher prunes items that stopped being visible and announces it (FR-11).    |
| A message is missed                                           | F001 revalidation on focus, visibility, `pageshow` and sequence gaps → `refresh()` of all items. Writes are safe regardless (FR-55).          |
| Two tabs run bulk operations on overlapping items             | IndexedDB serialises the `items` transactions. Tags and favourites compose (deltas, explicit values); crossing moves are refused (§7.3).      |
| An Undo in tab A after tab B changed an item or the hierarchy | Stamp, value or combined hierarchy check makes that entry a conflict (§9.4, §9.5).                                                            |
| A move or tag dialog is open while items reload               | Destinations or the tag summary recompute; tag choices stay (§8.1); if the selection becomes empty, the dialog closes with a message (FR-53). |
| Trash affects documents open in another tab                   | Unchanged F001 path: the coordinator applies removal rules (flush pending saves, defer while busy, keep conflicts).                           |
| The library is replaced                                       | `guardedWrite` refuses; reload-needed clears the selection and disables toolbars (FR-12).                                                     |

Selection itself is never synchronised between tabs (non-goal).

## 11. Error handling and partial-failure prevention

| Phase             | Failure                                                | Handling                                                                                                                           |
| ----------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| 1 (before commit) | Quota exceeded, transaction aborted, connection closed | Transaction aborts; nothing written; memory and selection unchanged (no optimistic bulk update); "Couldn't … Nothing was changed." |
| 1                 | Hierarchy rule fails (move, drop)                      | `BulkRefused` aborts; message names the reason; the picker can be reopened.                                                        |
| 1                 | `LibraryReplaced`, `NewerBuildActive`                  | F001 reload-needed state; selection cleared; toolbars disabled.                                                                    |
| 1                 | Every id unchanged or skipped                          | The transaction committed no write: "Nothing to change", with skipped reasons.                                                     |
| 1                 | Undo conflict (`'all'`)                                | Nothing written; "Undo the other N" offered; conflicting entries never written.                                                    |
| 2 (after commit)  | `refresh` fails                                        | The operation is reported as done with its counts and Undo; "The library view will refresh"; a full `refresh()` is queued.         |
| 2                 | `announce` fails                                       | Same success report; other tabs catch up through revalidation; nothing retried.                                                    |
| 2                 | Building the toast fails                               | A plain success toast with the operation's label is shown; Undo stays registered.                                                  |
| Any               | Second action while one runs                           | Single flight: returns `null`; controls are already disabled (FR-16, FR-64).                                                       |

The phase is decided by whether `guardedWrite` resolved. Code after it never
reports "nothing was changed" (FR-66). Partial application is prevented
structurally: one transaction per operation, writes computed only after every
check inside it, and no loop of separate transactions anywhere in bulk code.

## 12. Performance and memory

- **Selection.** Set operations are O(1) per id; a range is O(shown); select
  all of 10,000 rows builds one `Set`. The tree renders only its virtual window
  (about 60 rows). Browser folders with more than 150 items render only the
  rows near the viewport (`useRowWindow`, list and grid), with spacers keeping
  the scroll height; T15 showed that rendering all 2,000 rows of a folder made
  every selection change take 0.5–2.5 s.
- **Derived values.** Tree positions (`treePositions`) are computed once per
  library change, so ordering a selection is a sort of the selected ids rather
  than a walk over the tree. Each surface's shown set is cached by array
  identity, so `notShown` is O(selected). The favourite summary is computed
  once in the selection store for both toolbars, reading the index map
  directly, and so is the "Select all" state of each surface. Row checkboxes
  are single elements, so only rows whose state changed are patched, and no
  computed style is read while selecting. Pruning is O(selected × depth).
- **Transactions.** Reads: selected rows and their distinct ancestors (one
  `bulkGet` per level), plus for moves the rows around the
  position in the destination (§7.4), so the time does not depend on how many
  items it holds. Writes are one `bulkPut` of merged rows. No
  document body is read.
- **Combined Undo check.** O(rounds × entries × depth) in memory on rows already
  loaded; rounds ≤ entries, and in practice one or two.
- **Memory.** The selection holds ids; Undo records hold ids and field values,
  at most 10 per tab (NFR-4). The update queue holds one pending promise and
  the pending patch map.
- **Bundle.** `selection.ts`, `selectionStore.ts`, `bulkStore.ts` and
  `SelectionToolbar.vue` are in the startup path (target under 3 KB gzip);
  `bulkRepository.ts`, `MoveDialog.vue` and `TagsDialog.vue` load on first use
  (NFR-5).

## 13. Accessibility, appearance and responsive behaviour

### 13.1 Visual states

| State                | Tree row                                                                                              | Browser                                          |
| -------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Hover (fine pointer) | Existing hover tint; checkbox replaces the item icon                                                  | Existing; checkbox appears (built)               |
| Selected             | Checked checkbox in the icon slot + 2 px inset bar in `--primary` on the leading edge + `--mist` tint | Checked checkbox + `--selected` row tint (built) |
| Active document      | Existing `--sidebar-accent` background and medium weight; `aria-current="page"`                       | Not shown (unchanged)                            |
| Selected and active  | Accent background + inset bar + checked checkbox                                                      | —                                                |
| Focus                | Existing focus ring                                                                                   | Existing focus ring                              |

Selected and active stay distinct without colour: a checked checkbox and the
inset bar versus medium weight and `aria-current`. Every colour comes from
existing tokens in both themes.

**Icon slot.** The checkbox and the item icon share one fixed-width slot. With
a fine pointer the icon shows until hover, focus or a non-empty selection, then
the checkbox replaces it. Without hover the checkbox is always shown. Nothing
changes width, so no row shifts (NFR-7). The slot is at least 24 × 24 px.

### 13.2 ARIA

- Tree: `role="tree"` with `aria-multiselectable="true"`; rows keep
  `role="treeitem"`, `aria-level` and `aria-expanded`; `aria-selected` reflects
  the selection; `aria-current="page"` marks the active document.
- Checkboxes: shadcn-vue `Checkbox` with `aria-label="Select ‹title›"` and
  `tabindex="-1"` in the tree (the row is the focus target), keeping the roving
  focus model.
- Toolbars: `role="toolbar"` labelled "Selection"; the count is a polite live
  region; disabled actions use `aria-disabled="true"` with a tooltip and
  `aria-describedby` reason. Busy state is announced once per operation.
- Dialogs: Reka `Dialog` and `CommandDialog` with titles and descriptions; tag
  rows are tri-state toggle buttons whose name states the tag, its count and the
  chosen change ("draft, on 3 of 8, leave as is").
- Toasts: vue-sonner live regions; errors use the error variant.

### 13.3 Responsive layout

The browser toolbar chooses its layout from the width the browser gives it.
The browser tracks its own width with a `ResizeObserver` while nothing is
selected, so the bar never measures itself when it appears (§17).

| Browser toolbar width | Browser toolbar                                                        | Sidebar toolbar            |
| --------------------- | ---------------------------------------------------------------------- | -------------------------- |
| ≥ 640 px              | Select all, count, Move, Tags, Favourites, Export, Trash, Clear        | Count, Actions menu, Clear |
| 400–639 px            | Select all, count, Move, Tags, More (Favourites, Export, Trash), Clear | Same                       |
| < 400 px              | Select all, count, More (all actions), Clear                           | Same                       |

The sidebar toolbar replaces the footer row at the same height (1.75rem,
with 28 px controls). The browser toolbar is a bar at the bottom of the
browser (revision 3, §17): it takes its height from the scroll area, so the
header and rows do not move.

## 14. Data and schema

**Is a migration needed?** Yes, for two indexes (schema v5): `rootOrder` and
`[parentId+order]`. The user approved both: `rootOrder` after the options
without a migration missed the 100 ms single-item budget, and
`[parentId+order]` after moves into a large folder missed it. The upgrade fills the field in for existing root items and
raises the coordination version to 2, in one version-change transaction. A
failure leaves version 4 as it was, and running it again changes nothing.

| Option                                   | Verdict    | Reason                                                                                                                                         |
| ---------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Optional `items.stamps`                  | Adopted    | Unindexed optional fields need no version; missing stamps match no Undo record.                                                                |
| Root siblings through the `kind` index   | Replaced   | Read every note in the library.                                                                                                                |
| Root ids from memory, proven by counts   | Replaced   | Read every root row: 116–161 ms with 2,008 root items.                                                                                         |
| `rootOrder` index on root items (v5)     | Adopted    | A few index reads at any library size (§7.4).                                                                                                  |
| `[parentId+order]` index (v5)            | Adopted    | Without it a move into a folder read all its children: 216–292 ms with 10,000. Added before v5 was committed, so no further version is needed. |
| Renumbering the whole list               | Replaced   | 1.2–1.5 s with 10,010 items; fractional positions write one item.                                                                              |
| `*tags` multi-entry index                | Not needed | Tag summaries come from the selected items in memory; the index stays planned with F011.                                                       |
| Undo store                               | Rejected   | §9.1.                                                                                                                                          |
| Index on `parentId` including root items | Rejected   | Would need a sentinel parent value and a data migration.                                                                                       |

Backups are written without `stamps` and `rootOrder`, and both are removed when
a file is parsed (§9.2). Restored rows get `rootOrder` from the middleware.

**Older builds.** Dexie opens a newer database in an older build. A schema v4
build then sees the higher coordination version, refuses to write and asks for
a reload. A schema v3 build has no such check: it can write, and the next load
in a current build repairs the index. Both were tested with real builds.

A database that an unfinished v5 build upgraded without `[parentId+order]` gets
it from Dexie on the next opening, which adds missing indexes.

## 15. Architecture decision records

| ID  | Decision                                                                                                                                                                                                                                                                      | Requirements               |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| D1  | One selection store per tab, ids only, memory only, shared by browser and tree; pure reducer.                                                                                                                                                                                 | FR-1, FR-3, FR-5, NFR-4    |
| D2  | The selection survives navigation, collapse and search; items leave it only when they stop being visible. "Not shown" counts and a forced Trash confirmation keep it safe.                                                                                                    | FR-7, FR-10, FR-11, FR-35  |
| D3  | Selection is separate from activation: `aria-selected` means selected, `aria-current` means active; Space toggles in the tree.                                                                                                                                                | FR-2, FR-4, FR-8           |
| D4  | Checkbox shares the item icon's slot; the sidebar toolbar replaces a same-height footer row; the browser toolbar is a bottom bar (revision 3).                                                                                                                                | FR-9, FR-14, NFR-7         |
| D5  | Every bulk operation and Undo is one `guardedWrite` transaction over `items` only, computing writes from stored values.                                                                                                                                                       | FR-38, FR-39, FR-41, NFR-1 |
| D6  | Vanished or hidden targets are skipped and reported by reason; hierarchy failures refuse the whole move.                                                                                                                                                                      | FR-22, FR-40, FR-57        |
| D7  | Move and Trash act on top-level selected items; tags and favourites act on exactly the selected items.                                                                                                                                                                        | FR-20, FR-32, FR-35        |
| D8  | Per-field stamps give exact, field-scoped Undo conflict detection without a schema change.                                                                                                                                                                                    | FR-42, FR-46               |
| D9  | Undo is all-or-nothing first, with an explicit "Undo the others" that re-checks from scratch.                                                                                                                                                                                 | FR-45 to FR-50             |
| D10 | No optimistic bulk updates; memory is refreshed from IndexedDB after commit.                                                                                                                                                                                                  | FR-43, FR-44               |
| D11 | Single-item move, drag and drop, page reordering, tags, favourite and Trash use the same checked operations.                                                                                                                                                                  | FR-24, FR-30, FR-33, FR-37 |
| D12 | Existing `items-changed` announcements; no new message type; correctness never depends on messages.                                                                                                                                                                           | FR-52, FR-55               |
| D13 | The picker filters itself and renders at most 100 rows; dialogs and the transaction module load on first use.                                                                                                                                                                 | FR-25, NFR-5               |
| D14 | Schema v5 adds only the `rootOrder` and `[parentId+order]` indexes; `stamps` stays unindexed. The field is derived in one storage middleware, not by each writer.                                                                                                             | Spec §7                    |
| D15 | Drag and drop stays single-item.                                                                                                                                                                                                                                              | Non-goal                   |
| D16 | F002 reaches `main` only after F001 is approved for `main`, all tasks are done and every acceptance criterion passes; budget misses need the user's explicit approval. Met: F001 was merged first and F002 followed with pull request #2; the exceptions in D25 are approved. | NFR-2, NFR-3               |
| D17 | Transactions receive every originally selected id and recompute top-level items and visibility from stored chains read level by level.                                                                                                                                        | FR-39, FR-56, FR-58        |
| D18 | Destination ordering is read only inside the transaction, through the `[parentId+order]` and `rootOrder` indexes; a moved insertion sibling falls back to appending.                                                                                                          | FR-23, FR-59, FR-60        |
| D19 | Move Undo validates the combined proposed hierarchy and removes unsafe entries until a fixed point.                                                                                                                                                                           | FR-48, FR-63               |
| D20 | New and re-created rows never carry stamps; backups carry none; merges stamp any stamped field they change.                                                                                                                                                                   | FR-61, FR-62               |
| D21 | One tab-wide Pinia store holds the running operation, the running export and the Undo registry; composables are thin.                                                                                                                                                         | FR-16, FR-64               |
| D22 | One serialized library update queue re-reads IndexedDB for own results and remote reloads; pending optimistic patches are re-applied.                                                                                                                                         | FR-43, FR-65, NFR-13       |
| D23 | Failure reporting is decided by whether the transaction committed; post-commit failures never say "nothing changed".                                                                                                                                                          | FR-66, NFR-12              |
| D24 | Positions are plain numbers and may be fractions. An insertion writes one item; neighbours move over only when no number is left, as few as possible.                                                                                                                         | FR-68, NFR-3               |
| D25 | The 100 ms single-item target stays. The user approved two exceptions: the index repair after a schema v3 build wrote (210–632 ms), and rebalancing about 10,000 identical positions (about 0.8 s). No safeguard is relaxed for them.                                         | NFR-3, AC-39               |

## 16. Documentation and diagrams

The final Archify diagrams were generated in T16 (Q6). The Mermaid diagrams
in this document remain as the in-place reference.

| Diagram                                | Change                                                                                   |
| -------------------------------------- | ---------------------------------------------------------------------------------------- |
| `component-architecture`               | Selection store, bulk store, bulk repository, dialogs and the library update queue.      |
| `system-architecture`                  | No change: no new layer, store or worker.                                                |
| `entity-hierarchy`                     | No change: containment rules are unchanged.                                              |
| `database-relationships` (ERD)         | Optional `stamps` field and the schema v5 position indexes on `items`. No new store.     |
| `import-export-flow` (Flow G)          | Backups carry no stamps; restores strip them.                                            |
| New `library-selection-flow`           | Selection lifecycle and interactions (§5.1, §5.2).                                       |
| New `bulk-operation-flow`              | Pipeline, phases, stored checks, combined Undo check and update queue (§6, §9.5, §10.1). |
| `multi-tab-coordination-flow` (Flow K) | Library item reloads go through the update queue.                                        |

## 17. Changes made during implementation (revision 3)

- **Browser toolbar at the bottom.** Revision 2 put the browser toolbar in
  place of the header. Because the selection survives navigation (Q2), the
  breadcrumbs must stay usable while items are selected, so the toolbar is a
  bar along the bottom of the browser. Rows and the header do not move when it
  appears; only the scroll area gets shorter (AC-29 checks the boxes).
- **Toolbar names.** The browser toolbar is labelled "Selection" and the tree
  toolbar "Selected items in the library tree", so the two toolbars shown
  together have distinct accessible names.
- **Selection announcement** uses a plain `aria-live="polite"` region (no
  `role="status"`), so it does not compete with the existing status regions.
- **Selected tree rows** use the `--selection` tint (there is no `--mist`
  token) with a 2 px inset bar in `--primary`. The icon slot is 24 px wide.
- **Move picker.** The shared `Command` component always filters its own
  items, so the picker uses Reka `ListboxRoot`, `ListboxFilter` and
  `ListboxItem` directly (the parts `Command` is built on) with its own
  filtering and a 100-row cap.
- **Dialog host.** `MoveDialog` and `TagsDialog` are mounted once in
  `WorkspaceShell` and opened through `bulkStore.openDialog(kind, ids?)`;
  without ids they follow the selection while open. They keep their last
  content while animating closed. `TrashConfirmDialog` is loaded with the
  shell (its parts are already in the entry chunk) so the first confirmation
  does not wait for a download; its confirm button is a plain button because
  `AlertDialogAction` closes the dialog (answering "no") before its own click
  handler runs.
- **Result titles** name the item whenever exactly one item changed, even if
  more were selected ("Added “Epsilon” to favourites", "1 item already set").
- **Toolbar width.** The browser passes its own width (tracked with a
  `ResizeObserver`) to the selection bar, because the bar measuring itself
  when it appeared forced a page layout before the first paint.
- **Light selection checkbox.** Rows and both "Select all" boxes use
  `SelectCheckbox.vue`, one element with the shadcn-vue checkbox classes,
  `role="checkbox"`, `aria-checked` (including "mixed") and `data-state`.
  The shared component is a chain of four components with a slot, so every
  visible row re-rendered on each change, and its indicator read computed
  style whenever its state changed. A row's checkbox now updates only when
  its own state changes.
- **One "Select all" state.** `selectionStore.selectAllState(surface)` is
  worked out once per selection and surface contents and shared by the
  browser header and the bar.
- **Tree focus.** The tree restores focus after the selection empties only
  when focus was inside its own bar.
- **Performance fixes** from T15 measurements: see §12.
- **Fractional positions.** They replace renumbering all siblings, and the
  `[parentId+order]` index replaces reading all children of a folder (§7.4).
- **Root order index.** Schema v5 was added after the options that kept v4
  missed the single-item budget: see §7.4 and §14.

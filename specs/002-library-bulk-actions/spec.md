# F002: Library Bulk Actions — Specification

Status: **Implemented (revision 3) on branch `feat/002-library-bulk-actions`.
Not merged.** Revision 3 records the decisions on the open questions (§11)
and the layout adjustments found during implementation; the verification
results are in [docs/verification.md](../../docs/verification.md). Backlog
entry: [docs/tasks.md](../../docs/tasks.md) (F002, formerly F004). Companion
documents: [design.md](design.md) (how) and
[implementation-plan.md](implementation-plan.md) (task order, tests,
traceability).

Identifiers in this document (FR, NFR, AC, E, P, Q) belong to F002. References
to the multi-tab specification are written as "F001 FR-n".

Revision 2 keeps the scope, the architecture and schema v4. FR-1 to FR-55,
NFR-1 to NFR-12, AC-1 to AC-30 and E1 to E40 keep their numbers (some texts were
corrected); new items start at FR-56, NFR-13, AC-31 and E41. It adds: filtering
of the selection inside the transaction, stored ancestor checks for every
operation, ordering from stored records only, hierarchy validation of the
combined result of an Undo, stamp rules for backups and every other item
writer, one tab-wide operation state, a serialized library update queue,
separate reporting of failures before and after commit, a resolved duplicate
tag rule, preserved tag choices, and mandatory performance budgets.

## 1. Overview

The library can already select several items in the library browser, export
them together and move them to Trash with one Undo. F002 makes selection a
single model shared by the library browser and the sidebar library tree, and
adds moving, tagging and favouriting several items at once. Every bulk change
is one guarded IndexedDB transaction that re-checks the stored library before
writing, and every Undo refuses to overwrite changes made after the action, in
this tab or another.

F002 adds no backlog dependency. It builds on the F001 safeguards, which are
already in this branch's history (F001 commit `b2d9bc7` is an ancestor of
`feat/002-library-bulk-actions`): the generation-checked write transaction
(`guardedWrite`), content-free cross-tab announcements and revalidation, and
the rules for documents that are open, busy, unsaved or in conflict.

### 1.1 Already built (baseline)

| Capability                                                                     | Where                                                                                                        | Status in F002                                                               |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Browser selection: checkboxes, Ctrl/Cmd+click, Shift+click ranges              | `LibraryBrowser.vue` (component state)                                                                       | Kept; moved to the shared selection store                                    |
| "Select all" checkbox and selection toolbar in the browser header              | `LibraryBrowser.vue`                                                                                         | Kept; toolbar gains Move, Tags and Favourites                                |
| Esc clears the browser selection                                               | `LibraryBrowser.vue`                                                                                         | Kept; applies to both surfaces                                               |
| Export of a selection (PDF, EPUB, Markdown; nested items once)                 | `useExport.ts`, `exportService.collect`                                                                      | Kept unchanged; also offered from the tree                                   |
| Trash of a selection with one confirmation and one Undo                        | `useLibraryActions.trashMany`                                                                                | Replaced by one atomic transaction and a conflict-safe Undo                  |
| Single-item move, tags, favourite, Trash, drag and drop, notebook page reorder | `itemActions.ts`, `MoveDialog.vue`, `TagsDialog.vue`, `LibraryTree.vue`, `useNotebooks.ts`, `RightPanel.vue` | Kept as entry points; routed through the checked operations and shared state |
| Generation-checked writes and `items-changed` announcements                    | `guardedWrite.ts`, `messages.ts`, `coordinator.ts` (F001)                                                    | Reused unchanged                                                             |

### 1.2 Problems in the current implementation

| #   | Problem (today)                                                                                                                                                                                                                                                                                                                            | Where                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| P1  | Selection exists only in the browser, belongs to the open folder and is cleared when the folder changes. The tree selects one item at a time and uses `aria-selected` for the active document, so it cannot express a selection.                                                                                                           | `LibraryBrowser.vue`, `LibraryTree.vue`                                  |
| P2  | Move, tags and favourite act on one item at a time.                                                                                                                                                                                                                                                                                        | `itemActions.ts`, `MoveDialog.vue`, `TagsDialog.vue`                     |
| P3  | Bulk Trash runs one transaction per item. A storage error midway leaves some items trashed and others not.                                                                                                                                                                                                                                 | `useLibraryActions.trashMany`                                            |
| P4  | Undo of Trash calls `restore()`, which writes `trashedAt: null` without checking anything and may move the item to the root. It can revert a later Trash made in another tab or relocate an item another tab has since restored and moved.                                                                                                 | `useLibraryActions.trash/trashMany`, `libraryStore.restore`              |
| P5  | Moves are validated only against the tab's in-memory tree and written blindly, together with sibling orders computed from memory. Two tabs can each make a valid move that together form a cycle (A into B in one tab, B into A in the other). Items in a cycle are reached from no root, so they disappear from the tree and from export. | `libraryStore.move`, `tree.moveError`, `libraryRepository.patchItems`    |
| P6  | Editing tags writes the whole tag list captured when the dialog opened, so a tag added meanwhile by another tab is silently removed. The favourite action writes the negation of the tab's in-memory value.                                                                                                                                | `TagsDialog.save`, `libraryStore.setTags`, `libraryStore.toggleFavorite` |
| P7  | The destination picker renders one entry for every valid destination, with no limit, which does not scale to large libraries.                                                                                                                                                                                                              | `MoveDialog.vue`                                                         |
| P8  | Selection actions have no single-flight guard: a double click starts a second export.                                                                                                                                                                                                                                                      | `LibraryBrowser.exportSelection`                                         |
| P9  | A remote reload and a local write can update the in-memory library in either order, so a slower local update can show an older state than a remote one already applied.                                                                                                                                                                    | `libraryStore.patch`, `libraryStore.reloadItems`                         |

## 2. Goals and non-goals

### Goals

- One selection per tab, shared and kept consistent between the library
  browser and the library tree, with the same pointer and keyboard rules in
  both.
- Move, tag, favourite, export and Trash several items at once from either
  surface.
- Each bulk change is atomic: all of its writes commit or none do.
- No bulk change or Undo writes a value computed from a stale snapshot, and
  no move or Undo can create a cycle or an invalid nesting, across tabs.
- One Undo per bulk change, which never silently overwrites a later change.
- Single-item move, tags, favourite and Trash become safe in the same way,
  because they use the same operations and the same tab-wide state.
- Add one index (schema v5) for ordering at the root. No new dependency, worker, polling or backend.

### Non-goals

- Dragging a multi-selection. Drag and drop keeps moving the one dragged item.
- Bulk rename, bulk duplicate, bulk notebook or paper settings.
- Selection in the Recent, Favourites and Trash lists; bulk restore or bulk
  permanent deletion from Trash.
- Persisting the selection across reloads or sharing it between tabs.
- A library-wide undo history, Ctrl+Z for library actions, or redo.
- Undo after a reload: Undo records live only in the tab that made the change.
- A revision for every library item, or a new IndexedDB store or index.
- Repairing malformed hierarchies (cycles written by older builds). F002 only
  refuses to act on them safely.
- Changing how export orders, deduplicates or renders content.

## 3. Definitions

| Term                    | Meaning                                                                                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Surface                 | A place where items can be selected: the **browser** (children of the open folder, list or grid) or the **tree** (rows of the sidebar library tree).                                             |
| Selection               | The set of item ids selected in this tab. It is shared by both surfaces and held only in memory.                                                                                                 |
| Stored chain            | An item's ancestors as stored in IndexedDB, read parent by parent until a root item, a missing parent or a repeated id.                                                                          |
| Visible item            | An item that exists and whose stored chain reaches a root item or a missing parent without passing an item in Trash. An item with a missing parent is shown at the root, as the tree does today. |
| Detached item           | An item whose stored chain repeats an id (a cycle). It is reached from no root, so it is not visible. F002 never writes it and never offers it as a destination.                                 |
| Shown item              | A visible item rendered by a surface right now: in the browser, a child of the open folder; in the tree, a row of the expanded tree or, while searching, a matching row.                         |
| Not shown               | Selected but not shown in a given surface, for example inside a collapsed node, outside the search results or in another folder.                                                                 |
| Anchor                  | The item that a Shift range starts from: the last item toggled without Shift.                                                                                                                    |
| Active document         | The document open in the active workspace tab. Opening and selecting are independent.                                                                                                            |
| Top-level selected item | A selected item with no selected ancestor in the stored chain at commit time. Move and Trash act on top-level items; their descendants come with them.                                           |
| Eligible item           | An item an action may change: a visible item. Move adds the destination rules of FR-22.                                                                                                          |
| Bulk operation          | One move, tag change, favourite change or Trash over one or more items, written in one guarded transaction. Single-item actions are bulk operations of one item.                                 |
| Operation state         | The tab-wide record of the running bulk operation, the running export and the Undo records, shared by every entry point.                                                                         |
| Operation id            | A random id created for each bulk operation, each Undo and each backup merge.                                                                                                                    |
| Field stamp             | `items.stamps[field] = operation id`, written with every change of a stamped field: `favorite`, `tags`, `place` (`parentId` and `order`) or `trash` (`trashedAt`).                               |
| Undo record             | What a tab keeps in memory to undo one operation: its id, field, and for each changed item the value before and after.                                                                           |
| Undo conflict           | An entry that Undo must not revert: its stamp or value changed since the operation, or reverting it (alone or together with the other entries) would give an invalid hierarchy.                  |
| Library update queue    | The single serialized path through which the tab's in-memory library is updated from IndexedDB, for its own committed operations and for reloads caused by other tabs.                           |

## 4. User stories

- **US-1** I can select notes in the sidebar tree and see the same items
  selected in the library browser, and the reverse.
- **US-2** I can select several notes and notebooks and move them to another
  notebook or folder in one step, keeping their content, order and history.
- **US-3** I can add or remove a tag on many items at once without losing
  other tags they already have.
- **US-4** I can favourite or unfavourite many items at once, even when some
  are already favourites.
- **US-5** I can export or trash a selection from either the browser or the
  tree, and one Undo brings everything back.
- **US-6** If I undo after something else changed those items, Paperleaf tells
  me instead of overwriting the newer change or breaking the tree.
- **US-7** With Paperleaf open in two tabs, a bulk change in one never
  corrupts the library tree or loses a change made in the other.
- **US-8** Using only the keyboard or a screen reader, I can select, act on
  and clear a selection, and I always know how many items are selected.
- **US-9** On a phone or tablet I can select items by touch and reach every
  bulk action.
- **US-10** If I restore a backup, an old Undo can never change the restored
  items.

## 5. Functional requirements

**MUST** requirements are required for F002 to be checked in `docs/tasks.md`.
**SHOULD** requirements are expected unless a recorded technical reason
prevents them. "Built" marks behaviour that exists today and must be kept;
everything else was added by F002.

### 5.1 Unified selection

- **FR-1 (MUST)** Each tab has one selection, held in a Pinia store and shared
  by the browser and the tree. It stores item ids only, lives in memory, and
  is neither persisted nor shared with other tabs.
- **FR-2 (MUST)** Selecting never opens, closes or activates a document, and
  opening or activating a document never changes the selection. A plain
  click or Enter on a row keeps opening the item, as today (built).
- **FR-3 (MUST) Pointer.** In both surfaces: clicking a row's checkbox toggles
  that item; Ctrl/Cmd+click on a row toggles it (built in the browser); Shift
  with a click on a row or checkbox adds every item between the anchor and the
  clicked item, in the order of the surface clicked (built in the browser).
  If the anchor is not shown in that surface, Shift+click toggles the clicked
  item and makes it the anchor. Ranges add to the selection and never remove
  items.
- **FR-4 (MUST) Tree keyboard.** Space toggles the focused row; Shift+Space
  adds the range from the anchor to the focused row; Shift+ArrowUp and
  Shift+ArrowDown move focus and add the newly focused row; Ctrl/Cmd+A selects
  all shown rows (FR-5); Esc clears (FR-6). Enter opens or expands as today.
  Delete moves the selection to Trash when the focused row is selected, and
  otherwise the focused item, as today. Arrow keys, Home, End and F2 keep their
  current behaviour.
- **FR-5 (MUST) Select all shown.** The browser's "Select all" checkbox
  (built) and Ctrl/Cmd+A, pressed while focus is in a surface but not in a
  text field, add every shown item of that surface. When every shown item is
  already selected, the checkbox deselects the shown items only; selected
  items that are not shown stay selected. While the tree is searching, only
  matching rows are added, not the ancestor rows shown for context. Items
  inside collapsed nodes are never added.
- **FR-6 (MUST) Esc.** Esc clears the selection when focus is in the browser,
  the tree, a selection toolbar or the page body. Menus, dialogs and popovers
  handle Esc first; Esc in the editor or in a text field never clears the
  selection.
- **FR-7 (MUST) Count.** Each selection toolbar shows "N selected" in a polite
  live region. When some selected items are not shown in that surface it shows
  "N selected · M not shown".
- **FR-8 (MUST) States.** A selected row shows a checked checkbox and a
  selection marker; the active document keeps its current highlight. The two
  states are distinguishable without colour and can appear together. The tree
  uses `aria-multiselectable="true"`; `aria-selected` reflects the selection
  and `aria-current="page"` marks the active document (today `aria-selected`
  marks the active document).
- **FR-9 (MUST)** Every browser and tree row has a selection checkbox named
  "Select ‹title›". With a fine pointer it appears on hover or focus; it is
  always visible while the selection is not empty and on devices without
  hover.

### 5.2 Selection lifecycle

- **FR-10 (MUST)** The selection is kept when the user opens another folder
  or a breadcrumb in the browser, expands or collapses tree nodes, changes the
  search text or tag filter, switches between the browser and an open
  document, or switches sidebar sections. Items that are no longer shown stay
  selected and are counted as not shown (FR-7). Today the browser clears its
  selection when the folder changes.
- **FR-11 (MUST)** An item leaves the selection when it stops being visible:
  deleted forever, moved to Trash, placed under an item in Trash, or detached,
  whether in this tab or another. Removal caused by another tab is announced
  once per batch ("2 selected items are no longer in the library"). Items that
  another tab moves, renames, tags or favourites stay selected.
- **FR-12 (MUST)** The selection is cleared when the library is replaced or
  the tab enters the F001 reload-needed state, and bulk actions are disabled
  until reload.
- **FR-13 (MUST)** After a move, tag or favourite change the selection is kept.
  After Trash the trashed items leave the selection (FR-11), so a fully
  trashed selection ends empty, as today. Undo does not change the selection.

### 5.3 Selection toolbar and operation state

- **FR-14 (MUST)** While the selection is not empty, a selection toolbar
  appears as a bar along the bottom of the browser and, while the library tree
  is shown, in the sidebar footer (in place of the footer). (Revision 3: the
  browser bar no longer replaces the header, because the selection now
  survives navigation (Q2) and the location breadcrumbs must stay usable.)
  Both are bound to the same selection and offer: Move…, Tags…, Favourites
  (FR-31), Export (PDF, EPUB, Markdown), Move to Trash and Clear selection. The
  browser toolbar keeps its "Select all" checkbox.
- **FR-15 (MUST)** An action that cannot apply to the current selection is
  shown disabled, with the reason available as a tooltip and to assistive
  technology. All mutating actions are disabled while a bulk operation of this
  tab is running (FR-64).
- **FR-16 (MUST) Single flight.** A tab runs at most one bulk operation (move,
  tags, favourite, Trash or Undo) at a time, whichever entry point starts it
  (FR-64). While an export started from a selection toolbar runs, Export is
  disabled everywhere in the tab. Repeated or concurrent activation does
  nothing and starts no second operation.
- **FR-17 (MUST) Feedback.** An operation still running after 300 ms shows a
  busy indicator and a status such as "Moving 120 items…". Success shows a
  toast with the counts of FR-57 and Undo. A failure before commit shows an
  error toast with the reason and states that nothing was changed (FR-66).

### 5.4 Bulk move

- **FR-18 (MUST)** Move… opens a searchable destination picker that lists the
  library root (when allowed) and every visible container that can hold all
  top-level selected items, each with its path. It never lists a selected
  item, a descendant of one, an item in Trash or a detached item.
- **FR-19 (MUST)** When no destination can hold every top-level selected item,
  the picker says so and names the kinds that cannot be placed together (for
  example "Pages and notebooks cannot be moved to the same place"). Partial
  moves are not offered.
- **FR-20 (MUST) Parent and descendants.** Only top-level selected items move,
  where "top-level" is recomputed inside the transaction (FR-56). A selected
  item inside another selected item moves with its ancestor and keeps its
  place in it. Items already directly inside the destination are not
  rewritten.
- **FR-21 (MUST) Preserved data.** A move changes only `parentId` and `order`
  of the top-level items (plus their `place` stamp). Ids, titles, tags,
  favourites, timestamps, settings, descendants, document records, document
  revisions and version history are unchanged, and no document body is read or
  written.
- **FR-22 (MUST) Hierarchy rules.** Inside the move transaction, using stored
  data, the destination must exist, be visible (not detached, not under an item
  in Trash), be allowed to hold each moving item's kind, and be neither a
  moving item nor a descendant of one. If any rule fails, nothing is written,
  the user is told why and can choose another destination.
- **FR-23 (MUST) Order.** Moved items are placed after the destination's
  existing children, in the order they have in the library tree. The
  destination's children are read from IndexedDB inside the transaction
  (FR-59). Each moved container keeps the order of its own children.
- **FR-24 (MUST)** The single-item Move to… action, drag and drop in the tree
  and notebook page reordering use the same checked move. Drag and drop and
  page reordering keep their insertion point, with the rules of FR-60.
- **FR-25 (SHOULD)** The picker filters in memory and renders at most 100
  matching destinations, with a hint to refine the search when more match.

### 5.5 Bulk tags

- **FR-26 (MUST)** Tags… opens a dialog listing every tag present on any
  selected item with its state: on all selected items, or on some ("on 3 of
  8"). The user can also add a new or existing tag.
- **FR-27 (MUST)** For each tag the user chooses one of: leave as is (the
  default; only meaningful for a tag on some items), add to all, or remove
  from all. Saving applies exactly those additions and removals to each
  selected item. Every other tag on every item stays as stored, including tags
  added by another tab after the dialog opened.
- **FR-28 (MUST) Normalization and duplicates.** New tags are normalized with
  the existing rule (trimmed, leading `#` removed, spaces as hyphens, lower
  case, at most 40 characters); empty tags are ignored. Stored tags are
  compared by their normalized form, so adding a tag never creates a second
  copy and removing a tag removes every stored spelling of it. When an item is
  written by a tag change, its tag list keeps each normalized tag once, at the
  position and in the spelling of its first occurrence, so an item that
  already held duplicate tags ends without them. Selected items are written
  only when their resulting list differs from the stored one (FR-29).
- **FR-29 (MUST)** Only items whose tag list actually changes are written;
  they get a new `updatedAt`, as a tag change does today. The success message
  counts the changed items.
- **FR-30 (MUST)** The single-item Edit tags… action uses the same dialog and
  the same additions and removals, so it no longer overwrites tags added by
  another tab.

### 5.6 Bulk favourites

- **FR-31 (MUST)** The Favourites control offers "Add to favourites" when no
  selected item is a favourite, "Remove from favourites" when all are, and
  both when the state is mixed, labelled with "3 of 8 are favourites".
- **FR-32 (MUST)** The chosen value is written to every eligible selected item
  that does not already have it (each selected item, not its descendants). No
  other field changes, and `updatedAt` is unchanged, as today.
- **FR-33 (MUST)** The single-item favourite actions (item menus and the right
  panel) write the value named by their label instead of negating the tab's
  in-memory value.

### 5.7 Export and Trash from both surfaces

- **FR-34 (MUST) Export.** Both toolbars export the selection. Items are passed
  in library tree order, which equals the current browser order for a
  selection within one folder, so existing ordering is kept. A selected item
  inside another selected item is exported once, and selected items that are
  not shown are included (export rules built).
- **FR-35 (MUST) Trash.** Both toolbars, and Delete in the tree (FR-4), move the
  selection to Trash with one confirmation when the "confirm before Trash"
  setting is on (built). When the selection includes items not shown in the
  surface where Trash was chosen, a confirmation always appears and states how
  many. One transaction moves every eligible top-level item (recomputed inside
  the transaction, FR-56) to Trash, and one toast offers Undo.
- **FR-36 (MUST)** Workspace tabs of trashed documents follow the F001 rules:
  pending saves complete into the trashed document first; documents with an
  interaction in progress, unsaved edits, a title draft or a conflict stay open
  until those are resolved; other tabs close.
- **FR-37 (MUST)** The single-item Move to Trash action uses the same
  transaction and the same Undo.

### 5.8 Transactions and data integrity

- **FR-38 (MUST)** Every bulk operation and every Undo is one `guardedWrite`
  transaction, so the F001 generation and coordination checks apply (F001
  FR-11). All of its writes commit or none do.
- **FR-39 (MUST)** Inside the transaction the operation re-reads every
  originally selected item and its stored chain (and, for a move, the
  destination's chain and children), and computes each write from the stored
  values: tag additions and removals applied to the stored tags, explicit
  favourite values, Trash from the stored `trashedAt`, and moves against the
  stored hierarchy. Nothing is written from the tab's in-memory copy of an
  item.
- **FR-40 (MUST) Vanished items.** Items that no longer exist, are not visible
  (under an item in Trash) or are detached when the transaction runs are
  skipped and reported by reason (FR-57); the others are written in the same
  transaction. For a move, a failed hierarchy rule refuses the whole move
  (FR-22). When nothing is left to change, nothing is written and the user is
  told.
- **FR-41 (MUST) Metadata only.** Bulk operations write only the fields they
  own, `updatedAt` for tag changes, and field stamps. They never write titles,
  documents or versions, never read document bodies, and never change a
  document revision.
- **FR-42 (MUST) Field stamps.** Every change of a stamped field (`favorite`,
  `tags`, `place`, `trash`) by an existing item writer writes that field's
  stamp in the same write, keeping the stamps of other fields. This covers bulk
  operations, Undo, single-item actions, drag and drop and page reordering
  (including siblings whose order changes), restoring from Trash and backup
  merging (FR-62). New and re-created rows follow FR-61.
- **FR-43 (MUST)** After commit, the tab's in-memory library is refreshed
  from IndexedDB through the library update queue (FR-65). Nothing is shown as
  done before the commit.
- **FR-44 (MUST) Storage failures.** A quota error, aborted transaction or
  closed connection writes nothing; the selection and the in-memory library
  stay as they were; an error toast says that nothing was changed.
  `LibraryReplaced` and `NewerBuildActive` lead to the F001 reload-needed
  state. Failures after commit follow FR-66.
- **FR-56 (MUST) Selection filtering in the transaction.** Move and Trash pass
  every originally selected id, not a list filtered in memory. Inside the
  transaction the top-level items are recomputed from the stored chains. An
  explicitly selected item that another tab moved out of a selected container
  is now top-level and is moved or trashed on its own. An unselected item that
  another tab moved into a selected container travels with it and is not
  written.
- **FR-57 (MUST) Accurate results.** Every result reports, for the originally
  selected ids: changed; carried with a selected ancestor (move, Trash); already
  in place or already holding the value (not written); and skipped, by reason
  (deleted, in Trash, detached). The numbers add up to the selection size, and
  the toast names the non-zero ones.
- **FR-58 (MUST) Stored ancestor checks.** Move, Tags, Favourites and Trash
  check each selected item's stored chain inside the transaction. Items under
  an item in Trash or detached are skipped. A missing parent ends the chain:
  the item counts as visible at the root, as the tree shows it. A repeated id
  ends the walk, so malformed data never causes an endless loop. Only item
  records are read, never document bodies; the reads are the selected rows and
  their distinct ancestors, loaded one level at a time.
- **FR-59 (MUST) Ordering from stored records.** Destination ordering is
  computed only from records read inside the guarded transaction: the
  destination's children through the `[parentId+order]` index, or, for the
  library root, the `rootOrder` index. That field equals `order` on root items
  outside the Trash and is absent on all others; it is kept in step in the same
  transaction as every item write. An entry left wrong by an older build must
  never decide an order. No order is computed from the tab's in-memory library.
  Siblings with equal order keep a deterministic order by title, then id.
- **FR-68 (MUST) Fractional positions.** An item placed between two siblings
  gets a position between theirs, a fraction if needed, and only that item is
  written. When the two positions are equal or no number is left between them,
  a small range of neighbours is spread out again, never the whole list unless
  nothing smaller has room. Neighbours that move over keep their relative
  order, get the operation's `place` stamp and are part of its Undo. A
  position that is not a usable number never decides an order; it is replaced
  when the library loads, when a backup is read or when an item is dropped
  next to it.
- **FR-60 (MUST) Insertion targets.** Drag and drop and page reordering name
  the sibling to insert before. If at commit that sibling is no longer a
  visible child of the destination (moved, trashed, detached or deleted), the
  item is placed at the end of the destination and the result says so. If the
  destination itself fails FR-22, the drop is refused and nothing is written.
- **FR-61 (MUST) No inherited stamps.** Every path that creates or re-creates
  an item row writes it without stamps: creating, duplicating, importing,
  seeding sample content, recovery's Save as a new note, backup merge (added
  items, including items re-added under an id that was deleted, and "from
  backup" copies) and replace restore. Backups are written without stamps, and
  stamps in any backup file are removed when it is read.
- **FR-62 (MUST) Stamps in backup merge.** When a backup merge changes a
  stamped field of an existing item, it writes a fresh stamp for that field
  with the merge's operation id in the same transaction. Stamps of fields the
  merge does not change are kept. (Today merge changes no stamped field of an
  existing item; the rule covers any future change.)
- **FR-65 (MUST) Library update queue.** All updates of the in-memory library
  from IndexedDB, both after this tab's commits and for reloads caused by other
  tabs or revalidation, run one at a time through one queue, and each reads
  IndexedDB when it runs. A bulk result is applied by re-reading the written
  ids in that queue, never by applying rows captured earlier, so a slower local
  update cannot replace a newer state already shown. Existing optimistic
  single-item patches that are still being written are applied again on top of
  a reloaded row until they commit or fail.
- **FR-66 (MUST) Failure phases.** A failure before or during commit is
  reported as "nothing was changed". A failure after commit (refreshing the
  in-memory library, announcing, building the message) is reported as a
  completed operation with its counts and Undo, plus a note that the library
  view will refresh; a full reload is queued. A committed operation is never
  reported as having changed nothing.

### 5.9 Undo

- **FR-45 (MUST)** Every successful bulk operation (move, tags, favourite,
  Trash), including a single-item one, offers one Undo in its result toast.
  Undo reverts the whole operation in one transaction.
- **FR-46 (MUST)** Undo reverts an item only if the item's stamp for the field
  still equals the operation id and its stored value still equals the value
  the operation wrote. Any other item is an undo conflict. An item without a
  stamp, including one re-created by a backup restore, never matches.
- **FR-47 (MUST)** When any entry conflicts, Undo first writes nothing and
  tells the user how many items changed since ("3 of 12 items changed since.
  Undo the other 9?"). "Undo the others" reverts only the entries that still
  pass every check, re-checked in a new transaction, including the combined
  hierarchy check of FR-63. A conflicting entry is never written.
- **FR-48 (MUST)** Undo of a move restores each reverted item's original
  `parentId` and `order` only after the combined hierarchy check of FR-63
  passes for it.
- **FR-49 (MUST)** Undo of Trash restores only items whose `trashedAt` and stamp
  are unchanged, in their original place, without the root fallback of
  `restore()`. An item whose ancestor was moved to Trash afterwards is restored
  but stays hidden with that ancestor, and the message says so.
- **FR-50 (MUST)** Undo runs once: its button is disabled after use and while it
  runs. A repeated or concurrent Undo of the same operation reverts nothing,
  because the first one replaced the stamps.
- **FR-51 (MUST)** Undo stays available in its toast for at least 10 seconds or
  until the toast is dismissed. Undo records exist only in the tab that made
  the change, in its shared operation state, and are lost on reload.
- **FR-63 (MUST) Combined hierarchy check.** For a move Undo, the candidate
  entries are those whose stamp and value match. The check builds the
  hierarchy that would result from applying all candidates together to the
  stored hierarchy. A candidate is a conflict when, in that result, its item
  would lie on a cycle, its original parent would be missing, detached or
  under an item in Trash, or its original parent could not hold its kind.
  Conflicting candidates are removed and the check repeats until no candidate
  changes. Cycles formed only by a combination of individually valid
  reversions are found this way. "Undo the others" repeats the whole check in
  its own transaction. An Undo that would create a cycle or invalid nesting is
  never committed.

### 5.10 Multiple tabs and shared state

- **FR-52 (MUST)** After commit a tab announces `items-changed` with the ids it
  wrote (split into messages under 1 KB), never titles, tags or other content
  (F001 FR-12). Receivers reload those items through their library update
  queue and update their selection (FR-11).
- **FR-53 (MUST)** Open move and tag dialogs recompute their destinations or tag
  states when items reload (keeping tag choices, FR-67). If the selection
  becomes empty while a dialog is open, the dialog closes and says why. The
  commit re-checks everything regardless (FR-39).
- **FR-54 (MUST)** Moves and tag or favourite changes never close, reload or save
  open documents; paths and breadcrumbs update. Trash in another tab follows
  F001 FR-13, FR-27 and FR-49.
- **FR-55 (MUST)** No F002 safety rule depends on messages or presence. A tab that
  missed every message still cannot write a stale value or a cycle, because the
  transaction re-checks stored data (F001 FR-5).
- **FR-64 (MUST) One operation state per tab.** Both selection toolbars, item
  context and row menus, the right panel, keyboard shortcuts (Delete), drag
  and drop, page reordering, the move and tag dialogs and every Undo toast use
  one tab-wide operation state: one running bulk operation, one running
  selection export and one Undo registry. Separate component or composable
  instances never start a second operation.
- **FR-67 (MUST) Tag choices survive reloads.** While the tag dialog is open,
  the user's choices are kept per normalized tag when the summary is refreshed
  by remote changes: counts update, a tag that appears gets "leave as is", and
  a tag with a choice stays listed even if no selected item has it any more.
  Saving applies the choices to the selection as it is at save time, re-read
  inside the transaction.

## 6. Non-functional requirements

NFR-2 and NFR-3 are mandatory budgets. A measured miss blocks the merge unless
the user explicitly approves a recorded deviation (implementation plan §4).

| ID     | Area             | Requirement                                                                                                                                                                                                                                                                                                           |
| ------ | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-1  | Integrity        | No bulk operation or Undo writes a field value taken from a stale snapshot, creates a cycle or an invalid nesting, or leaves an operation half applied.                                                                                                                                                               |
| NFR-2  | Selection speed  | (Mandatory budget.) Toggling, a Shift range and select all update both surfaces within 50 ms for a folder of 2,000 items and a library of 10,000 items on a mid-range laptop. The virtualized tree renders only its window of rows.                                                                                   |
| NFR-3  | Operation speed  | (Mandatory budget.) A bulk operation over 1,000 items commits within 1 second (p95) on a mid-range laptop, including a move to the library root; a single-item move within 100 ms. Operations read only item records and `meta`: the selected rows, their ancestor chains and, for moves, the destination's children. |
| NFR-4  | Memory           | The selection holds ids only. An Undo record holds ids and the changed field values only. A tab keeps at most 10 Undo records and releases each when its toast closes. No document content is loaded by any bulk action except export.                                                                                |
| NFR-5  | Startup and size | At most 3 KB gzip added to the entry chunk. The move and tag dialogs and the bulk transaction module load on first use. No new dependency, worker or timer-based polling.                                                                                                                                             |
| NFR-6  | Accessibility    | The tree follows the WAI-ARIA multi-select tree pattern; every checkbox, toolbar control and dialog is labelled and keyboard reachable; focus returns to the invoking control after a dialog; remote changes never move focus; targets are at least 24 × 24 px; layouts work at 320 px.                               |
| NFR-7  | Visual stability | Showing or hiding a toolbar or checkbox moves no header, row or item: the sidebar toolbar replaces a footer row of the same height, the browser bar takes its height from the bottom of the scroll area only, and checkboxes take the place of the item icon. Remote updates cause no flicker.                        |
| NFR-8  | Appearance       | Aubergine and Rosewood tokens and existing shadcn-vue components (Checkbox, Dialog, Command, DropdownMenu, Tooltip, Sonner) in light and dark appearance.                                                                                                                                                             |
| NFR-9  | Privacy          | Messages carry item ids only. Nothing leaves the device.                                                                                                                                                                                                                                                              |
| NFR-10 | Testability      | Selection, planning and hierarchy validation are pure TypeScript with unit tests; transactions are tested with `fake-indexeddb`, several connections and the F001 race helpers, never fixed delays; browser behaviour is covered by targeted Playwright specs with at most 2 workers.                                 |
| NFR-11 | Compatibility    | Schema v5 upgrades older databases in one transaction without changing user data; older backups restore; current Chromium, Firefox and Safari.                                                                                                                                                                        |
| NFR-12 | Honest messages  | Messages state exactly what changed; a partial Undo is never reported as a full one, and a committed operation is never reported as having changed nothing.                                                                                                                                                           |
| NFR-13 | Consistency      | The in-memory library never shows an older stored state of an item after a newer one has been shown, whatever order local results and remote reloads complete in.                                                                                                                                                     |

## 7. Data and schema impact

| Change                                                                | Schema version | Notes                                                                                                                                      |
| --------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `items.stamps?: { favorite?, tags?, place?, trash? }` (operation ids) | none           | Optional and not indexed. Missing on existing items, which therefore match no Undo record. See design §9.                                  |
| New and re-created rows carry no stamps                               | none           | Create, duplicate, import, sample seeding, recovery's Save as a new note, merge additions and copies, replace restore (FR-61).             |
| `items.rootOrder?: number`, indexed                                   | v5             | Copy of `order` on root items outside the Trash, absent elsewhere. Filled in by the upgrade, then kept by the storage layer.               |
| Index `[parentId+order]` on `items`                                   | v5             | Finds a position in a container without reading all its children. No new field.                                                            |
| `items.order` may be a fraction                                       | none           | Any number up to 2^53 in size. Older builds sort fractions correctly.                                                                      |
| `meta.coordinationVersion` = 2                                        | v5             | Makes schema v4 builds refuse to write, because they do not know the new field.                                                            |
| Backups                                                               | none           | Written without `stamps` and `rootOrder`; both are removed from any backup file when it is parsed. The backup format version is unchanged. |
| Cross-tab messages                                                    | none           | Existing `items-changed` and `items-deleted` only.                                                                                         |
| Selection, operation state and Undo records                           | none           | Memory only; nothing in IndexedDB or localStorage.                                                                                         |

Records stay valid without `stamps`, and a missing stamp matches no Undo
record. The v5 upgrade adds `rootOrder` to existing root items and changes no
other item data. It also adds the `[parentId+order]` index over existing
fields. It is atomic and can be repeated. Whole-number positions stay as they
are; fractions need no migration and no new backup format. F010 and F011 use v6 or
later.

Older builds that keep writing to the database update fields without updating
stamps. Undo compares both the stamp and the value (FR-46), so a later change
by an older build is detected unless it writes back exactly the value F002
wrote. An older build can also write a cycle; F002 then treats those items as
detached (FR-58) but cannot repair them. Both limits match F001 §6.3.

## 8. Edge cases and failure scenarios

| #   | Scenario                                                                                                                      | Required outcome                                                                                                                            | FR            |
| --- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| E1  | Items are selected in the tree, then the browser opens their folder.                                                          | The browser shows the same items checked.                                                                                                   | FR-1, FR-10   |
| E2  | A selected node is collapsed.                                                                                                 | Its selected descendants stay selected; the tree toolbar says how many are not shown.                                                       | FR-7, FR-10   |
| E3  | The search text changes so that selected items no longer match.                                                               | They stay selected and are counted as not shown.                                                                                            | FR-10         |
| E4  | Shift+click in the tree when the anchor was set in the browser and is not shown in the tree.                                  | The clicked item is toggled and becomes the anchor.                                                                                         | FR-3          |
| E5  | Ctrl/Cmd+A while the tree is searching.                                                                                       | Only matching rows are selected, not their context ancestors.                                                                               | FR-5          |
| E6  | Esc while typing in the editor or the search field.                                                                           | The selection is unchanged.                                                                                                                 | FR-6          |
| E7  | A container and two of its descendants are selected and moved.                                                                | Only the container moves; the descendants keep their place inside it and are reported as carried.                                           | FR-20, FR-57  |
| E8  | The destination is one of the selected items or inside one.                                                                   | It is not offered; if it became so through another tab, the move is refused and nothing is written.                                         | FR-18, FR-22  |
| E9  | Tab A moves X into Y while tab B moves Y into X.                                                                              | IndexedDB orders the two transactions; the second finds the cycle in stored data and is refused.                                            | FR-22, FR-55  |
| E10 | The destination is moved to Trash or deleted in another tab before the move commits.                                          | The move is refused; nothing is written.                                                                                                    | FR-22         |
| E11 | The selection mixes kinds that no destination can hold (a page and a notebook).                                               | The picker explains which kinds conflict and offers nothing.                                                                                | FR-19         |
| E12 | Some selected items are already inside the destination.                                                                       | They are not rewritten and are reported as already in place; the others are appended after the existing children.                           | FR-20, FR-23  |
| E13 | A selected item is deleted forever in another tab before a bulk tag change commits.                                           | It is skipped and reported as deleted; the others are tagged in the same transaction.                                                       | FR-40, FR-57  |
| E14 | Another tab adds tag "draft" to an item after this tab opened the Tags dialog and removed "old".                              | The item ends with "draft" and without "old".                                                                                               | FR-27, FR-39  |
| E15 | A tag is added that some items already have.                                                                                  | Items that have it are not written unless they also hold duplicates; no duplicate appears.                                                  | FR-28, FR-29  |
| E16 | Favourite with a mixed selection.                                                                                             | Both choices are offered; only items that change are written.                                                                               | FR-31, FR-32  |
| E17 | The transaction fails halfway (quota, abort).                                                                                 | Nothing is written; the tree and selection stay as they were; the error says nothing was changed.                                           | FR-38, FR-44  |
| E18 | Undo after another tab changed the tags of one of the tagged items.                                                           | Undo writes nothing and offers to undo the others; the changed item keeps its new tags.                                                     | FR-46, FR-47  |
| E19 | Undo of a move after the original parent was moved to Trash.                                                                  | That item conflicts; the others can be undone.                                                                                              | FR-63         |
| E20 | Undo of a move after the original parent was moved inside the moved item.                                                     | That item conflicts, because moving back would form a cycle.                                                                                | FR-63         |
| E21 | Undo of Trash after another tab restored one item and trashed it again.                                                       | That item conflicts (new `trashedAt` and stamp); it stays in Trash.                                                                         | FR-46, FR-49  |
| E22 | Undo of Trash after the parent of a trashed item was itself moved to Trash.                                                   | The item is restored but stays hidden with its parent, and the message says so.                                                             | FR-49         |
| E23 | Undo is clicked twice, or two Undo calls race.                                                                                | The operation is reverted once; the second finds new stamps and changes nothing.                                                            | FR-50         |
| E24 | Undo after this tab moved the same items again.                                                                               | They conflict with the newer move; nothing is overwritten.                                                                                  | FR-46         |
| E25 | Undo of favourite after another tab unfavourited and re-favourited an item.                                                   | Its stamp differs, so it conflicts, even though its value is back to what the operation wrote.                                              | FR-46         |
| E26 | Another tab deletes or trashes selected items.                                                                                | They leave the selection with one polite announcement; open dialogs update.                                                                 | FR-11, FR-53  |
| E27 | Another tab moves or renames selected items.                                                                                  | They stay selected; the tree shows the new place and title.                                                                                 | FR-11         |
| E28 | This tab missed all messages (no BroadcastChannel, suspended) and acts on stale items.                                        | The transaction re-reads stored data; no stale value or cycle is written.                                                                   | FR-39, FR-55  |
| E29 | The library is replaced from a backup while a bulk operation or Undo is pending.                                              | The generation check refuses it; the selection is cleared; F001 reload-needed applies.                                                      | FR-12, FR-38  |
| E30 | Trash includes a document open with unsaved edits or a pen stroke in progress.                                                | Pending edits are saved into the trashed document; the busy or dirty tab stays open until resolved.                                         | FR-36         |
| E31 | Export is clicked twice quickly, or from both toolbars.                                                                       | One export runs.                                                                                                                            | FR-16, FR-64  |
| E32 | Export of a selection spanning several folders, with some items not shown.                                                    | All selected items are exported once, in library tree order.                                                                                | FR-34         |
| E33 | Trash with items not shown in the current surface and "confirm before Trash" off.                                             | A confirmation states how many selected items are not shown.                                                                                | FR-35         |
| E34 | 10,000-item library, select all rows of the expanded tree.                                                                    | The selection updates within the NFR-2 budget; only visible rows re-render.                                                                 | NFR-2         |
| E35 | A bulk operation over 1,000 items.                                                                                            | It commits within the NFR-3 budget, with a busy indicator after 300 ms.                                                                     | FR-17, NFR-3  |
| E36 | An older Paperleaf build changes the favourite of a selected item between the operation and Undo.                             | Undo detects the changed value and treats the item as a conflict; an older build writing back the same value is a documented limit.         | FR-46, §7     |
| E37 | Drag and drop of one item while another tab has moved its destination inside it.                                              | The checked move refuses the drop; nothing is written.                                                                                      | FR-24         |
| E38 | Moving handwritten pages to a note with different paper defaults.                                                             | Page content and overrides are unchanged; inherited paper follows the new parent, as a single move does today.                              | FR-21         |
| E39 | The selection becomes empty while the Tags or Move dialog is open (remote Trash).                                             | The dialog closes and says why.                                                                                                             | FR-53         |
| E40 | Undo is pressed after the toast's record was released (more than 10 operations later).                                        | Not possible: the toast closed with its record; the oldest records go first.                                                                | FR-51, NFR-4  |
| E41 | Undo of two moves whose reversions are each valid but together form a cycle (X back into A inside Y, Y back into B inside X). | Both entries conflict; nothing is written; "Undo the others" also writes neither.                                                           | FR-63         |
| E42 | After a first Undo attempt reports conflicts, another tab changes the hierarchy before "Undo the others".                     | The second transaction repeats the combined check on the new stored state and writes only entries that are still safe.                      | FR-47, FR-63  |
| E43 | A selected item is moved out of a selected container by another tab before Move or Trash starts.                              | It is now top-level and is moved or trashed on its own; the result counts it as changed.                                                    | FR-56, FR-57  |
| E44 | An unselected item is moved into a selected container by another tab before Move or Trash starts.                             | It travels with the container and is not written.                                                                                           | FR-56         |
| E45 | An item trashed by an operation is deleted forever, then merged back from a backup under the same id, before Undo.            | The re-added row has no stamps, so Undo treats it as a conflict and leaves it as restored.                                                  | FR-46, FR-61  |
| E46 | Two tabs move items to the library root at the same moment.                                                                   | The transactions run one after the other; each appends after the root items it reads, so no orders collide and the result is deterministic. | FR-59         |
| E47 | Tags or Favourites on selected items whose container another tab moved to Trash.                                              | They are skipped as in Trash (and normally already pruned from the selection).                                                              | FR-40, FR-58  |
| E48 | Stored data holds a cycle written by an older build.                                                                          | Its items are detached: skipped, never offered as destinations, and walks end at the repeated id.                                           | FR-58         |
| E49 | A selected item's parent record is missing.                                                                                   | The item counts as visible at the root, as the tree shows it, and can be tagged, favourited, moved or trashed.                              | FR-58         |
| E50 | A remote reload with newer data completes between this tab's commit and its own refresh.                                      | The queue applies both in order and each reads IndexedDB when it runs, so the newer state stays shown.                                      | FR-65, NFR-13 |
| E51 | Refreshing the in-memory library fails after a committed operation.                                                           | The operation is reported as done with its counts and Undo; a note says the view will refresh; a full reload is queued.                     | FR-66         |
| E52 | Trash is chosen in both toolbars at once, or from the toolbar and the Delete key.                                             | One operation runs; the other does nothing.                                                                                                 | FR-16, FR-64  |
| E53 | Another tab changes tags while this tab's Tags dialog has choices pending.                                                    | The summary counts update; the choices stay; saving applies them to the current stored tags.                                                | FR-67         |
| E54 | Selected items already hold duplicate tags (for example "draft" and "Draft").                                                 | An item written by the change keeps each tag once, in its first spelling; removing "draft" removes both.                                    | FR-28         |
| E55 | The sibling named as a drag-and-drop insertion point is moved or deleted before commit.                                       | The item is placed at the end of the destination and the result says so.                                                                    | FR-60         |
| E56 | An item is dropped between two siblings with consecutive positions.                                                           | It gets a fraction; no sibling is written.                                                                                                  | FR-68         |
| E57 | Siblings share a position, or repeated drops at one spot use up the numbers between two items.                                | A small range of neighbours moves over; the shown order is exactly the requested one, and Undo restores every position.                     | FR-68         |
| E58 | A stored or restored position is missing, text or not finite.                                                                 | The item is shown last among its siblings and gets a valid position after them.                                                             | FR-68         |

## 9. Acceptance criteria

Tests are named in
[implementation-plan.md §5](implementation-plan.md#5-testing-strategy). "Two
pages" means two Playwright pages in one browser context, which share
IndexedDB and BroadcastChannel like real tabs. Races use controlled promises,
barriers and several IndexedDB connections, never arbitrary delays. Every
criterion is mandatory (implementation plan §4).

### Selection

- **AC-1** Selection consistency: items selected in the tree are checked in the
  browser when their folder is opened, and items selected in the browser show
  as selected rows in the tree; the counts match. (FR-1, FR-8, FR-10, E1)
- **AC-2** Pointer interactions in both surfaces: checkbox, Ctrl/Cmd+click and
  Shift+click ranges; a plain click opens without changing the selection;
  Shift+click with an anchor not shown in that surface toggles. (FR-2, FR-3,
  E4)
- **AC-3** Tree keyboard: Space, Shift+Space, Shift+Arrow, Ctrl/Cmd+A (including
  search mode, matches only), Esc, Enter and Delete behave as FR-4 to FR-6;
  Esc in the editor or the search field keeps the selection. (FR-4, FR-5,
  FR-6, E5, E6)
- **AC-4** Lifecycle: the selection survives folder navigation, collapsing a
  node and a search change, with "M not shown" displayed; it is cleared after
  library replacement. (FR-7, FR-10, FR-12, E2, E3, E29)
- **AC-5** Accessibility states: the tree has `aria-multiselectable`, selected
  rows have `aria-selected="true"`, the active document has
  `aria-current="page"`, and an item can be both; checkboxes are named
  "Select ‹title›". (FR-8, FR-9, NFR-6)
- **AC-6** Pure selection model (unit): toggle, range in surface order, range
  with a missing anchor, select all shown, deselect shown only, and pruning of
  items that stop being visible. (FR-3, FR-5, FR-11)

### Bulk move

- **AC-7** Moving three items from two folders into a notebook keeps ids,
  document records, revisions, tags, favourites and version rows, appends them
  in library tree order and leaves the moved containers' children unchanged;
  one Undo returns all three. (FR-20, FR-21, FR-23, FR-45, E12)
- **AC-8** Parent and descendants: with a folder and two of its notes selected,
  only the folder is written and the notes are reported as carried. (FR-20,
  FR-57, E7)
- **AC-9** Invalid and circular moves (unit and browser): the picker never
  offers a selected item, a descendant, a trashed or detached item or an
  incompatible container, and explains incompatible kinds; a destination that
  becomes invalid in stored data before commit (moved inside a selected item,
  trashed, deleted) makes the move write nothing. (FR-18, FR-19, FR-22, E8,
  E10, E11)
- **AC-10** Concurrent cycle (unit with two connections released by one
  barrier; browser with two pages): X into Y and Y into X at the same moment
  leave exactly one move committed and no cycle. (FR-22, FR-55, E9)
- **AC-11** Single-item paths: Move to…, drag and drop and page reordering
  refuse a destination that became invalid in another tab, and still reorder as
  today otherwise. (FR-24, E37)

### Bulk tags and favourites

- **AC-12** Tag summary and changes: the dialog shows tags on all and on some
  items; add to all, remove from all and leave as is produce exactly those
  changes; no duplicates; unchanged items are not written. (FR-26 to FR-29,
  E15)
- **AC-13** Concurrent tag change (unit and two pages): a tag added by page A
  after page B opened its dialog survives B's save. (FR-27, FR-30, FR-39, E14)
- **AC-14** Favourites with mixed state: both choices are offered with "k of
  N"; only items that change are written; the single-item actions (menu and
  right panel) write the value in their label. (FR-31 to FR-33, E16)

### Integrity, failures and other tabs

- **AC-15** Transaction rollback (unit): with a write made to fail partway
  (stubbed table, quota error), move, tags, favourite, Trash and Undo leave
  storage, the in-memory library and the selection unchanged, and report that
  nothing was changed. (FR-38, FR-43, FR-44, E17)
- **AC-16** Vanished items (unit and two pages): items deleted or trashed by
  page A before page B's operation commits are skipped and reported by reason,
  and the rest are written. (FR-40, FR-57, E13)
- **AC-17** Metadata only (unit): bulk operations read and write no
  `documents` or `versions` rows and change no document revision. (FR-21,
  FR-41)
- **AC-18** Remote deletion invalidates the selection (two pages): A deletes or
  trashes items B has selected; B removes them from the selection, announces
  it once and keeps the rest; an open dialog updates or closes. (FR-11, FR-53,
  E26, E39)
- **AC-19** Remote moves and renames keep the selection (two pages). (FR-11,
  E27)
- **AC-20** No messages (two pages, BroadcastChannel removed and `storage`
  events dropped in B): B's stale bulk tag change keeps A's newer tag, and
  B's stale move cannot form a cycle. (FR-39, FR-55, E28)
- **AC-21** Announcements (unit): committed operations announce only the
  written ids, split under 1 KB, with no titles or tags. (FR-52, NFR-9)

### Undo

- **AC-22** Undo after subsequent changes (unit and two pages): for move, tags,
  favourite and Trash, a later change of one item by this tab or another makes
  Undo write nothing at first; "Undo the others" reverts only the unchanged
  items; the changed item keeps its newer value. Includes the favourite
  change-and-change-back case. (FR-46, FR-47, E18, E24, E25)
- **AC-23** Undo of a move with a trashed or now-descendant original parent
  conflicts for that item only. (FR-48, FR-63, E19, E20)
- **AC-24** Undo of Trash restores items in place without the root fallback,
  and reports an item that stays hidden under a trashed ancestor. (FR-49,
  E21, E22)
- **AC-25** Undo once (unit with two concurrent calls on one barrier; browser
  double click): one revert, no second write. (FR-50, E23)

### Existing actions and regressions

- **AC-26** Export and Trash from the tree toolbar and the browser toolbar:
  export file name and content order match today's behaviour for a one-folder
  selection; a cross-folder selection exports each item once in tree order; a
  double click exports once; Trash with hidden items confirms with the count;
  workspace tabs follow FR-36. (FR-14, FR-16, FR-34 to FR-37, E30 to E33)
- **AC-27** Regressions: `library.spec.ts` (including the existing selection,
  export and Trash test), `workspace.spec.ts` and the multi-tab tests that touch
  library items (`--grep "title|deleting|trash"`) pass. (FR-2, FR-24, FR-36)

### Performance and layout

- **AC-28** Large library (mandatory budgets): with 10,000 items and the tree
  expanded, select all, a Shift range and clearing stay within NFR-2; a
  1,000-item tag change, move (into a container and to the root) and Trash stay
  within NFR-3. Measurements are recorded in `docs/verification.md`. A miss
  fails this criterion unless the user explicitly approves the recorded
  deviation. (NFR-2, NFR-3, E34, E35)
- **AC-29** Responsive and visual: at 320 px, 768 px and 1280 px, both toolbars
  fit without overflow, every action is reachable, and showing a toolbar or a
  checkbox shifts no layout; light and dark screenshots show distinct selected
  and active rows. (FR-9, FR-14, NFR-6, NFR-7, NFR-8)
- **AC-30** `npm run check` and `npm run build` pass; the entry chunk grows by at
  most 3 KB gzip. (NFR-5)

### Revision 2 criteria

- **AC-31** Combined Undo hierarchy (unit, two connections): two move entries
  whose reversions are each valid but together form a cycle both conflict and
  nothing is written, in "all" and in "others" mode; after a first attempt
  reports a conflict, a change made by the second connection (released by a
  barrier between the two attempts) that makes a remaining entry unsafe turns
  it into a conflict in "Undo the others"; no stored cycle exists after any
  attempt. (FR-47, FR-48, FR-63, E41, E42)
- **AC-32** Selection filtering in the transaction (unit, two connections; two
  pages): a selected descendant moved out of a selected container before the
  transaction starts (gate before the transaction) is moved or trashed on its
  own; an unselected item moved into a selected container travels with it
  unwritten; the result counts add up to the selection size. (FR-56, FR-57,
  E43, E44)
- **AC-33** Stamps and backups (unit): an item trashed by an operation, deleted
  forever and merged back from a backup has no stamps and makes Undo report a
  conflict for it; rows written by create, duplicate, import, sample seeding,
  recovery's Save as a new note, merge copies and replace restore have no
  stamps; backup files contain none; a backup file carrying stamps is stripped
  when parsed; a merge leaves the stamps of unchanged existing items as they
  were. (FR-42, FR-46, FR-61, FR-62, E45)
- **AC-34** Ordering from stored records (unit, two connections): two moves to
  the root and two moves to the same container released by one barrier end
  with distinct orders after the existing children, in a deterministic order;
  a spy shows that no order is read from the in-memory library; a drag-and-drop
  insertion sibling moved or deleted before commit places the item at the end
  and reports it. (FR-23, FR-59, FR-60, E46, E55)
- **AC-35** Stored ancestors (unit): tags, favourites, move and Trash skip items
  under a container trashed after planning; a stored cycle makes its items
  detached, skipped and never destinations, and the operation finishes; an
  item with a missing parent is treated as visible at the root; only item
  records are read. (FR-40, FR-58, E47, E48, E49)
- **AC-36** Library update queue (unit, controlled promises): a remote reload
  that reads newer data and completes between a commit and the local refresh
  leaves the newer state shown; an in-flight optimistic patch survives a
  reload; a failure injected after commit reports the operation as done with
  Undo, queues a full reload and never says "nothing was changed". (FR-43,
  FR-65, FR-66, NFR-12, NFR-13, E50, E51)
- **AC-37** One operation state (unit with two composable instances; browser):
  Trash started from both toolbars in one `Promise.all`, and from a toolbar and
  the Delete key, runs once; an Undo started from one toast blocks other
  operations until it ends; both toolbars show the same busy state and the same
  Undo registry. (FR-16, FR-64, E31, E52)
- **AC-38** Tag choices and duplicates (unit and two pages): choices made in
  page B's dialog survive a tag change in page A that refreshes the summary,
  and saving applies them to the current stored tags; items holding duplicate
  tags end with one copy of each when written, and removing a tag removes every
  spelling. (FR-28, FR-67, E53, E54)
- **AC-39** Fractional positions (unit, two connections; browser with 10,010
  items): a drop between consecutive positions writes only the moved item;
  repeated drops at one spot, equal positions and unusable stored positions
  all end in the requested order, with few neighbours moved over; drops into
  one gap from two connections get distinct positions; Undo restores every
  position that nobody changed since; older backups restore in the same
  order. Single-item moves and reorders commit within 100 ms. The user
  approved two exceptions, which do not change the target: the index repair
  after a schema v3 build wrote, and a drop that has to rebalance about 10,000
  items with identical positions. (FR-68, NFR-3, E56, E57, E58)

## 10. Dependencies and module boundaries

- No backlog feature is required first, and F002 adds no backlog dependency.
  It builds on F001 code that is already in this branch's history (commit
  `b2d9bc7`): `guardedWrite`, `announce`, the coordinator's `reloadItems`, and
  the document store's busy, unsaved and conflict state. Because the branch
  contains F001's commits, F002 can reach `main` only after F001 has been
  approved for `main` (implementation plan §1).
- F015 repeats its screen-reader walkthroughs for the interface added here.
- New code stays in `src/features/library/` (selection model and store, bulk
  planning and stored hierarchy checks, bulk transactions, the tab-wide
  operation store and its composable, selection toolbar) plus the library
  update queue in `libraryStore.ts`. `MoveDialog.vue` and `TagsDialog.vue`
  take a list of item ids. Item writers in `libraryRepository.ts`,
  `exportService.ts`, `mergeBackup.ts` and `operations.ts` follow the stamp
  rules. See [design.md §3](design.md#3-architecture).
- `src/storage/db.ts` gains schema version 5 and `src/storage/rootOrder.ts`
  maintains and repairs the `rootOrder` index.

## 11. Decisions

The open questions of revision 2 were decided before implementation:

- **Q1** Space in the tree toggles the focused row (ARIA multi-select
  pattern); Enter opens it.
- **Q2** The selection survives browser folder navigation. Both toolbars show
  the selected count and how many selected items the surface does not show
  ("5 items selected · 3 not shown").
- **Q3** Undo stays available for at least 10 seconds. The countdown pauses
  while the notification is hovered or has keyboard focus. A conflict
  confirmation after a partial Undo stays until it is answered or dismissed.
- **Q4** Drag and drop stays single-item in F002.
- **Q5** The Trash confirmation is a shadcn-vue `AlertDialog` (not
  `window.confirm`), shared by single-item and bulk Trash.
- **Q6** The final Archify diagrams are generated with the documentation task
  (T16), once the feature is built.
- **Q7** When a drag-and-drop insertion target has moved away before commit
  and the destination is still valid, the item is placed at the end of the
  destination and the result message says so.

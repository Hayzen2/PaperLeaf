# Paperleaf: Feature Implementation Backlog

**Development approach:** vertical-slice feature implementation.

Each feature is delivered end to end in one piece of work: pure logic, the
Pinia store or repository, any IndexedDB schema change, and the existing Vue
interface, verified together. Do not split a feature into separate "logic"
and "interface" phases.

Paperleaf is local-first. There is no backend, account, cloud AI, LLM, Rust
or database server. Heavy processing (spelling, recognition, future search
and export work) runs in Web Workers and loads on demand. Document contents,
pen strokes and images never leave the device.

This document has two parts:

- **Completed features** (C001 to C011): built and verified. Their former
  backlog IDs are kept for traceability.
- **Feature backlog** (F001 to F021): features tracked in
  dependency-aware implementation order. Dependencies or performance
  findings may justify moving a feature earlier.

No deadlines or time estimates are included.

## Status rules

- `[x]` means the feature is built **and** its behaviour is covered by the
  automated checks recorded in [verification.md](verification.md).
- `[ ]` means planned, partly built, or built but not yet verified. The
  scope lines say which parts are built and which are planned. A partly
  built feature stays unchecked until all of its scope is done.
- Simulated pointer events do not prove mouse, pen tablet or touch hardware
  compatibility. A feature that depends on real hardware stays unchecked
  until it has been tried on a supported device, or until the project owner
  accepts it without that. Its entry then says so and lists what was not tested.

## Completed features

How these work is described in [architecture.md](architecture.md); their
test coverage is in [verification.md](verification.md).

- [x] **C001: App shell and local storage** (formerly F001)
  - Workspace shell: Vue 3, Vite, strict TypeScript, Pinia, Tailwind and
    shadcn-vue; tabs, panels and layout persisted and restored before first
    paint.
  - Local database: Dexie/IndexedDB with append-only, transactional schema
    migrations (v1 to v3), quota handling and a localStorage recovery
    journal.
  - Storage safety: a storage error screen when IndexedDB cannot open, and
    a reload banner when another tab upgrades, blocks or deletes the
    database.

- [x] **C002: Library tree and management** (formerly F002)
  - One `LibraryItem` tree for notes, notebooks, folders, chapters,
    sections and pages, with containment rules.
  - Rename, duplicate, move, drag and drop (tree), tags, favourites,
    recent, Trash and restore.
  - List and grid browser, context menus, breadcrumbs, empty states and
    labelled first-run sample content.

- [x] **C003: Unified notebooks and manuscripts** (formerly F003)
  - New Note dialog (typed, handwritten, mixed) and New Notebook templates
    (Standard, Handwritten, Manuscript, Mixed), editable later in Notebook
    settings.
  - Manuscripts: ordered chapters, contents panel, combined word count,
    cover, contents and page numbers in export.
  - Migration: books become manuscript notebooks (schema v3), older backups
    upgrade on restore, and legacy items are normalized on every load.

- [x] **C004: Rich text editor** (formerly F005)
  - Tiptap editor: fonts, sizes, colours, headings, alignment, lists,
    checklists, tables, images, links, quotes, find and replace, word
    counts, zoom.

- [x] **C005: Paper and page setup** (formerly F006)
  - Paper sizes, orientation, margins, colours and templates (blank, ruled,
    narrow, wide, dotted, grid; no Cornell).
  - Inheritance from app to notebook to note or chapter to page, with a
    reset at each level.

- [x] **C006: Code blocks** (formerly F007)
  - Lazily loaded highlight.js languages, line numbers, copy, Tab
    indentation, wrap and collapse; spelling off in code.

- [x] **C007: Autosave, version history and recovery** (formerly F008)
  - Debounced autosave with status, unsaved-edit journal and recovery
    banner.
  - Versions per document (at most 50), including each handwritten page,
    with restore.

- [x] **C008: Handwritten page stacks** (formerly F012)
  - Full-page handwriting for notes and chapters, standalone or in a
    notebook; add, duplicate, reorder and delete pages.
  - Virtualization: canvases only near the viewport, capped backing stores,
    bounded per-view undo and redo.

- [x] **C009: Spelling and completion** (formerly F017)
  - Local Hunspell dictionary (SCOWL) in a Web Worker: underlines,
    suggestions, completion, optional autocorrect, custom dictionary.

- [x] **C010: Export** (formerly F019)
  - Scopes: note, chapter, folder, whole notebook or manuscript, the open
    document, and a selection of library items.
  - Formats: PDF (browser print), EPUB and Markdown (handwriting as SVG
    images in a .zip), with format limitations stated to the user.

- [x] **C011: Backup, restore and import** (formerly F020)
  - JSON backup and restore (merge or replace), with older backups
    upgraded on restore.
  - Markdown, text and HTML import.

## Feature backlog

Each top-level checkbox is one specification. The nested lines are its
scope, not separate specifications. "Depends on" lists features that must
be finished first; completed features (C-numbers) are already in place.

### Data integrity and library

- [x] **F001: Multi-tab Editing** (formerly F024)
  - Schema v4 adds revision checks, conflict history, owner-aware journal
    recovery for bodies and titles, collision-safe merge and generation checks.
    See [verification](verification.md) for browser coverage and timing limits.
  - Depends on: none. Comes first because F009 and F010 rewrite stored
    documents and need safe writes across tabs.
  - Specification (revision 3):
    [spec](../specs/001-multi-tab-editing/spec.md),
    [design](../specs/001-multi-tab-editing/design.md) and
    [implementation plan](../specs/001-multi-tab-editing/implementation-plan.md).
    Merged into `main` with pull request
    [#1](https://github.com/Hayzen2/PaperLeaf/pull/1), merge commit `53944c6`.
    The save latency follow-up (after F010) is recorded under D13.

- [x] **F002: Library Bulk Actions** (formerly F004)
  - Built: one selection shared by the
    library browser and tree, kept across folder navigation with "not shown"
    counts; Space toggles and Enter opens in the tree; selection toolbars in
    the browser (bottom bar) and sidebar footer.
  - Built: move, tag, favourite, export and Trash several items at once.
    Each change is one checked transaction that re-reads stored items and
    their ancestors, so no stale value or cycle is written. Undo stays for at
    least 10 seconds, pauses on hover and focus, never overwrites a later
    change and checks the combined hierarchy. Schema v5 adds indexes on
    root order and on parent and order, so finding a position does not
    depend on library size.
  - Built: single-item move, drag and drop, page reordering, tags,
    favourite and Trash use the same checked operations; Trash confirmation
    is a dialog; library reloads go through one update queue.
  - Performance results approved: selection stays within 50 ms with 10,010
    items under the tested conditions. This is not independently verified
    under heavy load. See [verification](verification.md).
  - Built: positions may be fractions, so a reorder writes only the moved
    item. Single-item moves and reorders commit within 100 ms with 10,010
    items, at the root and in one folder. The user approved two
    exceptions: rebalancing about 10,000 identical positions (about 0.8 s),
    and the index repair after a schema v3 build wrote (210–632 ms).
  - Depends on: none. It reuses the guarded writes of F001, which was
    merged first.
  - Specification (revision 3):
    [spec](../specs/002-library-bulk-actions/spec.md),
    [design](../specs/002-library-bulk-actions/design.md) and
    [implementation plan](../specs/002-library-bulk-actions/implementation-plan.md).
    Merged into `main` with pull request
    [#2](https://github.com/Hayzen2/PaperLeaf/pull/2), merge commit `3bf915f`.

### Handwriting and recognition

- [x] **F003: Ink Input and Hardware Verification** (formerly F011)
  - Built: pen, pencil, highlighter, eraser, lasso, shapes, pressure,
    stylus-only mode, pan and zoom, dockable toolbar, notebook paper layer.
  - Complete since 2026-12-29, based on automated checks and acceptance by the
    project owner: one gesture per window with palm
    rejection, two-finger pan and pinch, exact position at every zoom,
    pressure rules, shared Undo data and drawing only what changed. Checked
    with simulated input; see [verification.md](verification.md).
  - Not tested: every physical device. The owner accepted the feature without
    a check by hand of a mouse, a touchscreen or a pen tablet, so no device may
    be called tested or supported. Also not tested: Wacom, a stylus on a
    touchscreen, Safari, other graphics cards and the delay from pen to screen.
    The [assisted check](hardware-check.md) stays available and is optional.
  - Specification (revision 8):
    [spec](../specs/003-ink-input-hardware-verification/spec.md),
    [design](../specs/003-ink-input-hardware-verification/design.md) and
    [implementation plan](../specs/003-ink-input-hardware-verification/implementation-plan.md).
  - Depends on: none.

- [ ] **F004: Model Management and Integrity** (formerly F015)
  - Built: model catalog with size, reported CER, compatibility, licence
    and state; downloads refused until a model is approved.
  - Planned: model binaries in the Cache API or OPFS keyed by SHA-256, with
    only metadata in the `models` store.
  - Depends on: none.

- [ ] **F005: On-device Recognition Engine** (formerly F016)
  - Planned: recognition adapter and worker inference that rasterizes
    completed lines from vector ink.
  - Blocked until the adapter, licensing, performance budget and model
    integrity controls are ready. Never distribute research-only weights.
  - Depends on: F004.

- [ ] **F006: Smart Pen** (formerly F014)
  - Built: native OS handwriting input path and a clearly labelled preview
    mode.
  - Planned: conversion through an approved on-device model (F005).
  - Depends on: F005; the software part of F003. Its claims are limited to
    devices tested in F003.

### Offline

- [ ] **F007: Offline Dictionary** (formerly F018)
  - Planned: precache the dictionary files so spelling works offline.
  - Depends on: none.

- [ ] **F008: Offline and PWA** (formerly F023)
  - Built: Workbox precache of the app shell and fonts.
  - Planned: update prompt when a new version is waiting.
  - Depends on: F007 (the dictionary joins the precache). Model files from
    F004 must stay out of the precache.

### Storage format

- [ ] **F009: Binary Stroke Encoding** (formerly F013)
  - Planned: compact binary encoding for strokes instead of number arrays,
    with a migration that keeps existing strokes.
  - Depends on: F001.

- [ ] **F010: Attachments Store** (formerly F022)
  - Planned: `attachments` store for image Blobs indexed by `documentId`
    and `sha256`, replacing data URLs inside documents, with a migration
    (schema v6 or later; v5 is taken by F002).
  - Depends on: F001.

### Search and background work

- [ ] **F011: Full-text Search** (formerly F009)
  - Built: in-memory filter over title, tags (`#tag`) and excerpt.
  - Planned: full-text index built in a Web Worker.
  - Planned: multi-entry `*tags` index on `items`, shipped in schema v6
    with F010 or in a later version.
  - Depends on: F010 (schema version order).

- [ ] **F012: Export and Search Workers** (formerly F021)
  - Planned: move export and indexing work off the main thread.
  - Depends on: F010 (export reads image Blobs) and F011 (the indexing
    work to move).

### Performance and quality

- [ ] **F013: Long Manuscript Performance** (formerly F010)
  - Planned: virtualize typed chapters in very long manuscripts.
  - Planned: memory measurements with large manuscripts.
  - Depends on: none.

- [ ] **F014: Settings and Workspace Preferences** (formerly F025)
  - Built: appearance, editor defaults, autosave and version intervals,
    keyboard shortcut reference, storage usage, persistent storage request.
  - Pending: dedicated automated tests for each settings section.
  - Depends on: none.

- [ ] **F015: Accessibility and Responsive Layouts** (formerly F026)
  - Built: keyboard access, labelled controls, light and dark appearance,
    layouts from 320 px to 1920 px (responsive specs pass).
  - Pending: screen-reader walkthroughs beyond role and name assertions.
  - Depends on: none. Repeat the walkthroughs for interface added by F002
    and F006.

- [ ] **F016: Performance Budgets** (formerly F027)
  - Planned: measure against the targets in
    [requirements.md](requirements.md) (initial compressed transfer under
    800 KB, startup, typing latency, memory).
  - Planned: fail the build when a budget is exceeded.
  - Depends on: F012 and F013, so budgets reflect the finished main-thread
    and memory work.

- [ ] **F017: Library Tree in Tall Windows**
  - Problem: with more than 150 rows, the tree assumes a 600 px viewport
    until it is first scrolled, so a very tall window shows blank space at
    the bottom. The fault is older than F002 and also on `main`.
  - Planned: measure the viewport when the tree appears and when its size
    changes, with a browser test in a tall window.
  - Depends on: none.

- [ ] **F018: Rename During Library Updates**
  - Built: a rename in the library tree stays open, with the typed name and
    caret, when its item is moved or changed in this or another tab. See
    [verification](verification.md#rename-interrupted-by-a-move).
  - Built: Rename from a menu puts the focus in the name field, so typing and
    Delete change the name and not the item.
  - Problem: when another tab trashes the item, the rename ends and the typed
    name is dropped without a message.
  - Not verified: text being composed with an input method (IME), for example
    Vietnamese or Japanese, may be cut short when the row moves.
  - Not verified: permanent deletion during a rename. It uses the same code as
    trashing, which has browser tests.
  - Planned: tell the user when a rename is cancelled, test composition while
    a row moves and fix it if text is lost, and test permanent deletion.
  - Depends on: none.

- [ ] **F019: Restored Tabs Open Their Documents**
  - Problem: after a reload, only the active tab loads its document. Choosing
    another restored tab, by click, keyboard or closing the active one, shows
    a loading placeholder that never ends. Opening the same note from the
    library works. The fault is older than F003 and also on `main`.
  - Planned: load a document when its tab becomes active, without loading
    all tabs at startup, with browser tests for each way to change tabs.
  - Depends on: none.

- [ ] **F020: Faster Redraw of Full Pages**
  - Built: erasing, moving, Undo, Redo and changes from another tab redraw only
    the changed areas, with the same pixels as a complete redraw. A moved
    selection follows the pointer as one picture. Zooming with keys or the
    wheel stretches the picture and draws it once after a pause.
  - Built: Undo and Redo copy stored pictures of the ink, at most 8 MB per
    window. Every edit, also the end of a move, is exact in its first frame.
  - Verified with 500 strokes in three runs: erasing with its Undo and Redo takes
    at most 24 ms (p95, limit 50). Undo and Redo of moving about 50 strokes take
    at most 42 ms (p95, limit 75). See
    [verification](verification.md#exact-ink-after-every-edit).
  - Problem: the exact end of a move of about 50 strokes misses its limit of
    75 ms in some runs, with up to 117 ms (p95). The performance test then fails,
    and it stays that way.
  - Built as an experiment: a WebGL renderer, off by default and not in normal
    builds. In three runs every limit was met, with at most 54 ms (p95) for the end
    of a move. Its ink edges look slightly different. See
    [verification](verification.md#webgl-as-an-experiment).
  - Accepted on condition: its look and about 9.5 MB of memory, if handwriting stays
    consistent and the memory stays limited.
  - Verified with both renderers: steady ink in every frame, lost graphics contexts,
    and the complete test suites. The slowest actions were traced to Windows, the
    graphics driver and the browser. On a busy computer single moves and their Undo
    or Redo later took up to 504 ms. Those were not traced. On a quiet one all limits are met.
  - Pending before it can be the default: Safari, other graphics cards and a real
    pen. None is available for automated tests. See the
    [checks that could not be done](verification.md#webgl-as-an-experiment).
  - Still drawn completely: zoom, size, theme and pixel ratio changes.
  - Built and merged with F003. Checked with simulated input.
  - Depends on: none. The targets for handwriting in F003 stay as they are.

- [x] **F021: Space Scrolls While Panning**
  - Built: Space pans a handwriting area without scrolling the page or pressing
    a focused button, and ends when it is released or the window loses focus. It
    works as usual in text, dialogs and on buttons, and away from the area. See
    [verification](verification.md#faster-ink-edits-space-and-rename).
  - Built and merged with F003.
  - Depends on: none.

**Total: 21 backlog features, 4 of them done (F001, F002, F003, F021); 11 completed features.**

Schema changes (F001, F002, F009, F010, F011) must ship with a versioned, transactional,
idempotent migration and a matching backup upgrade. Storage errors, privacy
and resource limits are handled with each feature, not deferred to a later
hardening pass.

## Feature implementation workflow

```mermaid
flowchart TD
    A["Feature specification"] --> B{"Changes stored data?"}
    B -->|"Yes"| C["Dexie schema version and migration"]
    B -->|"No"| D["Pure logic module"]
    C --> D
    D --> E{"Heavy processing?"}
    E -->|"Yes"| F["Web Worker, loaded on demand"]
    E -->|"No"| G["Pinia store or repository"]
    F --> G
    G --> H["Connect the existing interface"]
    H --> I["Unit tests (Vitest)"]
    I --> J["Relevant Playwright specs, 2 workers"]
    J --> K["Docs and diagrams updated"]
    K --> L["Feature complete"]
```

## Specification structure

Use one directory per backlog feature. Completed features are documented in
[architecture.md](architecture.md) and need no new specification.

```text
specs/
├── 001-multi-tab-editing/
│   ├── spec.md
│   ├── design.md
│   └── implementation-plan.md
├── 002-library-bulk-actions/
│   ├── spec.md
│   ├── design.md
│   └── implementation-plan.md
├── 003-ink-input-and-hardware-verification/
├── 004-model-management-and-integrity/
├── 005-on-device-recognition-engine/
├── 006-smart-pen/
├── ...
└── 016-performance-budgets/
```

Each feature specification should define:

- Feature overview and scope.
- User stories.
- Functional and non-functional requirements (memory, startup, latency).
- Dependencies and module boundaries.
- IndexedDB schema and migration changes, if any.
- Existing interface integration points.
- Edge cases, storage failures and recovery behaviour.
- Testable acceptance criteria.
- Out-of-scope functionality.

Each directory holds `spec.md` (what and why: requirements, edge cases,
acceptance criteria), `design.md` (how: mechanisms, data model, module
boundaries, diagrams) and `implementation-plan.md` (small, independently
verifiable tasks, testing strategy and targeted Playwright specs).

### Example: F001, Multi-tab Editing

F001 is the first feature specified this way:

- [spec.md](../specs/001-multi-tab-editing/spec.md): user stories,
  functional and non-functional requirements, failure scenarios and
  acceptance criteria.
- [design.md](../specs/001-multi-tab-editing/design.md): evaluation of Web
  Locks, BroadcastChannel and transactional revision checks in IndexedDB;
  the chosen three-layer design and its diagrams.
- [implementation-plan.md](../specs/001-multi-tab-editing/implementation-plan.md):
  tasks T1 to T17, traceability to the requirements, and the two-page
  `tests/e2e/workspace/multi-tab.spec.ts` plan (at most 2 workers).

## Shared definition of done

Apply these checks to every feature, not only at release:

- [ ] The feature works end to end in the existing interface; unsupported
      parts are clearly labelled.
- [ ] User data is preserved: schema changes have a tested migration and
      backups from earlier versions still restore.
- [ ] Storage errors are handled and unsaved edits are never silently lost.
- [ ] Nothing is sent to external services; no new mandatory server,
      account or cloud dependency.
- [ ] Licences, model file hashes and compatibility are verified before any
      download is offered.
- [ ] Light and dark appearance, the Aubergine & Rosewood styling,
      responsive layouts, keyboard access and accessible labels are kept.
- [ ] No unexpected layout shifts, flicker or expensive re-renders; optional
      features load on demand.
- [ ] ESLint, Prettier, strict TypeScript and Vitest pass, and the build
      succeeds.
- [ ] Only the relevant Playwright specs run, with at most 2 workers. The
      full suite runs only when explicitly requested.
- [ ] README, architecture, requirements, verification and the Archify
      diagrams are updated when affected, separating built from planned.

Stylus, Wacom and touch compatibility must be checked on real devices where
available. Offline relaunch requires a cached application shell.

**Out of scope:** accounts, cloud sync and storage, cloud AI or LLM
features, real-time collaboration, a server database and Rust. Recognition
engines stay out until the adapter, licensing, performance budget and model
integrity controls are ready.

Starter implementations are not automatically complete. A feature is
checked only after its actual behaviour has been verified.

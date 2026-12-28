# Architecture

Paperleaf is a local-first Vue 3 + Vite single-page application. Everything,
documents, ink, spelling and recognition included, runs in the user's browser. A static
host only serves the built app and its dictionary files. There is no backend,
account, cloud AI, LLM or database server.

Each diagram below separates what is **built** from what is **planned**. Planned
parts carry a "planned" label, a dashed connector and the warm-beige
"Planned, not built" colour. The interactive `.html` viewers add explanations
and notes on each node; the `.svg` files are static exports in the
Aubergine & Rosewood palette. Sources and regeneration steps are in
[docs/diagrams](diagrams/README.md).

For directories, where to find things and where to add new files, see the
[codebase guide](codebase-guide.md).

## System

![System architecture](diagrams/system-architecture.svg)

[Interactive view](diagrams/system-architecture.html)

| Layer        | Built                                                                                                                       | Planned                                                 |
| ------------ | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Presentation | Vue workspace, library, editor, code blocks, ink, Smart Pen panel, settings, model manager                                  | None                                                    |
| Application  | Pinia stores (documents, library, workspace, settings, ink, models), writing assistance, recognition service, export/backup | None                                                    |
| Processing   | Spelling worker (nspell), recognition worker (line preprocessing, labelled preview)                                         | Model inference, search-index and export workers        |
| Persistence  | IndexedDB via Dexie (schema v5), localStorage for preferences and the recovery journal                                      | Model file cache (Cache API or OPFS), attachments store |
| Offline      | Workbox precache of the app shell and fonts (production builds)                                                             | Update prompt; offline dictionary                       |

## Components and threads

![Component architecture](diagrams/component-architecture.svg)

[Interactive view](diagrams/component-architecture.html)

- The library is one `LibraryItem` tree (`src/features/library`). Notes,
  notebooks, folders, chapters, sections and pages are item kinds linked by
  `parentId`. There is no separate book entity: a manuscript is a notebook
  with `structure: 'manuscript'`.
- One text editor (`DocumentEditor.vue`) and one drawing engine
  (`InkSurface.vue`) serve standalone notes, notebooks and manuscripts alike.
  Handwritten notes and chapters open in the page stack
  (`src/features/notebooks/components/InkPageStack.vue`), which reuses `InkSurface`.
- Export and backup live in `src/features/export`: `exportService.ts` writes
  Markdown, EPUB and PDF, and `backup/` writes, restores and merges backups.
  They run on the main thread, yielding between documents.
- Search is an in-memory filter over item title, tags and excerpt. There is no
  full-text index yet.
- Only spelling (`src/workers/spell.worker.ts`) and recognition
  (`src/workers/recognition.worker.ts`) run in Web Workers, and both start on
  first use.

## Data model

![Library entity hierarchy](diagrams/entity-hierarchy.svg)

[Interactive view](diagrams/entity-hierarchy.html)

| Entity   | Is                                                   | Holds                                        |
| -------- | ---------------------------------------------------- | -------------------------------------------- |
| Note     | A document: typed, handwritten, mixed                | Its own text, plus handwritten pages         |
| Notebook | A collection, loose or a manuscript                  | Notes, chapters, pages and folders, in order |
| Folder   | A container with no writing                          | Folders, notes, pages and chapters           |
| Chapter  | A document inside a notebook                         | Its text, sections and pages                 |
| Page     | A document; `surface: 'ink'` = full handwritten page | Text or one ink node                         |

- **Writing mode belongs to the document.** `writing` on a note or chapter
  (`typed`, `handwritten` or `mixed`) decides whether it opens in the text
  editor or the page stack. On a notebook it is only the default for new
  documents. The container never decides which tools appear.
- **Notebook templates.** Standard, Handwritten, Manuscript and Mixed only set
  a notebook's `structure`, default `writing`, `pageDefaults` and (for
  manuscripts) `manuscript` options: author, subtitle, cover, contents and
  page numbers. Notebook settings change them later
  (`src/features/notebooks/components/CreateDialog.vue`).

![IndexedDB schema](diagrams/database-relationships.svg)

[Interactive view](diagrams/database-relationships.html)

The database is `paperleaf`, defined in `src/storage/db.ts`.

| Store        | Key           | Indexes                                              | Holds                                        |
| ------------ | ------------- | ---------------------------------------------------- | -------------------------------------------- |
| `items`      | `id`          | `parentId, kind, updatedAt, lastOpenedAt, trashedAt` | Library tree metadata, tags, excerpt, words  |
| `documents`  | `id` (= item) | `updatedAt`                                          | Tiptap JSON, page setup; ink packed in nodes |
| `versions`   | `++id`        | `documentId, createdAt`                              | Snapshots, max 50 per document               |
| `models`     | `id`          | None                                                 | Installed-model metadata only                |
| `meta`       | `key`         | None                                                 | Database generation and coordination version |
| `operations` | `id`          | None                                                 | Completed recovery and resolution snapshots  |

- **Relationships.** IndexedDB does not enforce foreign keys. `parentId` and
  `documentId` are plain indexed fields, and the repositories keep them
  consistent: items and their documents are written in one `rw` transaction,
  and deleting forever removes the subtree's items, documents and versions
  together.
- **Migrations.** Schema versions are append-only. Version 2 added `items`,
  `versions` and `models`, and its upgrade callback turned each existing
  document into a root-level note so no text was lost. Version 3 unified
  books and notebooks (Flow J below): every `book` item becomes a notebook
  with `structure: 'manuscript'` and its `bookMode` as the default `writing`
  mode, keeping its id, children, order, timestamps, tags, favourite, Trash
  state and paper; chapters of handwritten books become handwritten
  chapters. Stores and indexes are unchanged and only changed rows are
  written. The upgrade runs in Dexie's version-change transaction, so a
  failure rolls it back and leaves version 2 to retry. The same pure,
  idempotent function (`src/features/library/persistence/legacyItems.ts`) upgrades older
  backups when they are restored. Version 4 added the
  coordination stores and version 5 the position indexes; both leave user data
  as it was. Never edit a released `db.version(n)`.
- **Trash.** Moving an item to Trash sets `trashedAt`, and its descendants are
  hidden with it. Restoring falls back to the library root when the parent is
  gone. Empty Trash deletes permanently.
- **Content format.** Rich text is stored as Tiptap/ProseMirror JSON. Ink
  strokes are packed `[x, y, pressure, dt]` number arrays inside `inkBlock`
  node attributes, so undo/redo covers ink. Images are downscaled data URLs
  inside the document.
- **Notebook paper.** Each `inkBlock` has a `paper` attribute (template,
  spacing, thickness, colour, opacity, margin rule). New areas start ruled;
  areas saved without the attribute stay blank. Guidelines are an SVG pattern
  layer under the ink canvases (`InkPaperLayer.vue`, geometry in
  `src/features/paper/guidelines.ts`), so erasing never touches them and
  strokes never redraw them. Page templates are CSS backgrounds; stored
  `lined` and `cornell` values read as `ruled`, leaving content unchanged.
  PDF and EPUB export draw ink as SVG, with guidelines optional.
- **Handwritten pages.** A handwritten page is a `page` item with
  `surface: 'ink'`, the child of a note or chapter (or loose in a notebook).
  Its strokes live in the page document as a single `inkBlock` node, so
  autosave, versions, backup, recovery and export treat it like any document.
  Adding one to a typed note or chapter makes it mixed.
- **Page settings inheritance.** Paper resolves from the app defaults, then
  the notebook's `pageDefaults`, then the note's or chapter's `pageDefaults`,
  then the page's own `page` overrides (`resolvePageSettings` in
  `src/features/notebooks/pageSettings.ts`). Each level can be reset so it
  inherits again. Settings sit on library items rather than in documents, so
  every page size is known before any page loads. A new page copies the
  overrides of the page it follows.
- **Page stack.** A handwritten note or chapter, or a single handwritten
  page, opens in `InkPageStack.vue`. Page positions come from settings alone
  (`layoutPages`). Canvases mount only for pages within one screen of the
  viewport, records load within two screens and are released beyond five
  (never while a save is pending), and only the active page allocates a live
  canvas. Canvas backing stores are capped at 8 million pixels.
- **Handwriting input.** One gesture runs per window (`src/features/ink/gestures.ts`). A pen or mouse
  replaces a finger, and touches during a pen stroke are ignored, also on other pages. Two fingers pan
  and zoom around the point between them. An action that is interrupted ends in one place: writing is
  kept, and erasing, moving or a shape is taken back. It ends before its page, editor or tab is
  released, and before the document accepts a change from another tab.
- **Drawing.** Finished strokes and the stroke in progress have separate canvases. A new stroke is drawn
  over the finished ones (`drawing/basePainter.ts`). Erasing, moving, Undo, Redo and remote changes
  clear and redraw only the changed areas, with every stroke that touches them (`drawing/changedAreas.ts`).
  The page is drawn completely only after a change of size, zoom, theme or pixel ratio, or when existing
  strokes change their order. While zooming, the existing picture is stretched and drawn sharply at the
  end. A moved selection is one picture that follows the pointer.
  Undo and Redo copy stored pictures of the changed parts (`drawing/regionStore.ts`, at most 8 MB).
  Everything else, also the end of a move, is drawn exactly in the first frame.
  How a stroke looks is decided only in `drawing/strokeShape.ts`, for the canvas and the SVG export.
  An experimental WebGL renderer (`drawing/webgl/`) can replace Canvas 2D for ink. It is off by default,
  not part of normal builds, and Canvas 2D takes over whenever it fails (`drawing/inkRenderer.ts`).
- **Undo and redo.** Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z go through the editor
  history. When focus is on a canvas or the page instead of the text, the
  workspace forwards them to the active editor. Handwritten pages have no
  editor; their view keeps a bounded per-view history (`inkHistory.ts`) that
  the workspace reaches through the editor bridge.
- **Export.** Any note, chapter, folder or whole notebook exports from its
  library menu, several selected items export together from the library
  browser, and Settings › Data offers the open document, its chapter and
  its notebook. `src/features/export/formats/print.ts` prints typed documents with
  the typed page setup and each handwritten page edge to edge on its own
  paper size through named CSS pages. A whole manuscript adds a cover,
  contents page and page numbers (PDF) or a cover and contents in the
  reading order (EPUB). Markdown cannot hold handwriting, so pages and areas
  become SVG images in a `.zip` beside the `.md` file and the success message
  says so; guidelines are optional in every format.
- **Pagination.** Typed page boundaries are calculated at render time and
  never stored. Handwritten pages are explicit `page` items.
- **Tabs and versions.** A tab whose database another tab upgrades or
  deletes shows a banner asking it to reload, after journaling unsaved
  edits for recovery (`StorageNotice.vue`). A blocked upgrade asks the user
  to close other tabs, and a database written by a newer build is opened
  with a notice. Library items are normalized on every load, so a legacy
  `book` written by an older tab after the upgrade still becomes a
  manuscript. If IndexedDB cannot open at all, `StorageError.vue` explains
  why and offers Reload and Try again; nothing is deleted.
- **Version history.** Versions are kept per document, and handwritten
  pages are documents. For a note or chapter with handwritten pages the
  History panel offers the document and each page ("Versions of"), starting
  with the page in view; page versions show stroke counts. Restoring a page
  updates the open page stack and drops its stale undo steps.
- **Multi-select.** The library browser and tree share one selection per
  tab (`selectionStore.ts`, ids only, never stored). Checkboxes, Ctrl or
  Cmd+click, Shift+click, Space, Shift+Space, Shift+Arrow and Ctrl or Cmd+A
  select; Enter opens. The selection survives folder navigation, collapse and
  search, and both toolbars say how many selected items they do not show.
  Items leave it when they stop existing or move to Trash. The browser shows
  its toolbar as a bottom bar and the tree in the sidebar footer.
- **Bulk actions.** Move, tags, favourites, export and Trash act on the
  selection; single-item actions, drag and drop and page reordering use the
  same path. `bulkStore.ts` runs one operation per tab and keeps the last 10
  Undo records. `bulkRepository.ts` (loaded on first use) does each change in
  one `guardedWrite` transaction: it re-reads the selected items and their
  ancestors level by level, recomputes which items are top-level and visible,
  validates the hierarchy, and orders siblings from stored rows only. Every
  changed field gets a stamp (`items.stamps`), so Undo restores a field only
  if nothing changed it since; a conflict offers "Undo the others". Move
  Undo also checks that the restored positions together form no cycle.
  After commit, memory is refreshed from IndexedDB through one serialized
  library update queue that also handles reloads from other tabs, and
  pending optimistic patches are re-applied so they are not lost.

- **Quota.** A `QuotaExceededError` keeps the edit pending, journals it to
  localStorage and shows "Browser storage is full". Settings › Storage shows
  usage and can request persistent storage.
- **Concurrent writes.** The additive v4 upgrade leaves all existing records intact.
  Creation and upgrade both initialize the generation. Every writer checks it and the
  coordination version inside a read/write transaction. Body saves also compare the
  stored revision token, or a fingerprint of content and page settings for legacy
  data. A title change compares the original item title and updates its document
  mirror in the same transaction. It leaves the body revision alone.
- **Other tabs.** After the library loads, the coordinator listens for small,
  content-free notifications via BroadcastChannel or storage events. On a gap,
  focus, visibility or page restoration it checks loaded documents. A clean refresh
  resets undo in the existing editor or page. A composition, stroke or lasso defers
  updates. A dirty page remains editable during a conflict. Resolving a conflict
  archives the losing body and records the decision in one transaction.
- **Recovery.** Each tab journals unsaved bodies and title drafts separately under
  `paperleaf.journal.v2.<tab>.<document>`. A snapshot ID names one part with
  its exact content and base. The `operations` store prevents repeated effects
  after a crash. Cleanup checks snapshot identity. Web Locks distinguish live
  owners from closed tabs and protect cleanup. Without them, other owners are
  uncertain and their keys are retained. The legacy shared journal is read only.
- **Restore.** Merge keeps both differing bodies by default, remembers copies by
  source ID and fingerprint and deduplicates versions. Explicit replacement of a
  collision archives the previous body. Replacing the entire library clears
  recovery operations and rotates the generation atomically. All tabs reload
  before further writes. Backups omit both coordination stores.
- **Positions and their indexes (schema v5).** `items.order` is a number that
  may be a fraction. Placing an item between two others writes only that item;
  when no number is left between them, a few neighbours are spread out again
  (`positions.ts` and `placement.ts` in `src/features/library/ordering`). Two indexes
  find a position without reading the whole list: `[parentId+order]` in a
  container, and `rootOrder` at the root, because IndexedDB does not index a
  null parent. `rootOrder` copies `order` on root items outside the Trash and
  is absent on all others. `src/storage/rootOrder.ts` works it out for every
  item write, in the same transaction, so no writer sets it. Backups leave it
  out and restores build it again.
- **Older builds and schema v5.** The upgrade raises the coordination version
  to 2: a schema v4 build can still open the database but refuses to write. A
  schema v3 build has no such check and can leave wrong index entries. Loading
  the library in a current build repairs them. If a move meets one first, that
  move repairs the whole index and is slow; see `verification.md`.
- **Planned schema v6 or later** (not implemented):
  - An `attachments` store holding image Blobs, indexed by `documentId` and
    `sha256`.
  - A multi-entry `*tags` index on `items`.
  - Model binaries in the Cache API or OPFS keyed by hash, with only metadata
    kept in `models`.

## Flows

| Flow                             | Diagram                                                                                                                                                        | Status                                                               |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| A. Application initialization    | [SVG](diagrams/application-initialization-flow.svg) · [interactive](diagrams/application-initialization-flow.html)                                             | Built, including the storage error screen                            |
| B. Document editing and autosave | [SVG](diagrams/document-editing-flow.svg) · [interactive](diagrams/document-editing-flow.html)                                                                 | Built                                                                |
| C. Handwriting                   | [SVG](diagrams/handwriting-flow.svg) · [interactive](diagrams/handwriting-flow.html)                                                                           | Built; binary stroke encoding planned                                |
| D. Smart Pen recognition         | [SVG](diagrams/smart-pen-recognition-flow.svg) · [interactive](diagrams/smart-pen-recognition-flow.html)                                                       | Native and labelled preview built; model inference planned           |
| E. Model download and activation | [SVG](diagrams/model-management-flow.svg) · [interactive](diagrams/model-management-flow.html)                                                                 | Checks and states built; downloads refused until a model is approved |
| F. Writing assistance            | [SVG](diagrams/writing-assistance-flow.svg) · [interactive](diagrams/writing-assistance-flow.html)                                                             | Built                                                                |
| G. Import, export and backup     | [SVG](diagrams/import-export-flow.svg) · [interactive](diagrams/import-export-flow.html)                                                                       | Safe merge and replace built. Worker offload planned                 |
| H. Offline operation             | [SVG](diagrams/offline-operation-flow.svg) · [interactive](diagrams/offline-operation-flow.html)                                                               | Built for the app shell; dictionary not precached                    |
| I. Creating notes and notebooks  | [SVG](diagrams/creation-flow.svg) · [interactive](diagrams/creation-flow.html)                                                                                 | Built                                                                |
| J. Book and notebook migration   | [SVG](diagrams/database-migration-flow.svg) · [interactive](diagrams/database-migration-flow.html)                                                             | Built (schema v3)                                                    |
| K. Multi-tab coordination        | [SVG](diagrams/multi-tab-coordination-flow.svg) · [interactive](diagrams/multi-tab-coordination-flow.html) · [save states](diagrams/document-save-states.html) | Built in schema v4                                                   |
| L. Recovery journal              | [SVG](diagrams/recovery-journal-flow.svg) · [interactive](diagrams/recovery-journal-flow.html)                                                                 | Built in schema v4                                                   |
| M. Schema v4 and library replace | [SVG](diagrams/database-generation-flow.svg) · [interactive](diagrams/database-generation-flow.html)                                                           | Built in schema v4                                                   |
| N. Library selection             | [SVG](diagrams/library-selection-flow.svg) · [interactive](diagrams/library-selection-flow.html)                                                               | Built                                                                |
| O. Bulk operations and Undo      | [SVG](diagrams/bulk-operation-flow.svg) · [interactive](diagrams/bulk-operation-flow.html)                                                                     | Built in schema v4                                                   |

## Performance and memory

![Performance and memory](diagrams/performance-memory-architecture.svg)

[Interactive view](diagrams/performance-memory-architecture.html)

- **Lazy loading.** The entry chunk holds only the shell; the last measured
  build was 200.87 kB gzip. The editor, settings, command palette, side panel,
  export service, sample library, code-highlighting languages and optional
  fonts load on demand.
- **Memory.** Only documents in open tabs are held in memory: at most 6 live
  editors (KeepAlive) and 12 tabs. Autosave writes only the document that
  changed, and opening a document never writes it.
- **Recognition.** The recognition worker is terminated 60 s after its last
  request and before switching engines, so at most one engine (and, later,
  one model session) is resident.
- **Handwritten pages.** Only pages near the viewport hold canvases and
  decoded strokes; see Page stack above. Undo steps share the data of
  unchanged strokes, also after a page was released and loaded again, so
  stroke data is never changed in place.
- **Large folders.** Library browser folders with more than 150 items
  render only the rows near the viewport. The tree is virtual. Tree positions
  for ordering a selection are computed once per library change, and rows use
  a single-element checkbox, so selecting patches only the rows that changed.
- **Planned.**
  - Virtualizing typed chapters in very long manuscripts.
  - Binary stroke encoding.
  - Model loading from the local file cache.

## Constraints

- Native OS handwriting input is a compatibility path, not a universal browser
  API. Bundled OCR models must rasterise completed lines from vector ink and
  run in the recognition worker.
- A model download stays disabled until it has an approved licence, source,
  version, SHA-256 and a browser benchmark. Research-only weights must not be
  distributed commercially. Models are never precached.
- Never transmit document contents, pen strokes or images. Spelling uses a
  local SCOWL-derived dictionary served from the app's own origin.
- Playwright runs with at most 2 workers and only the relevant specs; see
  `AGENTS.md`.

## Known gaps

- **Stores that import each other.** `documentStore` and `workspaceStore` form
  the last import cycle at run time. Tabs open, close and check documents; conflict and
  recovery actions open and close tabs. The calls happen only inside functions,
  so load order does not matter. Removing the cycle means moving the conflict
  and recovery actions above both stores, which changes multi-tab code and
  needs its own task.
- **Offline spelling.** Dictionary files are excluded from the precache, so
  spelling may be unavailable offline (Flows F and H).
- **App updates.** There is no update prompt. A new service worker waits
  until every Paperleaf tab is closed.
- **Durability.** Edits awaiting serialization or journaling can be lost on an
  abrupt termination. Browser eviction can remove all local data. Older builds
  can bypass the generation and revision checks. A copied revision with a
  changed timestamp produces a warning, but an older restore can be undetectable.
  See [the guarantees and limits](../specs/001-multi-tab-editing/spec.md#6-persistence-guarantees-and-limits).
- **Bulk actions.** Older builds write without stamps; Undo then compares
  values, so writing back exactly the same value is not detected. Drag and
  drop moves one item. Undo records live only in the tab's memory.

- **Older builds.** An older Paperleaf (Dexie 4) still opens a newer
  database. It cannot show manuscript options or handwritten chapters
  correctly, and anything it writes in the old format is upgraded the next
  time this build loads the library.

# Paperleaf: local-first writing notebook starter

A lightweight foundation for a browser-based notebook and book editor. The name
is a placeholder and can be changed.

## Getting started

Requires Node.js 22.12+ (22 LTS recommended), npm, and Git.

```sh
git init
npm ci
npm run dev
```

If Git was initialized after installing dependencies, run `npm run prepare`
to activate the Husky hook. The first install requires internet access. No
database server, backend, API key, account, or LLM is required.

## Included

- Workspace shell: compact header, collapsible and resizable library sidebar,
  document tabs, contextual toolbars, outline/properties/pages/history panel,
  status bar, command palette (Ctrl/⌘+K), distraction-free and full-screen
  modes. Panel sizes and open tabs persist and are restored before first paint.
- Library of three entities: notes (one document: typed, handwritten or
  mixed), notebooks (collections of notes, chapters, pages and folders) and
  folders. A manuscript is a notebook preset, not a separate kind of item.
  Recent, favourites, tags (`#tag` search), trash and restore, list/grid views,
  drag-and-drop, context menus, move, duplicate and rename. First-run sample
  content is synthetic and tagged `sample`.
- Multi-select shared by the library tree and browser (checkboxes, Space,
  Shift and Ctrl or Cmd). Move, tag, favourite, export or trash the selection
  at once, with an Undo that never overwrites a later change.
- Editor (Tiptap): fonts, sizes, colours, headings, alignment, indentation, line
  spacing, lists, checklists, tables, images, links, quotes, find and replace,
  word counts, zoom, paper sizes (A3 to Legal, custom), orientation, margins, paper
  colours and blank, ruled, narrow-ruled, wide-ruled, dotted and grid templates. Page breaks are
  approximate until export.
- Code blocks with lazily loaded highlight.js languages, line numbers, copy,
  Tab indentation, wrap and collapse; spelling is always off in code.
- Handwriting: pen, pencil, highlighter, eraser, lasso, shapes, pressure,
  stylus-only mode, pan/zoom and a dockable toolbar. Each handwriting area sits
  on notebook paper (ruled by default; blank, narrow, wide, dotted or grid) with
  adjustable spacing, thickness, colour, opacity and an optional margin line.
  Guidelines are a separate layer that erasing never touches. Ctrl+Z and
  Ctrl+Y undo and redo strokes and paper changes. Smart Pen converts
  handwriting only through an available on-device engine; it never invents text.
  Pen, touch and palm handling is checked with simulated input. No physical
  stylus, tablet or touchscreen has been tested yet.
- Full-page handwriting anywhere: a handwritten note (standalone or in a
  notebook) or chapter is a stack of notebook-paper pages you can write on
  with a stylus or mouse. Paper (every template, size, orientation, margins,
  line spacing) inherits app → notebook → note or chapter → page, and each
  level can be overridden or reset. Pages can be added, duplicated,
  reordered and deleted. Only pages near the viewport hold a canvas.
- New Note dialog: typed, handwritten or mixed. New Notebook dialog:
  Standard, Handwritten, Manuscript or Mixed templates, which only set
  starting options and stay editable in Notebook settings. Manuscripts keep
  ordered chapters (typed, handwritten or mixed), a contents panel with a
  combined word count, and export with a cover, contents and PDF page
  numbers.
- Libraries and backups from before books and notebooks were unified open
  intact: each book becomes a manuscript notebook (database schema v3).
- Recognition model manager: lists candidate models with size, reported CER,
  compatibility, licence and state. **Nothing is installable** until a model has
  an approved licence, source and SHA-256. An opt-in, clearly labelled interface
  preview mode simulates states without transferring files.
- Writing assistance without any language model: local Hunspell dictionary
  (SCOWL, MIT/BSD) in a Web Worker, spelling underlines and suggestions,
  completion, optional autocorrect, custom dictionary.
- Data: autosave with status, version history, unsaved-edit recovery, JSON
  backup and restore, Markdown/text/HTML import, Markdown, EPUB and print-to-PDF
  export of any note, chapter, folder, whole notebook or several items selected
  together in the library, all with determinate
  progress where measurable. PDF and EPUB draw handwriting as vector strokes,
  with or without the paper guidelines; Markdown exports it as SVG images in
  a .zip and says so. Handwritten pages have their own version history.
- Storage safety: a clear screen when browser storage cannot open, and a
  reload prompt when another tab upgrades the library.
- Light, dark and system themes ("Aubergine & Rosewood"), responsive from 320px,
  reduced-motion support and WCAG 2.2 AA targets.

Not yet implemented: a real recognition engine or model weights, true
pagination, and cross-device sync. See [architecture](docs/architecture.md) and [product requirements](docs/requirements.md).

## Finding your way in the code

Code is grouped by feature in `src/features`, and tests by level and feature
in `tests`. The [codebase guide](docs/codebase-guide.md) shows where things
live and where new files go.

## Editing in several tabs

Tabs in the same browser profile share a local library. A saved change updates
an idle editor in place. If both tabs edit the same note or handwritten page,
choose **Keep my version** or **Use the other version**. History keeps the
other body under **Before conflict**. A permanent deletion offers **Save as a
new note**. Title conflicts have their own choices.

Restore defaults to keeping both differing bodies. Replacing the entire
library asks open tabs to reload. Recovery can offer unsaved bodies and
title drafts after a tab closes. Without Web Locks the owner may still be
open, so check before recovering. Close older builds before editing. They
can bypass these checks. A sudden crash can lose edits still waiting to
save or journal. Keep regular backups.

## Commands

| Command                                                                        | Purpose                                          |
| ------------------------------------------------------------------------------ | ------------------------------------------------ |
| `npm run dev`                                                                  | Local development                                |
| `npm run build`                                                                | Type-check and generate static assets            |
| `npm run preview`                                                              | Preview production build                         |
| `npm run check`                                                                | Lint, format check, type-check, and Vitest tests |
| `npm run lint:fix`                                                             | Fix supported lint errors                        |
| `npm run format`                                                               | Format source and docs                           |
| `npm run test`                                                                 | Unit and integration tests (Vitest)              |
| `npm run test:e2e:install`                                                     | Install Chromium for Playwright                  |
| `npm run test:e2e -- tests/e2e/editor/note-editor.spec.ts`                     | Relevant editor E2E tests (max 2 workers)        |
| `npm run test:e2e -- tests/e2e/editor/note-editor.spec.ts --grep "typed note"` | One relevant E2E test                            |
| `npm run test:e2e -- tests/e2e/visual/visual.spec.ts --update-snapshots`       | Refresh visual baselines (still max 2 workers)   |
| `npm run test:e2e:all`                                                         | Explicitly authorized full suite only            |

**Playwright never runs in the pre-commit hook or normal check script.**
The guarded E2E command rejects missing spec files, directories and worker
overrides. Do not run all E2E tests for ordinary changes; use only relevant specs.

## Recognition

The app will support optional English model packs. Catalog entries are
research candidates, not an active download list. CRNN/BiLSTM weights currently
have research-only restrictions; review or obtain appropriate replacement
weights before distribution. TrOCR model sizes exclude runtimes, and original
model CER does not establish quantized accuracy. See the architecture for
requirements around integrity and offline caching.

## Data

Documents, the library tree, versions and settings live only in this browser's
IndexedDB and localStorage. Clearing site data, private windows or eviction can
delete them, and other browsers cannot see them. Use **Settings → Storage and
backup** to download a backup, restore one, and request persistent storage.

The production build includes a service worker. Test offline behavior with the production preview over localhost or HTTPS; never expect a development server to provide offline caching.

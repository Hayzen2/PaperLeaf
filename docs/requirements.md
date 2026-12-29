# Product requirements

Paperleaf is a local-first note and manuscript writing application. Notes,
notebooks and folders live in one library on the device; a manuscript is a
notebook preset, not a separate kind of item. Typed, handwritten and mixed
writing share one editor and one handwriting engine.

Each requirement is marked:

- **Implemented**: built and covered by automated checks
  ([verification.md](verification.md)).
- **Partly implemented**: some of it is built; the rest is planned.
- **Planned**: not built yet.

[tasks.md](tasks.md) tracks the status of features F001 to F021 and earlier completed work.
[architecture.md](architecture.md) describes how the implemented parts work.

## Core features

| Requirement                                                                                                                                                                                                 | Status             | Notes                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------- |
| Library: notes, notebooks (loose collections or manuscripts), folders, chapters, sections and pages; tags, favourites, recent, Trash, drag and drop, duplicate, rename and move.                            | Implemented        | Several items can be moved, tagged, favourited, exported or trashed at once (F002).                   |
| Notes and chapters are typed, handwritten (full pages) or mixed; the document's mode, not its container, chooses the tools.                                                                                 | Implemented        |                                                                                                       |
| Notebook templates: Standard, Handwritten, Manuscript and Mixed, editable after creation.                                                                                                                   | Implemented        |                                                                                                       |
| Manuscripts: ordered chapters, contents, combined word count, cover page, table of contents and page numbering in export.                                                                                   | Implemented        |                                                                                                       |
| Search across the library.                                                                                                                                                                                  | Partly implemented | Title, tag and excerpt filter built; full-text index planned (F011).                                  |
| Rich text: font family and size, style, headings, lists, checklists, tables, links, embedded images, find and replace, word and page counts.                                                                | Implemented        | Images are stored inside documents; a separate attachments store is planned (F010).                   |
| Code blocks: language selection, highlighting, line numbers, copy, tab indentation; no spellcheck in code.                                                                                                  | Implemented        |                                                                                                       |
| Page formats: A3, A4, A5, B5, Letter, Legal and custom sizes; blank, ruled, narrow, wide, dotted and grid paper; settings inherited from app to notebook to document to page, with resets.                  | Implemented        | Cornell paper is not offered; older Cornell pages read as ruled.                                      |
| Ink: pen, pencil, highlighter, eraser, lasso, shapes, pressure, stylus-only mode, undo and redo, vector strokes.                                                                                            | Implemented        | Checked with simulated input and accepted by the project owner (F003). No physical device was tested. |
| Smart Pen: English handwriting recognition with candidate corrections and confirmation before converting ink to editable text in the chosen font; source strokes kept until confirmed; undo.                | Partly implemented | Native OS input and a labelled preview mode built; on-device model conversion planned (F006).         |
| Model management: native input where supported; optional download of each reviewed English model with size, progress and licence; cancel, remove and switch; integrity checks; one model session at a time. | Partly implemented | Catalog and approval gates built; no model is approved, downloads disabled (F004, F005).              |
| Writing assistance: English spelling with suggestions, custom dictionary and prefix autocomplete. No LLM or remote grammar engine.                                                                          | Partly implemented | Works online; offline dictionary planned (F007).                                                      |
| Autosave, version history (per document and per handwritten page), local recovery, backup and restore.                                                                                                      | Implemented        | Checked saves per document and page, conflict history, owner-aware recovery and safe merge.           |
| Export: Markdown, PDF, EPUB and lossless backup, for a note, chapter, folder, notebook, manuscript or a selection.                                                                                          | Implemented        | Markdown exports handwriting as SVG images in a .zip. Export runs on the main thread (F012).          |
| Responsive, keyboard accessible interface with light and dark appearance and reduced motion.                                                                                                                | Partly implemented | Automated checks pass; screen-reader walkthroughs planned (F015).                                     |
| Offline use as an installable PWA.                                                                                                                                                                          | Partly implemented | App shell and fonts precached; update prompt planned (F008).                                          |

## Candidate English recognition models

| Candidate                           |       Model files |     Reported CER | Status                        |
| ----------------------------------- | ----------------: | ---------------: | ----------------------------- |
| Native OS / supported browser input | None added by app | Device dependent | Compatibility dependent       |
| CRNN Lite INT8                      |           0.72 MB |           11.23% | Research-only current weights |
| BiLSTM INT8                         |            4.2 MB |            6.51% | Research-only current weights |
| BiLSTM FP32                         |           16.4 MB |            6.54% | Research-only current weights |
| TrOCR Small INT8                    |           63.6 MB |           4.22%* | Review before distributing    |
| TrOCR Base INT8                     |          338.1 MB |           3.42%* | Review before distributing    |

Sources: [CRNN and BiLSTM](https://github.com/Smaail0/handwriting-reader),
[TrOCR paper and benchmarks](https://github.com/microsoft/unilm/tree/master/trocr),
[Small ONNX assets](https://huggingface.co/Xenova/trocr-small-handwritten/tree/main/onnx),
[Base ONNX assets](https://huggingface.co/Xenova/trocr-base-handwritten/tree/main/onnx).

*TrOCR CER values are reported for the original models; the exact quantized
exports need evaluation. Model size excludes runtime assets and is not RAM.
Do not ship research-only or unreviewed weights. All current candidates are
metadata only; no model downloads are enabled.

## Performance and privacy requirements

| Requirement                                                                                                                               | Status             | Notes                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ---------------------------------------------------------------------------------------------- |
| Static local-first PWA; no mandatory server, database service, account or remote processing.                                              | Implemented        |                                                                                                |
| Small startup bundles; lazy-loaded editor, fonts, languages and workers; virtualized handwritten pages; packed ink; incremental autosave. | Partly implemented | Typed chapter virtualization (F013) and binary stroke encoding (F009) planned.                 |
| Model caching strictly opt-in; never precache every model.                                                                                | Implemented        | No model files are cached or downloaded.                                                       |
| Targets (not guarantees): initial compressed transfer under 800 KB, typical editing RAM under 250 MB, 60 FPS ink on capable devices.      | Planned            | Not measured yet; budgets and measurement are F016.                                            |
| No leak of document contents or handwritten strokes through telemetry or assistance.                                                      | Implemented        | No telemetry; spelling runs locally.                                                           |
| Handle quota, unavailable browser features and storage failures.                                                                          | Implemented        | Quota errors journal edits; a storage error screen and a tab upgrade banner are shown.         |
| Keep every writing mode usable without recognition, including offline.                                                                    | Implemented        | Spelling may be unavailable offline until F007.                                                |
| Preserve user data across schema changes with versioned, transactional, idempotent migrations; older backups restore.                     | Implemented        | Schema v3 unified books and notebooks. Schema v4 adds generation checks and operation records. |
| Test with at most 2 Playwright workers and only the relevant specs during changes.                                                        | Implemented        | Enforced by `scripts/playwright-relevant.mjs`.                                                 |

# Product requirements (planned scope)

The starter intentionally implements only basic text editing, code highlighting
and one locally persisted note. This document captures the intended full product.

## Core features

- Library: notebooks, books, folders, tags, chapter organization and search.
- Rich text: font family/size, style, heading, lists, tables, links and embedded
  images; book outline and word/page counts.
- Code blocks: language selection, highlighting, line numbers, copy, tab
  indentation; no spellcheck in code.
- Ink: pen/stylus and Wacom-compatible pointer input; pressure, eraser,
  highlighter, undo/redo, vector strokes.
- Smart pen: English-only handwriting recognition, candidate corrections and
  confirmation before converting ink into editable text in the chosen font.
  Preserve the source strokes until the user confirms; support undo.
- Model management: native input where supported; optionally download each
  reviewed English model, show size/progress/license, cancel/remove/switch;
  enforce model integrity, prevent concurrent model sessions.
- Assistance: English spelling correction with suggestions, custom dictionary
  and prefix-based word autocomplete. No LLM or remote grammar engine.
- Page formats: A4, A5, Letter, custom, dotted, ruled, grid, blank. Support both
  typed and handwritten blocks.
- Autosave, version history, local recovery and backup/restore.
- Export Markdown, PDF, EPUB and lossless application backup.
- Responsive, keyboard accessible UI with light/dark mode and reduced motion.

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
metadata only; no model downloads are enabled by this starter.

## Performance and privacy requirements

- Static local-first PWA; no mandatory server, database service, account or
  remote processing.
- Prioritize small startup bundles, lazy-loaded editors, fonts, and language
  assets, virtualized book pages, packed ink, incremental autosave, and workers.
- Model caching is strictly opt-in. Never precache every model.
- Targets (not guarantees): initial compressed transfer under 800 KB, typical
  editing RAM under 250 MB, 60 FPS ink on capable devices.
- No leak of personal document contents or handwritten strokes through telemetry
  or assistance. Handle quota, unavailable browser features and storage failures.
- Keep every writing mode usable without recognition, including offline.
- Test with 2 or fewer Playwright workers, only relevant specs during changes.

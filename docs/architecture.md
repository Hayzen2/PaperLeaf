# Architecture

Local-first modular Vue/Vite application. The starter uses a single persisted note
to prove editor and repository integration; notebook/book management, rich page
layout, pen drawing, recognition, search, export and version history are future features.

```mermaid
flowchart TD
    UI[Vue and Pinia] --> E[Tiptap document editor]
    UI --> I[Future ink canvas]
    E --> R[Document repository]
    R --> D[(Dexie IndexedDB)]
    I --> W[Future recognition worker]
    W --> E
    M[Future optional model manager] --> W
```

## Modules

- `src/app` — shell and bootstrapping.
- `src/features/documents` — document data, repository and Pinia store.
- `src/features/editor` — Tiptap, lazy editor extensions, syntax highlighting.
- `src/features/ink` — stroke contracts; implement canvas, pressure, undo and
  binary stroke serialization here.
- `src/features/recognition` — English recognition adapter and candidate model catalog.
- `src/features/writing` — planned dictionary autocomplete and corrections.
- `src/features/export` — planned Markdown, PDF and EPUB conversion.
- `src/workers` — planned worker protocols and implementations.
- `src/storage` — Dexie schema, migrations and repositories.
- `tests/unit` and `tests/e2e` — scoped verification.

## Architecture constraints

- Native OS handwriting input is a compatibility path, not a universal browser
  stroke-recognition API. For bundled OCR models, render completed words/lines
  from vector ink to an image and run the selected model in a worker.
- Native input, CRNN Lite, BiLSTM INT8/FP32, TrOCR Small/Base are the candidate
  English choices. Only explicitly requested models should be downloaded.
  Require an approved license, source, version, hash, and browser benchmark first.
  Research-only weights cannot be used for commercial distribution.
- Only one model session active at a time. Cancel stale recognition, dispose
  workers when idle, avoid loading model/dictionary assets at startup.
- Implement page/chapter virtualization and incremental persistence before
  large books. Current starter serializes whole note snapshots only; not the
  production document format or performance architecture.
- Persist documents locally; provide file backups and request persistent storage
  with appropriate user messaging before relying on it long-term. Browser
  clearing/eviction and multiple tabs require future handling.
- Use native spellcheck for a lightweight initial implementation. Browser
  settings may affect availability/privacy. Add a local dictionary mode for
  guaranteed application-controlled offline checking; no network-based correction.
- No LLM, remote AI, accounts or mandatory server.
- See the two agent files for the mandatory 2-worker and targeted E2E policy.

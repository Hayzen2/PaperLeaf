# Paperleaf — local-first writing notebook starter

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

- Vue 3, TypeScript, Vite, Pinia and Tailwind CSS.
- Starter Tiptap editor with basic formatting and syntax-highlighted code blocks.
- A single starter note with local IndexedDB persistence via Dexie.
- Native browser spellcheck, subject to browser settings.
- Production PWA manifest and offline shell caching; model files are excluded from precache.
- English recognition interfaces and candidate catalog (no models bundled).
- ESLint, Prettier, strict typing, EditorConfig, Husky and lint-staged.
- Unit tests, targeted Playwright setup and routine quality-check workflow.
- Matching AGENTS.md and CLAUDE.md instructions.

This is a base, not the full application. Notebooks, books, page virtualization,
drawing tools, OCR downloads/inference, custom writing suggestions, search and
file export are not implemented yet. See [architecture](docs/architecture.md) and [product requirements](docs/requirements.md).

## Commands

| Command                                                                 | Purpose                                        |
| ----------------------------------------------------------------------- | ---------------------------------------------- |
| `npm run dev`                                                           | Local development                              |
| `npm run build`                                                         | Type-check and generate static assets          |
| `npm run preview`                                                       | Preview production build                       |
| `npm run check`                                                         | Lint, format check, type-check, and unit tests |
| `npm run lint:fix`                                                      | Fix supported lint errors                      |
| `npm run format`                                                        | Format source and docs                         |
| `npm run test`                                                          | Unit tests                                     |
| `npm run test:e2e:install`                                              | Install Chromium for Playwright                |
| `npm run test:e2e -- tests/e2e/note-editor.spec.ts`                     | Relevant editor E2E tests (max 2 workers)      |
| `npm run test:e2e -- tests/e2e/note-editor.spec.ts --grep "typed note"` | One relevant E2E test                          |
| `npm run test:e2e:all`                                                  | Explicitly authorized full suite only          |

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

The demo stores one rich-text note in browser IndexedDB. Clearing site data
deletes it. Treat it as starter data, not your only copy of important content.

The production build includes a service worker. Test offline behavior with the production preview over localhost or HTTPS; never expect a development server to provide offline caching.

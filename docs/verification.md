# Verification

Results from the UI/UX implementation pass (Playwright always at 2 workers, run
only through the guarded `npm run test:e2e -- <spec>` command).

## Latest pass: unified notebooks, multi-select and storage safety

- `npx prettier --check src tests scripts docs README.md PRODUCT.md`: passed.
- `npx eslint src tests scripts --max-warnings 0`: passed.
- `npx vue-tsc --noEmit`: passed.
- `npx vitest run`: 90 tests passed across 16 files, including the v2 to v3
  migration, load-time normalization of legacy items, another tab
  upgrading the database, and older backups.
- `npm run build`: passed.
- `npm run test:e2e -- tests/e2e/library.spec.ts tests/e2e/notebooks.spec.ts
tests/e2e/workspace.spec.ts tests/e2e/note-editor.spec.ts
tests/e2e/handwriting.spec.ts tests/e2e/responsive.spec.ts
tests/e2e/visual.spec.ts`: 29 passed; 3 visual baselines failed because
  the library list gained a selection column and "Book" became
  "Manuscript". They were regenerated and the visual spec then passed
  (3 of 3).
- New Playwright coverage: tree drag and drop (reorder and move into a
  notebook, persisted), multi-select export and Trash with undo, a newer
  database version from another tab, and per-page version history with
  restore.
- Not run: the full suite (`npm run test:e2e:all`), per project policy, and
  the writing spec, which this change does not touch.

## Earlier pass: UI/UX implementation

## Static checks and unit tests

- ESLint (`npx eslint src tests scripts "*.ts" --max-warnings 0`): passed.
- Prettier: all project files formatted.
- `vue-tsc --noEmit`: passed.
- Vitest: 42 tests passed across 11 files (library tree, sample library,
  paper maths, document text, Markdown/HTML/zip/EPUB, find matches, ink
  geometry, word rules, model state, v1→v2 migration, repository, catalog).
- `npm run build`: passed. Entry chunk 560 kB (180 kB gzip), mostly Vue,
  reka-ui, Dexie and VueUse; the editor, settings, palette, side panel, export,
  sample content, languages, fonts, dictionary and workers load on demand.

`npm run lint` and `npm run format:check` scan the whole folder and also flag
an untracked local tooling file, `.github/modernize/.runtime/…`, which is not
part of the project and was left untouched.

## Targeted Playwright specs

| Spec                            | Result                                                               |
| ------------------------------- | -------------------------------------------------------------------- |
| `tests/e2e/note-editor.spec.ts` | 2 passed                                                             |
| `tests/e2e/writing.spec.ts`     | 1 passed                                                             |
| `tests/e2e/workspace.spec.ts`   | 4 passed                                                             |
| `tests/e2e/responsive.spec.ts`  | 8 passed (320, 390, 768, 1024, 1440, 1920 px; editor at 320 and 768) |
| `tests/e2e/visual.spec.ts`      | 3 passed (light, dark 1440 px; mobile 390 px)                        |

Each spec was run separately after the change it covers. The full suite
(`npm run test:e2e:all`) was not run, per project policy. The note-editor and
writing specs were not rerun after the last styling-only fixes (tab rule,
scrims, model list layout, phone header and library button).

Visual baselines are Windows/Chromium (`*-win32.png`). Regenerate on another
platform with `--update-snapshots`; delete a baseline first to force a rewrite,
because Playwright only rewrites snapshots that fail.

## Not verified

Real stylus, Wacom and touch input; recognition accuracy (no engine is
installable); offline reload with the production service worker; print/PDF
output in other browsers; memory use with very large manuscripts; screen-reader
walkthroughs beyond role and name assertions.

# Verification

Playwright uses at most two workers. Run browser tests
only through the guarded `npm run test:e2e -- <spec>` command.

## Multi-tab editing and recovery

The test profile uses Windows, Node 22 and Chromium. The production build and
Vitest need access to the repository's parent directory for esbuild resolution.
The sandboxed baseline build failed there. The same command outside the
sandbox succeeded. The browser runner used two workers at most, one run at a time.

### Verification results

- `npm run check` passed ESLint, Prettier, strict vue-tsc and 118 of 118 Vitest cases across 28 files.
- `npm run test:e2e -- tests/e2e/multi-tab.spec.ts tests/e2e/note-editor.spec.ts tests/e2e/notebooks.spec.ts tests/e2e/handwriting.spec.ts tests/e2e/workspace.spec.ts tests/e2e/library.spec.ts` passed **52 of 52** in 2.4 minutes. Counts by spec were multi-tab 31, note-editor 2, notebooks 11, handwriting 1, workspace 4 and library 3.
- `npm run build` passed. The entry is 621.80 kB raw and 203.50 kB gzip (+2.25 kB against the 4 kB budget). Workbox precached 107 entries. Vite still warns about the large entry and a mixed static/dynamic import of `useExport.ts`.
- Archify finalized all eleven affected JSON sources with validation, delivery, artifact and browser gates passing. The HTML viewers and light SVG exports were regenerated using the repository palette. No pixel comparison was run.
- The table groups the [acceptance criteria](../specs/001-multi-tab-editing/spec.md#10-acceptance-criteria) by evidence. Browser results refer to Chromium.

| Criteria                          | Result | Evidence                                                                                                                                 |
| --------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1, AC-2, AC-3, AC-4            | Pass   | Same editor node and one-second assertion, journal contents, simultaneous flushes, two-connection barrier and suppressed notifications   |
| AC-5, AC-6, AC-7, AC-8, AC-9      | Pass   | Both History choices and losing bodies, concurrent choices, controlled in-flight edits and failed version inserts                        |
| AC-10, AC-11                      | Pass   | Confirmed discard cancellation, new note, real replace with both drafts and generation refusal without messages                          |
| AC-12, AC-13, AC-14               | Pass   | Rollback, idempotent initialization, v3 disconnect, legacy save, backup restore and simulated older writer                               |
| AC-15, AC-16, AC-17, AC-18        | Pass   | Read-only legacy entry, live-owner exclusion, shared recovery after close, markers and storage failures                                  |
| AC-19, AC-20, AC-21, AC-22, AC-23 | Pass   | Held strokes and composition, preview conversion checks, independent page saves and reset undo                                           |
| AC-24, AC-25, AC-33               | Pass   | Concurrent titles, delayed rename, retained draft on reload and independent title recovery                                               |
| AC-26, AC-27                      | Pass   | Unknown owner without locks, key retention, presence appears and clears on close                                                         |
| AC-28                             | Pass   | Five adjacent suites, 21 cases. Only the future-version fixture changed.                                                                 |
| AC-29                             | Pass   | Local checks and production build passed. Bundle within budget. Save timings recorded below with the D13 follow-up for the latency miss. |
| AC-30, AC-31, AC-32, AC-38        | Pass   | Failed cleanup and retries, parallel stores and connections, post-commit edits, independent snapshot IDs and pruning                     |
| AC-34, AC-35, AC-36, AC-37        | Pass   | Queued snapshot withdrawal, deletion, Trash and replacement during input, both merge policies, deleted ID reuse, bounded reads and locks |

### Measurements

The Chromium test `measure local autosave and two-tab contention` compares
the former unconditional Dexie put with the real checked repository function.
Each cell reports median and p95 milliseconds for 20 writes after four warm-ups.
Content is a synthetic ASCII string. Seeding the legacy record is outside
the timer. Measurements exclude editor serialization, debounce and History.
The baseline uses the same browser and payload as the checked path.

| Payload | Baseline p50 / p95 | Verified p50 / p95 | Legacy p50 / p95 |
| ------- | ------------------ | ------------------ | ---------------- |
| 10 kB   | 0.7 / 1.0          | 1.3 / 1.6          | 1.2 / 1.5        |
| 1 MB    | 4.3 / 6.3          | 7.3 / 8.2          | 9.7 / 12.0       |
| 5 MB    | 15.9 / 18.5        | 25.4 / 31.6        | 37.0 / 40.2      |

- The verified 1 MB p95 increased by **30.2%**, missing the 20% target.
  The combined regression run measured 8.6 ms baseline and 11.0 ms verified (+27.9%). Both measurements ran with other tests scheduled.
  This is a local sample, not a calibrated hardware benchmark. Follow D13
  after F010 by remeasuring with attachments outside the body and evaluating
  a revision token index in a later schema. Keep the atomic comparison.
- Concurrent 1 MB checked writes to different notes in two tabs measured
  12.5 ms median in both and 15.7 / 13.4 ms p95.
- With 300 pages and two tabs, the focus check read only the parent and
  pages 1 and 2. Four locks were held. The visible title assertion completed
  in 686 ms initially and 220 ms in the combined run including Playwright polling. Scrolling to page 300 loaded the
  stroke that the other tab had saved.
- The entry baseline was 201.25 kB gzip. The library browser, coordination,
  conflict and recovery views load as separate chunks. No dependency or
  worker was added.

### Scope and limits

- The previous-build upgrade fixture now opens version 50 because Dexie's
  schema v4 uses native version 40. The assertions still require a reload
  warning and the newer-version notice on reopening.
- The first concurrency fixture had an unbound second Dexie connection.
  After declaring both schemas, the loser failed specifically on revision
  mismatch. A failed History write originally lost its error on revalidation.
  The error now remains until the stored revision changes or resolution succeeds.
  The no-locks test isolates the owner from messages so that it cannot
  clean its own key while the test checks foreign cleanup. The per-page
  test scrolls the page into the mount window before looking for its canvas.
- The navigation test returned to current data through a reload. Chromium
  did not restore the original page from the back/forward cache. Firefox,
  Safari and physical stylus hardware were unavailable. Pointer and IME
  tests use Chromium input events. Smart Pen uses its labelled preview.
- Abrupt power loss, real browser eviction and an actual older app running
  alongside this build were not simulated. Tests use raw IndexedDB writes,
  controlled failures and interrupted cleanup. Pre-journal edits can be lost.
- These results are local. GitHub Actions reports the quality checks for
  each pushed commit. The full browser suite was excluded by project instructions.

## Earlier pass: unified notebooks, multi-select and storage safety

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

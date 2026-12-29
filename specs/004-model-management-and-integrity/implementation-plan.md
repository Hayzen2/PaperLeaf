# F004: Model Management and Integrity — Implementation Plan

Status: **Revision 3. Approved and ready for T1. No task has started.** Requirements: [spec.md](spec.md). Design:
[design.md](design.md). Paths without a directory are under `src/features/recognition/models/`.

Changes in revision 2: tasks T2 to T9 follow the new operation, integrity and lock rules; T12 uses a separate test build;
§4 defines the measurements; §5 lists the race tests; §7 separates the three completion records.

Changes in revision 3: engine validity (T7, R18 to R20), notes with a full storage (T11, R16, R17, R21, R22), repair at the same revision (T4, T6), and separate results for Playwright WebKit and Safari (T1, T12).

## 1. Rules for every task

- All decisions needed for T1 are made (spec §10).
- Write the failing test first. Each task ends with its own tests, `npm run lint` and `npm run typecheck` passing.
- The app works after every task. Until T9 is finished, an approved model still ends with today's "not enabled" message.
- Do not change the database version, `COORDINATION_VERSION`, `src/features/documents/coordination/` or a stored field of notes.
- Do not approve a model, add a runtime, or relax a limit of NFR-1 to NFR-6. Each needs the owner's explicit decision.
- Do not mention feature, requirement or task numbers in source comments.
- Commits need the owner's approval. Suggested: one commit per task.

## 2. Order

```mermaid
flowchart LR
    T1["T1 Baselines"] --> T3
    T2["T2 Catalog and approval"] --> T3["T3 Worker: store and check"]
    T2 --> T4["T4 Rows and transactions"]
    T2 --> T5["T5 States"]
    T3 --> T6["T6 Operations"]
    T4 --> T6
    T4 --> T7["T7 Clean-up and engine access"]
    T5 --> T8["T8 Store and old defects"]
    T6 --> T8
    T7 --> T8
    T8 --> T9["T9 Several tabs"]
    T9 --> T10["T10 Interface"]
    T10 --> T11["T11 Space and notes first"]
    T11 --> T12["T12 Browser tests"]
    T12 --> T13["T13 Final measurements"]
    T13 --> T14["T14 Documentation"]
    T14 --> T15["T15 Completion"]
```

T3, T4 and T5 do not depend on each other. T6 and T7 also do not.

## 3. Tasks

### T1. Baselines and storage decision

- Build the unchanged `main` and record the gzip size of the initial JS and CSS, the settings chunk and the workers.
- Write `scripts/model-storage-check/`: a local server with generated data, and a page that runs the pipeline of the design (store, read back, hash, one small transaction). Not part of the app, the tests or CI. `@noble/hashes` is not a project dependency before T3, so the script gets a copy in a temporary directory.
- Measure as defined in §4. Repeat the interruption table of design §2.1, including the cells "Not tested" where possible.
- Install the matching Playwright Firefox and WebKit with `npx playwright install firefox webkit` when they are needed (Q9). This does not change the project files.
- Try Safari on a Mac if one is available. Otherwise record "Safari: not tested". Results of Playwright WebKit never replace it.
- **Stop and ask the owner** if the Cache API misses NFR-3, NFR-4 or NFR-6 in a supported browser. Do not continue with a changed limit or another storage without a decision.

**Done when** the results are in `docs/verification.md` and the storage decision is confirmed.

### T2. Catalog and approval

- New `modelApproval.ts`: types, `validateCatalog`, `approvedRelease`, revocations. New `originPolicy.ts`: exact origins, HTTPS only, `self`.
- Rewrite `modelCatalog.ts` with the new contract, exact byte counts, all files that a model needs, IAM as dataset, corrected licence notes (K6 to K8), an empty `supportedRuntimes` and an empty list of revocations.
- Keep the approval status of all five models. Check each figure again at its source.

**Tests:** `tests/unit/recognition/modelApproval.test.ts`, `originPolicy.test.ts` and `modelCatalog.test.ts`: every manifest rule with a failing example, every status, similar-looking origins, other ports, HTTP and loopback refused, list of files of published revisions, the shipped catalog is valid and has no approved model.

### T3. Worker: store and check

- Add `@noble/hashes` with npm, exact version, and commit both package files.
- New `operations/workerProtocol.ts`, `storeFile.ts`, `checkFile.ts`, `storage/modelFiles.ts` and `src/workers/modelFiles.worker.ts`.
- `storeFile`: request options, refused redirects, status, announced size, counting, unique entry, recorded cause, abort. `checkFile`: reads the stored entry, counts, hashes, abort.

**Tests:** `tests/unit/recognition/storeFile.test.ts` and `checkFile.test.ts` with a fake `fetch` and `tests/support/memoryCache.ts`. The fake cache can keep a truncated entry like Firefox, fail when full, and refuse to delete. Cases: hash equals `crypto.subtle` around 0, 55, 56, 63, 64 and 65 bytes and for uneven chunks; every failure code; abort at the first, middle and last chunk; request options; headers with a checksum change nothing.

### T4. Rows and transactions

- New `storage/modelRepository.ts` with the eight transactions of design §6.1. Row types in `recognition/types.ts`.
- Old preview rows are deleted at the first read. A failed read throws and deletes nothing. Rows in a newer format are returned as "managed elsewhere" and never changed.

**Tests:** `tests/integration/recognition/modelRepository.test.ts`: each condition of each transaction, among them repair at the same revision with one and with all files missing; damage and repair in shared files; blocks. `modelRowsOldBuild.test.ts`: a frozen copy of today's store code in `tests/support/oldModelStore.ts` loads, simulates and deletes next to new rows. `tests/integration/backup/backupModels.test.ts`: no model data in a backup; merge and replace leave rows and files alone.

### T5. States

- Rework `modelState.ts`: the four states, `usable`, the main state in the order of design §4.3, messages for the failure codes, compatibility with browser features and runtimes, memory as a warning.

**Tests:** `tests/unit/recognition/modelState.test.ts`: a table of all combinations that matter, among them every operation with a usable, damaged and missing installation; active needs usable; a failed update shows "Ready".

### T6. Operations

- New `operations/modelOperations.ts`: start, operation lock, work lock, second look at everything after waiting, reuse with a check, steps for install, update, repair and check, progress at most 4 times per second, 30 s notice, cancel with a 2 s limit, commit, kept files, own worker for each operation.

**Tests:** `tests/integration/recognition/modelOperations.test.ts` with a fake worker that the test controls and `tests/support/fakeLocks.ts`: install, shared files, update, repair, retry with kept files, full storage, replaced library. `modelRaces.test.ts`: the race tests R1 to R9 of §5.

### T7. Clean-up and engine access

- New `storage/modelCleanup.ts` with its report, and `modelAccess.ts` with `openModel` and `validity()`. The rules of design §10 are the contract for F005. F004 tests them with a test engine and adds no recognition.

**Tests:** `tests/integration/recognition/modelCleanup.test.ts` and `modelAccess.test.ts`: what is protected (FR-71), abandoned rows, failed deletions, unknown formats, other caches, failed read; models that are not usable, wrong size while reading, load failure, option for a full check, R10 to R12. `modelEngine.test.ts` with a small test engine: every row of the table in design §10, R18 to R20.

### T8. Store and old defects

- Rework `modelStore.ts` to use T4 to T7. Preview mode moves to memory. One shared `init()` call that can run again after a failure. New key for the active choice.
- Fix K1, K2, K4 and K5. Apply revocations before the first use.
- `smartPenStore.resolveEngine()` selects a model only when it is usable. Otherwise native recognition or the preview is used as today.

**Tests:** `tests/integration/recognition/modelStore.test.ts`: K1, K2, K4 and K5 as failing tests first; overlapping `init()` (S1); direct call with an unapproved model makes no request; withdrawal; revocation; active model during an update and after a failed one; preview writes nothing.

### T9. Several tabs

- New `modelChannel.ts` with strict message checks. Connect it. Follow `storage` events for the active choice. Fix K3. Watch operations of other tabs through their lock. Read again on focus, visibility and page return.
- Turn on real operations for approved models.

**Tests:** `tests/integration/recognition/modelTabs.test.ts` with two stores: same model twice, different models, cancel and remove from the other tab, owner disappears, removal in use, two catalog revisions, invalid messages, 100 model messages without a document check in `coordinator.ts`, R13 to R15.

### T10. Interface

- Move `ModelManager.vue` to `components/` and split it: `ModelRow.vue`, `ModelDetails.vue`, `InstallConfirm.vue`. Follow design §9. Update the import in `SettingsDialog.vue`.
- Load the parts for operations only when the list opens or Smart Pen needs a model.
- Change "Licence restricted" to "Approval required" in `workspace.spec.ts`, because the label changes.
- Check light, dark, 320 px, 200% text size and reduced motion with screenshots.

**Tests:** covered in T12. Text and formatting functions: `tests/unit/recognition/modelText.test.ts`.

### T11. Space and notes first

- Space calculation of design §8, both warnings, second look after the lock, total without double counting, "Clean up" with its report, the persistent storage hint, and one line in `StorageSection.vue`.
- `storageStatus.ts` reports a full storage from a failed note write and announces released space. `documentStore.ts` tries its pending saves once more. It uses the same functions as the Retry button. Its journal, revision checks and conflict rules stay as they are. The notice about unavailable recovery storage is cleared when nothing is unsaved (S5).
- The signal for needed space and its check in `modelOperations.ts` (design §8).
- Settle S4: which error arrives when storage is full.

**Tests:** `tests/unit/recognition/modelSpace.test.ts`: all rows of the table in design §8, no estimate, a kept copy that turns out bad. `tests/integration/recognition/notesFirst.test.ts`: R16, R17, R21 and R22.

### T12. Browser tests

New: `tests/e2e/recognition/models.spec.ts` (one tab), `models-tabs.spec.ts` (two tabs), `models-production.spec.ts`, and
`tests/e2e/support/modelHost.ts`, a local server that can pause, cut, redirect, omit CORS and exchange files.

**Separate test build.** `scripts/build-model-test-app.mjs` builds the app with the normal Vite configuration and two modules exchanged: `modelCatalog.ts` (small test
models and a test runtime) and `originPolicy.ts` (also permits the loopback test server). It writes to `test-results/model-test-app/`, never to `dist/`.
The app source contains no switch, variable or address for this. The way of exchanging a module during the build was tried on
2026-12-29: the test catalog was in the test build only. A build took about 58 s while other work was running, so it runs once
before the specs, and the specs stop with a clear message if it is missing or older than the source.

**Production check.** `models-production.spec.ts` runs against the normal `dist/` build. It also searches the files for the markers of the test catalog.

- **Repeatable.** Generated files of 64 KiB to 1 MiB. The server waits for a signal from the test instead of a fixed time.
- **Chromium** runs all cases, and **Firefox** the storage cases, as a condition for completion. The storage cases B2, B3, B4, B5, B7 and B16 also run in Firefox and WebKit with `PLAYWRIGHT_BROWSER`, as in `webgl-browsers.spec.ts`. Playwright WebKit gets its own result and says nothing about Safari. If a browser is not installed, the result is "not run", not "passed".

| Case | Build      | Covers                                                                                                                         |
| ---- | ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| B1   | Production | Five models need approval, no download is offered, nothing is requested, no test markers in the files                          |
| B2   | Test       | Confirmation, download, check, ready. Close Settings, type and save meanwhile, one notification                                |
| B3   | Test       | Cancel while queued, downloading and checking                                                                                  |
| B4   | Test       | Wrong hash, cut connection, refused redirect without a request to its target, missing CORS: messages, nothing installed, retry |
| B5   | Test       | Reload during a download: not installed, no leftovers after opening the list, downloads again                                  |
| B6   | Test       | Offline: list visible, download disabled with a reason, running download fails                                                 |
| B7   | Test       | Changed stored file: check, corrupted, repair. Deleted file: missing, download again                                           |
| B8   | Test       | Remove, clean up with report, total size, notes unchanged                                                                      |
| B9   | Test       | Keyboard only, focus after each action, names, live region, 320 px, dark, reduced motion, no movement of other rows            |
| B10  | Production | App start and typing: no access to model storage, worker, lock or request                                                      |
| B11  | Test       | Two tabs: one request, progress in both, cancel from the second                                                                |
| B12  | Test       | Two tabs: the first closes during the download. The second notices and downloads                                               |
| B13  | Test       | Two tabs: corruption and removal appear in the other within 1 s                                                                |
| B14  | Test       | Remove during an update from the other tab: the model does not come back, also after reload                                    |
| B15  | Test       | Update while active, then a failed update: version 1 stays shown, active and readable                                          |
| B16  | Test       | Close the tab during a repair and during an update: the installed files are still correct                                      |
| B17  | Test       | Two tabs without BroadcastChannel: correct state after focus, no numbers for progress                                          |
| B18  | Test       | A model that shares a damaged file with another: both corrupted, one repair restores both                                      |

One command at a time, never together with another resource-intensive command:

```sh
npm run build
npm run test:e2e -- tests/e2e/recognition/models-production.spec.ts
node scripts/build-model-test-app.mjs
npm run test:e2e -- tests/e2e/recognition/models.spec.ts
npm run test:e2e -- tests/e2e/recognition/models-tabs.spec.ts
npm run test:e2e -- tests/e2e/workspace/workspace.spec.ts
```

Because `smartPenStore.ts` and `documentStore.ts` change, also run the Smart Pen cases found with `--list` in the ink specs, and
`tests/e2e/workspace/multi-tab.spec.ts`. The full suite runs only if the owner asks.

### T13. Final measurements

Repeat all of §4 with the finished app in a production build. For the complete pipeline, a second build with large generated models is made like the test build. The size of the
normal production build is measured on its own.

### T14. Documentation

- `docs/architecture.md`: data model, flow E, limits, known gaps. Move model storage from "planned" to "built".
- Archify sources and exports: `model-management-flow`, `database-relationships`, `component-architecture`, `system-architecture`, `offline-operation-flow`, `performance-memory-architecture`, where affected.
- `docs/codebase-guide.md`, `docs/requirements.md`, `docs/verification.md` and `README.md`.
- New `docs/model-approval.md`: the evidence a review needs (origin, licence of weights and training data, redistribution, exact files, who calculated the hashes and how, redirects, browser measurement), and how to withdraw or revoke a model.

### T15. Completion

Follow §7.

## 4. Measurements

**Units.** MiB (1,048,576 bytes) for files, memory and disk. Limits in MB are converted: 100 MB = 95.4 MiB, 30 MB = 28.6 MiB. Transferred code in kB (1,000 bytes), gzip. The 338 MiB test file is 354.4 MB, slightly more than the largest candidate (337.7 MB without its tokenizer).

**Conditions.** The same computer on mains power, no other heavy work, no test or build at the same time. Production build, new normal
profile for each run (private windows keep files in memory), one tab, local server without a speed limit. Record the computer, system, browser versions, commit and date. The order of the variants
changes between runs.

**Runs.** 64 MiB and 338 MiB, each at least three times, in Chromium and Firefox, and in Safari if a Mac is available. WebKit from Playwright is measured where it allows
a normal profile, for information only: it neither proves nor disproves a limit in Safari. Report every run, the median and the largest value. **Every run must meet a limit.** An invalid run is reported with its reason and repeated.

| Quantity           | Method                                                                                                                                                                                                                                | Compared with                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Idle baseline      | App open on an empty note for 10 s, then the median of 5 s                                                                                                                                                                            | None                               |
| Private memory     | Sum of the private bytes of all processes of this browser instance, every 100 ms. New processes are included. Highest value                                                                                                           | Idle baseline: NFR-3               |
| Download only      | The same worker reads the same response and discards it                                                                                                                                                                               | Shows what the network part costs  |
| Pipeline           | Click to "Ready": download, store, read back, commit, clean-up                                                                                                                                                                        | Idle baseline and download only    |
| Page heap          | Chromium: `Runtime.getHeapUsage` for the page. Firefox and Safari: reported as not measurable by script                                                                                                                               | Idle baseline                      |
| Worker heap        | Chromium: the same for the worker. It includes buffers only partly, so private memory decides                                                                                                                                         | None                               |
| Storage peak       | Size of the browser profile on disk every 250 ms during install, update and repair, minus the size before. Also `estimate()`, marked as an estimate                                                                                   | Expected bytes of design §8: NFR-6 |
| Storage afterwards | The same, 30 s after clean-up, to see if the browser has freed the space                                                                                                                                                              | Reported                           |
| Cancelling         | From the click until the interface shows it, until the server sees the closed connection, and until the worker has stopped. At 10%, 50% and 90%, and during the check. A run in which the worker had to be ended after 2 s has failed | NFR-4                              |
| Main thread        | Long tasks and the time from key press to the next frame, while typing for 20 s, idle and during each stage. A trace shows which code causes long tasks                                                                               | NFR-5, and the idle run            |
| Checking, commit   | Time of a full check, normal and with a processor slowed 4 times. Median and largest of 20 commits                                                                                                                                    | NFR-7, reported                    |
| Code size          | gzip size of the initial files, settings chunk and workers                                                                                                                                                                            | NFR-1, NFR-2                       |

These large files are generated by the script, never committed, and deleted afterwards. They are separate from the automated tests, where every file is smaller than 5 MB.

**Memory growth** is the largest value at 338 MiB minus the smallest value at 64 MiB, so that chance does not hide growth.

## 5. Race and failure tests

Each test controls the order with held promises, not with waiting times. Where two orders are possible, both are tested.

| Test | Situation                                                                                                                                                                                                       | Expected                                                                                                      |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| R1   | Remove during install, update, repair and check, at every stage                                                                                                                                                 | No row afterwards. A finished worker cannot bring the model back                                              |
| R2   | Cancel just before, and just after, the commit transaction                                                                                                                                                      | Not installed, or installed with the message                                                                  |
| R3   | Worker answers after cancel, failure and finish. Answers twice. Answers with another operation ID                                                                                                               | No change                                                                                                     |
| R4   | Worker ended while writing, with a cache that keeps truncated entries                                                                                                                                           | Installed files correct. Leftover removed later                                                               |
| R5   | Queued operation, meanwhile: newer revision, removal, revocation, less space                                                                                                                                    | Ends without a request, right code                                                                            |
| R6   | Kept file truncated, or changed with the same size, before retry                                                                                                                                                | Not used, downloaded again                                                                                    |
| R7   | Shared file damaged before another model uses it. Then repair                                                                                                                                                   | All models marked in one transaction, all restored, other damage stays                                        |
| R8   | Repair fails, or the tab closes during it                                                                                                                                                                       | Damage mark stays, engine refused                                                                             |
| R9   | Update fails in every stage, also with a full storage                                                                                                                                                           | Old row, files and activation unchanged                                                                       |
| R10  | Check, repair, remove and clean-up started in every order in two tabs                                                                                                                                           | Valid state, all finish. A test limit of time detects a deadlock                                              |
| R11  | Clean-up during a download, before a commit, with kept files of another tab and with an open engine                                                                                                             | Nothing protected is deleted. The report is right                                                             |
| R12  | Engine opens a model while it is removed, updated or cleaned up                                                                                                                                                 | Complete files of one version, or a refusal                                                                   |
| R13  | Every message dropped, delayed, repeated and in a different order                                                                                                                                               | Same stored state as without faults. Other tab right after focus                                              |
| R14  | Today's code changes and deletes the same model                                                                                                                                                                 | New rows unchanged                                                                                            |
| R15  | Revocation with a second tab that has an older F004 catalog, and messages lost                                                                                                                                  | Refused before the next recognition, not installable again                                                    |
| R16  | Note save fails with a full storage during a download in the same tab                                                                                                                                           | Download stops, own files deleted, save tried once and stored                                                 |
| R17  | The same with the download in another tab, and when deleting does not help                                                                                                                                      | As R16. In the second case content, message and Retry remain                                                  |
| R18  | Engine holds version 1. Then: update; update and removal; update and revocation; update, removal and reinstallation; removal and reinstallation of the same revision. Each with messages delivered and all lost | No further recognition with the old engine. The next one opens the installed version or is refused            |
| R19  | Each change of R18, a repaired shared file and a found damage while a recognition runs                                                                                                                          | It ends normally. Result used or dropped as in design §10. Engine released, then its files can be cleaned up  |
| R20  | Rows cannot be read before a recognition, and after one                                                                                                                                                         | No recognition, result dropped, ink stays                                                                     |
| R21  | Save and journal both fail. Edit further, retry in vain, then free the space. Also: another tab saved a newer version meanwhile                                                                                 | Newest content saved once, notice cleared. In the second case the conflict appears and nothing is overwritten |
| R22  | `space-needed` and `space-released` lost, download in another tab: before the start, in the middle of a file, between files and before the commit                                                               | Stops at the next point, nothing installed, note saved after the work lock is free                            |

## 6. Traceability

| Acceptance criterion | Requirements                | Tasks            | Verified by                                                                                                                        |
| -------------------- | --------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| AC-1                 | FR-1, FR-2, FR-8, FR-34     | T2               | `modelApproval`, `modelCatalog`                                                                                                    |
| AC-2                 | FR-3, FR-4, FR-5            | T2, T8           | `modelCatalog`, `modelStore`, B1                                                                                                   |
| AC-3                 | FR-66                       | T5, T8           | `modelState`, `modelStore`                                                                                                         |
| AC-4                 | FR-6, FR-7                  | T2, T10          | `modelCatalog`, `modelText`, B1                                                                                                    |
| AC-5                 | FR-9, FR-10, FR-11          | T5, T10          | `modelState`                                                                                                                       |
| AC-6                 | FR-12, NFR-8                | T10              | B2                                                                                                                                 |
| AC-7                 | FR-13, FR-25, FR-27         | T3, T6           | `storeFile`, `checkFile`, `modelOperations`, B2                                                                                    |
| AC-8                 | FR-15, NFR-8                | T2, T3           | `originPolicy`, `storeFile`, B4                                                                                                    |
| AC-9                 | FR-16, FR-22, FR-25         | T3, T6           | `storeFile`, `checkFile`, `modelOperations`, B4                                                                                    |
| AC-10                | FR-17, NFR-4                | T6, T13          | `modelOperations`, B3, measurement                                                                                                 |
| AC-11                | FR-18, FR-19                | T6               | `modelOperations`, B5                                                                                                              |
| AC-12                | FR-20, FR-21, FR-68         | T5, T8           | `modelState`, `modelStore`                                                                                                         |
| AC-13                | FR-19, FR-23, FR-24         | T6, T10          | `modelOperations`, B2                                                                                                              |
| AC-14                | FR-26, FR-43                | T7               | `modelCleanup`, `modelAccess`, B5                                                                                                  |
| AC-15                | FR-26, FR-27, FR-38         | T6, T7           | B5                                                                                                                                 |
| AC-16                | FR-28, FR-41                | T4, T6, T7       | `modelOperations`, `modelCleanup`, `modelSpace`                                                                                    |
| AC-17                | FR-27, FR-29, FR-30         | T4, T6           | `modelRepository`, `modelTabs`, R9, B15                                                                                            |
| AC-18                | FR-31, FR-32, FR-35         | T4, T6, T9       | `modelRepository`, B7, B13                                                                                                         |
| AC-19                | FR-14, FR-33, FR-39         | T7, T9           | `modelAccess`, `modelTabs`, R12                                                                                                    |
| AC-20                | FR-14, FR-36                | T6, T9           | `modelTabs`, B11                                                                                                                   |
| AC-21                | FR-35, FR-37, FR-38, NFR-12 | T9               | `modelTabs`, B11, B12, review for timers                                                                                           |
| AC-22                | FR-40                       | T9               | `modelTabs`                                                                                                                        |
| AC-23                | FR-41, FR-42, NFR-9         | T8, T10, T11     | `modelSpace`, B8                                                                                                                   |
| AC-24                | FR-43, FR-71, NFR-9         | T7, T11          | `modelCleanup`, R11, B8                                                                                                            |
| AC-25                | FR-31, FR-44, FR-56         | T4, T6, T8, T10  | `modelRepository`, `modelOperations`, `modelStore`, B7                                                                             |
| AC-26                | FR-45                       | T11              | `modelSpace`                                                                                                                       |
| AC-27                | FR-47                       | T11              | `modelSpace`, B2                                                                                                                   |
| AC-28                | FR-48, FR-56                | T4, T6           | `backupModels`, `modelOperations`                                                                                                  |
| AC-29                | FR-49                       | T4, T8           | `modelRepository`, `modelStore`                                                                                                    |
| AC-30                | FR-50                       | T2, T8, T9       | `modelCatalog`, `modelStore`, `modelTabs`                                                                                          |
| AC-31                | FR-51, FR-52, FR-53         | T10              | B1, B6, screenshots                                                                                                                |
| AC-32                | FR-54, NFR-5                | T6, T10, T13     | B2, measurement                                                                                                                    |
| AC-33                | FR-31, NFR-1                | T8, T10          | B10, measurement                                                                                                                   |
| AC-34                | NFR-1 to NFR-7, NFR-15      | T1, T13          | Measurements of §4                                                                                                                 |
| AC-35                | NFR-10, NFR-11              | T10, T12         | B9, screenshots                                                                                                                    |
| AC-36                | NFR-13, NFR-14              | T1, T12          | File sizes and requests of the tests, B2 to B5, B7, B16 in Chromium and Firefox, separate reports for Playwright WebKit and Safari |
| AC-37                | FR-55, FR-56, FR-58         | T4, T6, T9       | R1, B14                                                                                                                            |
| AC-38                | FR-57                       | T4, T6           | R2                                                                                                                                 |
| AC-39                | FR-59                       | T6               | R3                                                                                                                                 |
| AC-40                | FR-28, FR-59                | T3, T6           | R4, B16                                                                                                                            |
| AC-41                | FR-46, FR-56, FR-59         | T6, T11          | R5                                                                                                                                 |
| AC-42                | FR-32, FR-60                | T3, T6           | R6, R7                                                                                                                             |
| AC-43                | FR-32, FR-61                | T4, T6           | `modelRepository`, R7, B18                                                                                                         |
| AC-44                | FR-62, FR-63                | T6, T7           | `modelAccess`, R8                                                                                                                  |
| AC-45                | FR-14, FR-55, FR-71         | T6, T7, T9       | R10                                                                                                                                |
| AC-46                | FR-70, FR-71                | T6, T7           | R11                                                                                                                                |
| AC-47                | FR-64, FR-65                | T2, T3           | `modelApproval`, `modelCatalog`, `storeFile`                                                                                       |
| AC-48                | FR-67, FR-73                | T4, T7, T8       | `modelStore`, `modelEngine`, R15, R18                                                                                              |
| AC-49                | FR-72                       | T4               | `modelRowsOldBuild`, R14                                                                                                           |
| AC-50                | FR-35, FR-37, FR-73         | T9               | R13, B17                                                                                                                           |
| AC-51                | FR-29, FR-46, FR-74         | T6, T11          | `notesFirst`, R9, R16, R17                                                                                                         |
| AC-52                | FR-21, FR-69, NFR-16        | T5, T8, T10, T12 | `modelState`, `modelStore`, B1, B15                                                                                                |
| AC-53                | FR-73, FR-75                | T7, T9           | `modelEngine`, R18                                                                                                                 |
| AC-54                | FR-73, FR-75                | T7               | `modelEngine`, R19, R20                                                                                                            |
| AC-55                | FR-76                       | T11              | `notesFirst`, R21                                                                                                                  |
| AC-56                | FR-74                       | T11              | `notesFirst`, R21                                                                                                                  |
| AC-57                | FR-74, FR-77                | T6, T11          | `notesFirst`, R22                                                                                                                  |

`Names` stand for the test files in §3, B for browser cases (T12) and R for race tests (§5).

**Verification commands,** always one at a time:

| Level                                        | Command                                | When                             |
| -------------------------------------------- | -------------------------------------- | -------------------------------- |
| Unit and integration, this feature           | `npx vitest run recognition backup`    | In each task                     |
| All unit and integration tests, lint, format | `npm run check`                        | Before each commit               |
| Production build                             | `npm run build`                        | Before each commit               |
| Browser                                      | The commands in T12, at most 2 workers | T12, and after interface changes |
| Measurements                                 | `scripts/model-storage-check`          | T1 and T13, on an idle computer  |

Unit and integration tests use a fake cache and fake locks. They cannot prove how browsers store files. Only the browser cases and the measurements do that.

## 7. Completion

Three records, in this order. None waits for a later one.

### 7.1 Implementation complete (before the merge)

- [ ] T1 to T14 are done, and every acceptance criterion passes. An exception needs the owner's written acceptance.
- [ ] K1 to K6 have regression tests that failed before the fix. K7 and K8 are corrected.
- [ ] The database version, coordination version, notes and backups are unchanged.
- [ ] Every measured run meets NFR-1 to NFR-6 in the production build.
- [ ] The normal production build passes B1 and B10. No model is approved and `supportedRuntimes` is empty.
- [ ] Untested browsers and devices are listed as not tested. No document calls Safari supported because of a Playwright WebKit result.
- [ ] `npm run check`, `npm run build` and the browser cases pass, with exact counts reported.
- [ ] The changes were reviewed as a maintainer, using the list in `AGENTS.md`. Servers, browsers and test profiles are gone.

Then the last commit of the branch checks F004 in `docs/tasks.md` with the note "implementation complete, merge pending", and adds the results to `docs/verification.md`. **F004 stays unchecked until this point.**

### 7.2 Release approval (pull request)

1. After the owner approves, commit and push `feat/004-model-management-and-integrity`, and open a pull request to `main`. Keep the pre-commit hook on.
2. Check CI with `gh run list` and `gh run view`. If it fails, F004 is unchecked again until the fix passes 7.1 for the affected parts. CI is Linux, so check the case of file names.
3. The owner reviews and decides about the merge. This approves the code, **not a model**. Each model needs its own review with `docs/model-approval.md`.

### 7.3 After the merge

- [ ] CI on `main` passes, and `main` contains the merge commit.
- [ ] The record in the specification and `docs/tasks.md` names the pull request and merge commit. This is a small documentation change, as for F001 to F003.

If CI on `main` fails, it is fixed or the merge is reverted before other work starts. In case of a revert, F004 is unchecked.

# F004: Model Management and Integrity — Specification

Status: **Revision 3. Approved by the project owner on 2026-12-29 and ready for T1. Nothing in this specification is implemented.**
Backlog entry: [docs/tasks.md](../../docs/tasks.md) (F004, unchecked). Companion documents:
[design.md](design.md) (how) and [implementation-plan.md](implementation-plan.md) (task order and tests).

FR, NFR, AC, E, K, S and Q numbers belong to F004. References to the multi-tab feature are written "F001".
Existing numbers keep their subject; changed texts are listed below. Revision 2 added items from FR-55, NFR-15, AC-37, E23 and Q6, revision 3 from FR-75, AC-53 and E34.

**Units.** 1 MiB = 1,048,576 bytes. 1 MB = 1,000,000 bytes and 1 kB = 1,000 bytes. Limits and the published sizes of models use MB or kB. Test
files, measurements and the warning for remaining storage use MiB. The app's own size display divides by 1,048,576 and writes
"MB". F004 keeps that display, so all sizes in Settings agree. Texts quoted from the interface, and its sketches, follow the display.

### Changes in revision 3

| Correction               | What changed                                                                                                                                                                                    | Where                                                                     |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1. Engine validity       | An engine is bound to one exact installation. A running recognition finishes. Afterwards an outdated engine is released before the next one. Results of a revoked or damaged model are not used | FR-39, FR-73, FR-75, [design §10](design.md#10-use-by-an-engine)          |
| 2. Storage pressure      | No promise that the recovery journal can save. Behaviour when both writes fail. Retries use the checked save of F001. A Web Lock replaces a lost message                                        | FR-74, FR-76, FR-77, [design §8](design.md#8-space)                       |
| 3. Operation consistency | Repair at the same revision restores missing files. The work lock orders management operations, not engines. One cancellation limit, with the 2 s rule only for a worker that does not answer   | FR-14, FR-56, NFR-4, [design §6](design.md#6-operations-and-several-tabs) |
| 4. Units, compatibility  | One rule for MB and MiB. Playwright WebKit is not Safari, and Safari is not claimed until it was checked. No limit changed                                                                      | NFR-3, NFR-14, AC-36                                                      |
| 5. Decisions             | Q6 to Q9 are decided                                                                                                                                                                            | §10                                                                       |

### Changes in revision 2

| Finding                     | Correction                                                                                                                                                                                                                          | Where                                                                |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 1. Concurrent operations    | Every operation has its own ID and a stored row. The commit works only while that row exists, so removing or cancelling always wins or loses completely. Lock order and proof against deadlock                                      | FR-55 to FR-59, [design §6](design.md#6-operations-and-several-tabs) |
| 2. Integrity, shared files  | **Fault in revision 1 found:** writing again under the same key can destroy a valid file in Firefox. Every write now has its own name. Every file is hashed from storage before installation. Damage and repair apply to all models | FR-25, FR-28, FR-32, FR-60 to FR-63                                  |
| 3. Download security        | Redirects are refused by default. The text no longer claims that a request can be prevented by checking its response. Exact origins, CORS, manifest rules. Licence withdrawal and security revocation are separate                  | FR-15, FR-64 to FR-67                                                |
| 4. States                   | Four separate states. An installed version stays usable and active during an update                                                                                                                                                 | FR-20, FR-21, FR-68, FR-69                                           |
| 5. Retry and clean-up       | A failed operation protects its files in its stored row, so no tab can delete them                                                                                                                                                  | FR-18, FR-43, FR-70, FR-71                                           |
| 6. Several tabs, old builds | New rows use names that older builds never touch (tested). Clear promise with and without BroadcastChannel                                                                                                                          | FR-35, FR-72, FR-73                                                  |
| 7. Storage pressure         | Estimates only warn. Space is checked again before the download begins. A failing note save stops the download                                                                                                                      | FR-45, FR-46, FR-74                                                  |
| 8. Performance              | Method, units, baselines and three runs per browser. No limit was relaxed                                                                                                                                                           | NFR-3, NFR-15, [plan §4](implementation-plan.md#4-measurements)      |
| 9. Testing                  | Tests for each new case, and a separate test build                                                                                                                                                                                  | AC-37 to AC-52, NFR-16                                               |
| 10. Completion              | Three separate records: implementation, release approval, after the merge                                                                                                                                                           | [plan §7](implementation-plan.md#7-completion)                       |

## 1. Summary

F004 lets a person download, check, repair and remove optional recognition model files. It does not recognise
handwriting; that is F005. No model is bundled, and none is downloaded without a click.

**No current candidate can be approved** (§2.5). F004 is completed with small, repeatable test models. After it ships,
people see the same five models, still unavailable, until one is approved.

## 2. Audit of the current implementation

Checked on 2026-12-29 at `306d3a4` (`origin/main`). "Confirmed" means the current code was run and showed the
fault, unless another method is named.

### 2.1 Implemented

| Part                       | What it does today                                                                                                                                 | Where                                               |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Catalog                    | Five candidates with size, reported CER, access, licence note and source. `download` is `null` for all                                             | `src/features/recognition/models/modelCatalog.ts`   |
| Approval gate              | `isInstallable` needs `access: 'approved'`, a `download` and a well-formed SHA-256                                                                 | Same file                                           |
| Compatibility              | Checks WebAssembly, workers and reported device memory                                                                                             | `models/modelState.ts`                              |
| Model store                | Installed records, active choice (`localStorage`), progress, cancel, retry, remove                                                                 | `models/modelStore.ts`                              |
| Interface                  | Settings › Recognition models. Also opened from the command palette                                                                                | `models/ModelManager.vue`                           |
| Metadata store             | `models` store, key `id`, no indexes, since schema v2. The current schema is v5                                                                    | `src/storage/db.ts`                                 |
| Preview mode               | Off by default. Simulates a transfer, labelled "Simulated"                                                                                         | `modelStore.ts`, setting `allowSimulation`          |
| Recognition infrastructure | One engine at a time, released after 60 s idle. The worker prepares a line image and answers `no-model`                                            | `recognitionService.ts`, `recognition.worker.ts`    |
| Storage helpers            | Usage estimate and a request for persistent storage, shown in Settings › Storage and backup                                                        | `src/storage/storageQuota.ts`, `StorageSection.vue` |
| Safe writes                | `guardedWrite` refuses writes after the library was replaced. Model writes already use it                                                          | `src/storage/guardedWrite.ts`                       |
| Full storage               | A failed note save stays in memory, is copied to the recovery journal if that can be written, and is shown as "Browser storage is full" with Retry | `src/features/documents/documentStore.ts`           |
| Multi-tab safeguards       | BroadcastChannel messages, Web Locks for open tabs, database generation                                                                            | `src/features/documents/coordination/`              |
| Backup                     | Holds items, documents and versions only. Models are not included, and restoring does not touch `models`                                           | `src/features/export/backup/`                       |
| Offline cache              | Workbox precaches the app shell and ignores `**/models/**`                                                                                         | `vite.config.ts`                                    |
| Tests                      | 6 unit tests for the catalog and states. One browser test checks "Licence restricted" five times. None for `modelStore`                            | `tests/unit/recognition`, `workspace.spec.ts`       |

### 2.2 Missing

- Any real download. An approved model fails with "Verified model downloads are not enabled in this build."
- Storage for binaries, SHA-256 checks, size checks, integrity checks after installation and repair.
- Models with several files. `download` holds one URL and one hash, but TrOCR needs an encoder, a decoder and a tokenizer.
- Checks of the download address, redirects and the consistency of catalog entries. Withdrawing or revoking a model.
- Coordination of model work between tabs, detection of missing files and clean-up of leftovers.
- A space check before downloading, versions and updates.
- The dataset behind a CER, and any separation of published results from our own measurements.

### 2.3 Confirmed defects

| ID  | Defect                                                                                                                                                                                                                   | Effect                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| K1  | Turning native recognition off is not remembered. `deactivate()` clears the stored choice, and an empty choice means "native on" after a reload                                                                          | It turns itself on again                                                               |
| K2  | A simulated model stays installed and active after preview mode is turned off                                                                                                                                            | Smart Pen picks it instead of native recognition and always fails                      |
| K3  | A model removed in one tab stays installed and active in other open tabs                                                                                                                                                 | Wrong state until reload                                                               |
| K4  | One failed read of the `models` store erases the stored active choice, and the store does not try again until reload                                                                                                     | The choice is lost after a temporary error                                             |
| K5  | When deleting a record fails, no message appears, but the model was already deactivated                                                                                                                                  | A half-finished removal without an explanation                                         |
| K6  | Sizes from sources that count 1 MB as 1,000,000 bytes are multiplied by 1,048,576                                                                                                                                        | TrOCR Small is shown as 66,689,434 bytes; its two files are 63,610,555 (4.8% too much) |
| K7  | The size of TrOCR Small leaves out its 4.5 MB tokenizer. The 338.1 MB of TrOCR Base does not match its encoder and decoder, which are 337.7 MB (compared with the file list of the source)                               | The person would download more than is shown                                           |
| K8  | The TrOCR licence note mentions only the quantized export. The published CER is on the IAM dataset, and the weights were fine-tuned on it; another catalog source describes IAM as non-commercial (read in both sources) | The note understates the open question                                                 |

### 2.4 Suspected, not confirmed

| ID  | Suspicion                                                                                                                                                                       | How it will be settled                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| S1  | Two overlapping `init()` calls (Settings and Smart Pen) both run, because `ready` is set only at the end. The slower one could overwrite newer state                            | Test in T8                                                          |
| S2  | The shared progress bar turns an unknown value into 0%, so "unknown size" would look like "no progress"                                                                         | Not reachable today. The new interface never passes unknown (FR-24) |
| S3  | A memory limit derived only from file size blocks devices that could run the model                                                                                              | Needs F005 measurements. Until then it is a warning (FR-11)         |
| S4  | A full storage can reach the app as a different error with the quota error inside it. `documentStore` looks only at the outer name                                              | Test in T11. Decides where FR-74 listens                            |
| S5  | The notice "Recovery storage is unavailable" is set after a failed journal write and never cleared (read in the code, not run). After a later successful save it would be wrong | Test in T11. FR-76 needs it cleared                                 |

### 2.5 Licence position of the candidates

This is a reading of published statements, not legal advice.

| Candidate              | Statement found                                                                                                                                      | Result        |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| CRNN Lite, BiLSTM (×2) | [The project](https://github.com/Smaail0/handwriting-reader) says its weights allow non-commercial research only, because of IAM                     | Research only |
| TrOCR Small INT8       | [The export](https://huggingface.co/Xenova/trocr-small-handwritten) says MIT. The original Microsoft model card has no licence field. Trained on IAM | Needs review  |
| TrOCR Base INT8        | [The export](https://huggingface.co/Xenova/trocr-base-handwritten) has no licence field. The original Microsoft model card says MIT. Trained on IAM  | Needs review  |

## 3. Scope

**In scope:** the catalog contract, approval, withdrawal and revocation rules; download, verification, installation, update, repair and
removal of model files; consistency between tabs; storage display and clean-up; the model interface; the way an engine
gets verified files; fixing K1 to K8.

**Out of scope:** recognition algorithms and inference (F005); training or fine-tuning; cloud recognition; local LLM
writing help; handwriting fonts; automatic downloads; languages other than English; F020 and other unfinished
features; unrelated performance work; approving a model; choosing a host.

**Dependencies:** no unfinished feature. It uses F001 (merged). F005 depends on this feature. F008 must keep
model files out of the precache.

## 4. User stories

- **US-1.** As a writer, I see what a model costs in download and storage, how accurate it is said to be and under which licence, before I decide.
- **US-2.** As a writer, I download a model, keep writing meanwhile, and can stop at any time.
- **US-3.** As a writer on an unreliable connection, I get a clear reason and a retry when a download fails.
- **US-4.** As a writer, I am never given a model known to be damaged or unsafe, and downloading a model does not put my notes at risk without a clear warning.
- **US-5.** As a writer with several tabs, I see the same state in all of them and never download twice.
- **US-6.** As a writer short of space, I see what models use and can remove them.
- **US-7.** As a maintainer, I can approve a model only with complete evidence, a mistake is caught by tests, and I can stop the use of an unsafe model.

## 5. Functional requirements

Words used below: an **operation** is one install, update, repair, check or clean-up. A **stored file** is one entry in the browser's
model cache. A **record** describes one installed model. The **commit** is the one database transaction that makes a result count.

### Catalog and approval

- **FR-1.** Every entry has a stable ID, name, description, recognition method, languages, runtime requirement, estimated runtime memory (or "not measured"), accuracy reports, licence information and an approval status.
- **FR-2.** A downloadable entry has a release: version, increasing revision number, total size, permitted origins, and for each file its name, role, format, address, exact size in bytes and SHA-256.
- **FR-3.** Approval is `research-only`, `needs-review`, `approved` or `withdrawn`. Only a person changing the catalog can approve; no code does.
- **FR-4.** An approved entry without a complete release, a licence that permits redistribution, a review date and a link to the review evidence is invalid. A test fails for it, and the app refuses to download it.
- **FR-5.** The five current candidates keep their status.
- **FR-6.** Each accuracy report names the metric, value, dataset, source and what was measured (the exact file or the original model), and whether it is published or measured by Paperleaf.
- **FR-7.** The interface shows published and own results separately, does not sort or badge models by CER, and explains why values may not be comparable.
- **FR-8.** Only English models are offered.
- **FR-64.** The whole release is checked before any request. File names are unique and plain. Sizes are positive whole numbers. The total equals their sum and is at most 512 MB. Formats match file names. At least one file holds weights. The same hash always has the same size. A published revision never changes its files; any change needs a higher revision.
- **FR-65.** Expected checksums come only from the catalog in the app. A reviewer calculates them from the reviewed files, compares them with the publisher's where these exist, and records both. Values sent with a download are never used as the expected value.
- **FR-66.** **Licence withdrawal** stops new downloads, updates and repairs. An installed copy stays usable, with a note.
- **FR-67.** **Security revocation** names a model and the highest affected revision. Before any model is used or listed, the app stores the block, deletes the record and ends its operations. The model is not usable in any tab from then on, its files are cleaned up, and the person is told why. An older app build with F004 obeys the stored block. A higher revision can be installed.

### Compatibility

- **FR-9.** Model storage needs the Cache API, Web Locks, module workers, streams and a secure page. If one is missing, the interface says so and offers no download.
- **FR-10.** A model whose runtime is not part of the app, or whose required browser feature is missing, is "Incompatible" and cannot be downloaded.
- **FR-11.** Too little reported memory gives a warning before the download, not a block, until F005 has measured it.

### Download

- **FR-12.** A download starts only after a click on that model. The person first sees the size, the licence and the host it comes from.
- **FR-13.** Files are streamed to storage and later hashed in pieces, in a worker. No whole file is held in memory.
- **FR-14.** At most one management operation (install, update, repair, check or clean-up) works per browser profile, across all tabs. Others wait and are shown as queued. Cancelling, removing, opening a model and recognition do not wait for it.
- **FR-15.** Requests use HTTPS, go only to the exact origins listed in the release or to the app's own origin, need a readable CORS response, and send no credentials, no referrer and no custom header. They skip the browser's HTTP cache. Redirects are refused, unless the approved release permits them and lists each accepted final origin.
- **FR-16.** A download stops when the response status is not 200, when the announced size is larger than expected, or when more bytes arrive than expected.
- **FR-17.** Cancelling works while queued, downloading and checking. A cancelled operation never installs anything.
- **FR-18.** Retry downloads the failed file again from its beginning. Files that the failed operation completed are kept for it (FR-70) and checked again instead of downloaded. Nothing is resumed inside a file or after the tab was closed.
- **FR-19.** There is no automatic retry. After 30 s without data, the interface says it is waiting for the network and leaves Cancel available.

### States and progress

- **FR-20.** The interface shows one main state per model: not installed, approval required, queued, downloading, verifying, installing, ready, cancelling, failed, corrupted, missing or incompatible. It is worked out from the four separate states of FR-68.
- **FR-21.** A model is **usable** when a version is installed, its files are not known to be damaged, missing or in doubt, it is not revoked, and the app contains its runtime. Only a usable model can be active. A running or failed operation does not change this.
- **FR-22.** Every failure has a code and a message that says what happened and what to do.
- **FR-23.** While downloading, the interface shows received bytes, total and percentage of the files this operation downloads. While checking, it shows checked bytes separately. Received bytes are never called stored or installed.
- **FR-24.** Progress shows only real bytes. It never moves by itself. Stages without a measurable part have text and no percentage.
- **FR-68.** Four things are kept apart: which version is installed; the current operation; the integrity of the installed files (good, in doubt, damaged, missing); and the runtime (inactive, loading, active, releasing).
- **FR-69.** During an update and after a failed one, the interface also shows the installed version and that it stays usable. The installed version can stay active.

### Integrity and installation

- **FR-25.** Before a commit, every file of the model is read completely from storage and must have the exact size and SHA-256 of the approved catalog. This includes files that are reused.
- **FR-26.** A record is the only proof of an installation. A stored file is never trusted because of its name, key or size.
- **FR-27.** The commit writes the record and ends the operation in one transaction. An error or crash before it leaves the earlier installation unchanged.
- **FR-28.** A file that several installed models need is stored once, under its SHA-256 and a unique name. Each write uses a new name, and an existing stored file is never written again.
- **FR-29.** An update is stored next to the installed version and replaces it only at the commit. If it fails, the installed version is unchanged.
- **FR-30.** An older app build never replaces a newer installed revision.
- **FR-31.** The hash is checked again when the person chooses "Check files" and when an engine cannot load the model. It is never checked at startup. Opening the model list checks only that files exist. Giving files to an engine checks the record, and the exact size while reading.
- **FR-32.** When a stored file turns out damaged, one transaction marks every model that uses it. None of them is usable until repaired. "Repair" downloads only damaged or missing files.
- **FR-33.** An engine gets files only through one function, which refuses models that are not usable and protects the files from deletion while in use.
- **FR-34.** Only ONNX, JSON and plain text files are accepted. A model file is never executed as a script, imported as a module or inserted into the page.
- **FR-60.** A reused file must pass FR-25. This applies to files kept for a retry and files of other models. Files left by interrupted operations are not kept for reuse. If a file of an installed model fails, FR-32 applies and a new copy is downloaded.
- **FR-61.** After a verified repair, one transaction gives the new file to every model that uses the damaged or missing one. A model with another damaged file stays unusable.
- **FR-62.** During a repair and after a failed one, the damage mark stays. The damaged file is never given to an engine.
- **FR-63.** After a load failure, the model is "in doubt" and not usable until a full check passes. If a check cannot finish, the earlier state stays and the person is told.

### Operations

- **FR-55.** Each operation has a unique ID, stored with its model, kind, target revision and the installation it started from. A model has at most one operation at a time.
- **FR-56.** The commit succeeds only if, in the same transaction, the operation still exists with the same ID, the model still has the installation the operation started from, the target revision is not blocked, and the library was not replaced. An install needs that no version is installed. An update needs a higher revision than the installed one. **A repair needs the same revision with the same files** and restores damaged or missing files, also when all of them are missing.
- **FR-57.** Cancelling deletes the stored operation. If that happens before the commit, nothing is installed. If the commit was first, the model is installed and the person is told that it finished before it could be cancelled.
- **FR-58.** Removing deletes the record and the model's operation in one transaction, whatever that operation is doing. A removed model returns only after a new click on Download.
- **FR-59.** Messages from a worker count only for the current operation of that worker. After cancelling, failing or finishing, they are ignored. A queued operation checks catalog, installation, blocks and space again when its turn comes.

### Several tabs

- **FR-35.** With BroadcastChannel, other visible tabs show installs, removals, failed checks and progress within 1 s without a reload. Without it, they show the stored state when they get focus or when an operation they already know ends, and no progress. In both cases stored data decides, never a message.
- **FR-36.** Starting a model that another tab is downloading does not start a second download.
- **FR-37.** Cancelling is possible from any tab. If the message is lost, the operation still cannot install anything.
- **FR-38.** If the downloading tab closes or crashes, other tabs notice, show the stored state and can start again.
- **FR-39.** Removing or updating a model succeeds while another tab uses it. That tab keeps its open files until its running recognition has ended and it has released the engine (FR-75).
- **FR-40.** Model messages never cause other tabs, including older builds, to check documents again.
- **FR-72.** Builds from before F004 can neither change nor delete the new rows, and the new rows do not break their model list. Their preview rows never affect an installed model. A build with F004 that finds a row in a newer format leaves it alone and says that a newer version of Paperleaf manages it.
- **FR-73.** An engine is valid only for the exact installation it opened: the same installation ID, revision and stored files, not damaged or in doubt, not blocked. The model ID alone is not enough. Before each recognition, and before a result is used, this is read from the database. If it cannot be read, the engine counts as not valid.
- **FR-75.** A running recognition is not interrupted by an update, removal, repair, reinstallation or revocation. When it ends:
  - after an **update, removal or reinstallation**, its result may be used;
  - after a **revocation**, when its files were found **damaged or are in doubt**, when one of them was **replaced by a repair**, or when the state cannot be read, its result is not used, the ink stays, and the person is told;
  - in every case the outdated engine is released before another recognition starts. The next one opens the version installed then, or uses native recognition as today.

### Storage management

- **FR-41.** The interface lists installed models with version, size and last check, and shows the total. Shared files count once.
- **FR-42.** A person can remove one model after confirming, also during its update. Notes are not affected.
- **FR-43.** Older versions and leftovers are cleaned up after a download, removal or update, when an engine lets go, and when the model list opens. "Clean up" does the same by hand.
- **FR-44.** A model whose files disappeared is shown as missing. "Download again" is a repair at the installed revision. If the app offers only a higher revision, an update is offered instead.
- **FR-45.** Browser estimates are advisory. The needed space is the total of files that must be downloaded, because the installed version and kept files stay meanwhile. If the estimate is too low, the person is warned and may continue. If less than 256 MiB (268,435,456 bytes, shown as "256 MB") would remain, the person is warned. If the browser gives no estimate, the interface says so.
- **FR-46.** The estimate is read again when the operation's turn comes. If it has become too low and the person has not accepted that, the operation ends before any request. If storage fills up, the operation fails, keeps nothing and starts deleting its files.
- **FR-47.** The install confirmation mentions persistent storage if it is not granted, and links to the existing request. F004 never asks for it by itself.
- **FR-70.** Only a failed operation keeps files, and only complete ones that passed FR-25. They are kept while its tab is open, until retry succeeds, the person cancels, dismisses or removes, or storage fills up. Its stored row protects them from clean-up in every tab. A retry in any tab takes them over.
- **FR-71.** Clean-up never deletes files of a running or committing operation, an installed model, an engine in use or a failed operation that may keep them. It reports what it deleted, what is still in use, what is kept for a retry and what could not be deleted. It does not promise when the browser frees the disk space.
- **FR-74.** If saving notes fails because storage is full, a running model operation stops, keeps nothing and starts deleting its files, also when it runs in another tab. No new one starts while a tab still needs the space. When the operation has ended, the failed saves are tried once more through the same checked save as the existing Retry button. A newer version from another tab therefore still leads to the conflict notice of F001 and is never overwritten.
- **FR-76.** The recovery journal is an attempt, not a guarantee, because it needs browser storage as well. If the save and the journal both fail, the unsaved content stays in the memory of its tab. The app says that the changes exist only in this tab and that it should stay open, offers Retry, and lets the person keep editing, copy or export. Closing the page asks first, where the browser allows it. The notice disappears when everything is saved. If the tab ends before that, these changes are lost.
- **FR-77.** The need for space does not depend on a message. The tab with the failed save also holds a signal that other tabs can see without using storage. An operation looks for it before it starts, before and after each file and before the commit. Between these points, only the message stops it.

### Backup, preview mode and earlier data

- **FR-48.** Backups contain neither model files nor model rows. Restoring, merging or replacing the library leaves installed models unchanged.
- **FR-49.** Rows from the old preview mode are deleted when models are first read. From then on, the preview lives only in memory and never makes a model selectable for Smart Pen.
- **FR-50.** K1 to K8 are fixed, each behaviour with a regression test.

### Interface

- **FR-51.** Installed models are listed before available ones. Native recognition stays first.
- **FR-52.** Details (files, licence, accuracy, source, checksum) open per model without moving its actions.
- **FR-53.** Offline, the list and installed models remain visible, downloads are disabled with a reason, and a running download fails with a network message.
- **FR-54.** The person can close Settings and edit during a download. When it ends, a notification appears in the tab that started it.

## 6. Non-functional requirements

These limits are mandatory. A limit changes only with the owner's explicit approval. How they are measured is in
[plan §4](implementation-plan.md#4-measurements).

- **NFR-1.** Startup: no model storage access, request, worker or lock when the app starts or during ordinary editing. The initial script and style files grow by at most 0.5 kB gzip.
- **NFR-2.** Settings and worker code: at most 8 kB gzip more in the settings chunk and at most 6 kB gzip for the download worker.
- **NFR-3.** Memory: the complete pipeline of download, check and commit adds at most 100 MB (95.4 MiB) to the browser's private memory compared with the idle app. A 338 MiB model adds at most 30 MB (28.6 MiB) more than a 64 MiB model.
- **NFR-4.** Cancelling: the interface reacts within 100 ms and the transfer stops within 500 ms. Every measured run must meet both. Separately, a worker that has not answered after 2 s is ended. This is a safety net for a broken worker, not a second limit: a measured run that needs it has failed.
- **NFR-5.** Editing: during an operation, no main-thread task of 50 ms or more comes from model code. Progress reaches the interface at most 4 times and other tabs at most 2 times per second.
- **NFR-6.** Storage: installed files use at most 10% more disk than their size. An installation needs no second full copy. An update or repair needs only its new files in addition.
- **NFR-7.** Checking installed files: measured and reported, with no limit until baselines exist on slower devices.
- **NFR-8.** Privacy: a request contains nothing about the person's documents, settings or library.
- **NFR-9.** Data safety: no model operation writes to a store other than `models`, or deletes anything outside its own cache.
- **NFR-10.** Accessibility: every action works by keyboard and has a name that includes the model. State is never shown by colour alone. Stage changes are announced; percentages are not announced continuously.
- **NFR-11.** Layout: state changes do not move other models' actions. Works from 320 px width, in light and dark appearance and with reduced motion.
- **NFR-12.** No polling. Updates come from messages, locks and events.
- **NFR-13.** Automated tests use generated files under 5 MB and no external network. The large files of NFR-15 are generated for measurements, run by hand, and are not part of the tests or CI.
- **NFR-14.** Compatibility: designed for Chrome and Edge, Firefox, and Safari 15.4 or newer, based on their documented features. A browser is called verified only after the storage cases ran in it. Playwright WebKit is reported under its own name and never as Safari. Until a real Safari was checked, documents say "Safari: not tested". Browsers without the needed features get the message of FR-9.
- **NFR-15.** Measurements use 64 MiB and 338 MiB files, at least three runs per file and browser (Chromium and Firefox, and Safari if a Mac is available), a production build, the same computer and a normal browser profile. Every run must meet the limits, not only the average.
- **NFR-16.** Production builds contain no test catalog, no test address and no switch that approves a model or adds a runtime. Browser tests use a separate build, and the normal production build is checked on its own.

## 7. Guarantees and limits

- **Damage after installation.** A file that changes on disk but keeps its size is not noticed when an engine opens it. It is found when the engine cannot load it or the person checks the files. Until then recognition could give wrong text or fail. It cannot change notes, and Smart Pen always asks before replacing ink. [Design §5.3](design.md#53-when-files-are-checked) explains the cost of closing this gap.
- **Redirects and requests.** With redirects refused, no request goes to an unlisted origin. If an approved release permits redirects, the browser contacts the next address before the app can see it. The app can then only reject the response.
- **Revocation** reaches a device with an app update, because there is no server that the app asks. A device that never updates is not reached.
- **Checksums** protect against damaged and exchanged files. They do not prove that a model is good, and cannot protect against someone who can change the app itself.
- **Cache Storage is not a backup.** A browser can remove all data of a site when space is low, and Safari can remove it after seven days of browser use without a visit. This usually removes notes too, so the existing advice to keep backups stays.
- **Estimates cannot prove there is space.** Chromium reports the usage plus exactly 10 GiB (measured), whatever is free. A write can still fail.
- **A result from a damaged file** can still be used in one case: the damage is found and the model is then updated, removed or installed again, all during the same recognition. The row that recorded the damage is gone by then.
- **Notes and a full storage.** Neither the save nor the recovery journal is certain when storage is full. Until one of them succeeds, unsaved changes exist only in the open tab, and a crash loses them (FR-76). If a message between tabs is lost, a download in another tab stops at the end of its current file, or when its own write fails, instead of at once. Files kept after a failed operation in another tab are then released only when that tab gets focus.
- **Private windows** can keep model files in memory. A 338 MiB file could not be stored in a private Chromium window (measured).

## 8. Edge cases and failure behaviour

| ID  | Situation                                                                                            | Behaviour                                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| E1  | The network fails during a download                                                                  | Failed (`network`). Complete files kept for retry, the partial one discarded                                                                  |
| E2  | The tab or browser closes, or the app crashes                                                        | The operation counts as abandoned. Its files are deleted at the next clean-up. An installed version is unchanged                              |
| E3  | Firefox keeps a truncated file after the tab closed                                                  | It has a name that no record uses. Deleted at the next clean-up                                                                               |
| E4  | Storage fills up during an installation or update                                                    | Failed (`storage-full`). Nothing kept. The installed version is unchanged                                                                     |
| E5  | The hash differs, or the size is too small or too large                                              | Failed (`mismatch` or `size`). That file is deleted                                                                                           |
| E6  | The server redirects                                                                                 | Refused (`source`). If the release permits redirects, an unlisted final origin is rejected before its content is read                         |
| E7  | The server answers 404, 500, or a login page with status 200                                         | Failed (`server`), or `size` / `mismatch` for the page                                                                                        |
| E8  | An update fails                                                                                      | The installed version stays usable and active. The message belongs to the update                                                              |
| E9  | Two tabs start the same model                                                                        | The second joins the existing operation                                                                                                       |
| E10 | Two builds with different catalogs                                                                   | The higher revision wins. The older build shows "Installed by a newer version of Paperleaf"                                                   |
| E11 | A model is removed during use in another tab                                                         | The record disappears at once. A running recognition may finish. Then the engine is released, and the files are deleted                       |
| E12 | A model is removed while another downloads                                                           | The record disappears at once. Files are deleted when the download ends, and the interface says so                                            |
| E13 | The person removes the only active model                                                             | It is deactivated in every tab. Smart Pen uses native recognition if it is on                                                                 |
| E14 | The library is replaced from a backup during a download                                              | The commit is refused. Failed (`library-replaced`). Start again after reload                                                                  |
| E15 | The browser removed the model files but not the records                                              | Missing. "Download again" repairs the same revision                                                                                           |
| E16 | A file changed on disk but kept its size                                                             | See §7. When found: corrupted, Repair                                                                                                         |
| E17 | The catalog no longer has an installed model                                                         | Shown as "No longer offered", usable if its runtime exists, removable                                                                         |
| E18 | IndexedDB cannot be read                                                                             | The list says models cannot be read and offers Try again. The active choice is kept. Nothing is deleted                                       |
| E19 | The worker cannot start or crashes                                                                   | Failed (`internal`). Retry starts a new worker                                                                                                |
| E20 | Cancel and commit at almost the same time                                                            | The database runs one first. Either nothing is installed, or it is and the person is told                                                     |
| E21 | A private window                                                                                     | Allowed, with the normal errors. Large models can fail as `storage-full` or `storage`                                                         |
| E22 | The computer sleeps during a download                                                                | The connection usually fails: E1. Otherwise it continues                                                                                      |
| E23 | A model is removed during its own update or repair                                                   | Record and operation are deleted together. The later commit fails, and the model does not come back                                           |
| E24 | A worker answers after cancelling                                                                    | Ignored. A file it still completes has an unused name and is cleaned up later                                                                 |
| E25 | The worker is ended while writing                                                                    | Only its own new file can be affected                                                                                                         |
| E26 | A check finishes after the model was removed or repaired                                             | Its result is dropped, because its operation or file is no longer in the records                                                              |
| E27 | A shared file is damaged                                                                             | All models that use it become corrupted together, and one repair restores them all, except those with other damage                            |
| E28 | A repair fails                                                                                       | The models stay corrupted and unusable. Retry or Remove                                                                                       |
| E29 | A tab with the lock is frozen by the browser                                                         | Other operations show "Waiting for another tab". Installed models stay usable. The lock is never taken by force. Closing that tab releases it |
| E30 | A model is revoked while in use                                                                      | A running recognition ends, its result is not used, and the engine is released. Files are deleted after that                                  |
| E31 | An older build simulates or deletes the same model                                                   | It only touches its own row. The installed model is unchanged                                                                                 |
| E32 | Clean-up cannot delete a file                                                                        | Reported as not deleted. Tried again at the next clean-up                                                                                     |
| E33 | Saving a note fails because storage is full during a download                                        | The download stops, its files are deleted and the save is tried again. If it fails again, the existing message stays                          |
| E34 | The journal cannot be written either                                                                 | The content stays in memory with the notice of FR-76. Retry, copy or export                                                                   |
| E35 | The message that space is needed is lost                                                             | The other tab sees the signal at its next file or before the commit                                                                           |
| E36 | Meanwhile another tab saved a newer version of the same note                                         | The repeated save finds the conflict. Both versions are offered as today                                                                      |
| E37 | A model is updated, then removed, revoked or installed again while an engine holds the first version | The engine recognises that its installation is gone, also when the revision or the files are the same again                                   |
| E38 | A shared file of an open model is repaired                                                           | A running recognition ends, but its result is not used, because the replaced file was damaged or missing. The next one opens the new file     |
| E39 | All files of an installed model are missing                                                          | Repair at the same revision restores it. The record and the active choice stay                                                                |

## 9. Acceptance criteria

| ID    | Criterion                                                                                                                                                                                                                                       | Requirements                |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| AC-1  | The shipped catalog passes validation. Entries with a missing field, unknown language or format, HTTP address, wrong hash length or zero size are rejected                                                                                      | FR-1, FR-2, FR-8, FR-34     |
| AC-2  | No code path downloads an entry that is not approved and complete, also when the store is called directly. All five candidates remain unapproved                                                                                                | FR-3, FR-4, FR-5            |
| AC-3  | Withdrawing an installed model keeps it usable and offers no download, update or repair                                                                                                                                                         | FR-66                       |
| AC-4  | Each CER is shown with dataset, subject and origin. Published and own results are separate, and nothing ranks models                                                                                                                            | FR-6, FR-7                  |
| AC-5  | With a required browser feature missing, or a runtime the app does not include, no download is offered and the reason is shown. Low memory only warns                                                                                           | FR-9, FR-10, FR-11          |
| AC-6  | The confirmation shows size, licence and host. Before it is accepted, no request is made                                                                                                                                                        | FR-12, NFR-8                |
| AC-7  | A model with several files is streamed, checked from storage and installed. The stored bytes equal the source                                                                                                                                   | FR-13, FR-25, FR-27         |
| AC-8  | Requests omit credentials, referrer, custom headers and HTTP cache. A redirect is refused and its target gets no request. An unreadable CORS response fails                                                                                     | FR-15, NFR-8                |
| AC-9  | A wrong status, larger announced size, extra bytes, missing bytes or wrong hash each fail with the right code, and no record is written                                                                                                         | FR-16, FR-22, FR-25         |
| AC-10 | Cancelling while queued, downloading and checking installs nothing and keeps the earlier installation. Every measured run meets 100 ms and 500 ms without ending the worker by force. A worker that does not answer is ended after 2 s          | FR-17, NFR-4                |
| AC-11 | After a failure in the second file, Retry requests only that file and checks the first from storage. After a reload, all files are requested                                                                                                    | FR-18, FR-19                |
| AC-12 | Every main state of FR-20 can be reached and follows from the four separate states. An unusable model can never become active                                                                                                                   | FR-20, FR-21, FR-68         |
| AC-13 | Received bytes and checked bytes are shown separately, equal the real numbers, never decrease within an attempt and stand still without data. After 30 s the waiting text appears                                                               | FR-19, FR-23, FR-24         |
| AC-14 | A stored file without a record, complete or truncated, is never given to an engine and is deleted by clean-up                                                                                                                                   | FR-26, FR-43                |
| AC-15 | Reloading during a download leads to "Not installed", clean-up removes the leftovers, and downloading again works                                                                                                                               | FR-26, FR-27, FR-38         |
| AC-16 | Two models that share a file store it once. Removing one keeps it for the other                                                                                                                                                                 | FR-28, FR-41                |
| AC-17 | A failed update leaves record, files and activation of the old version unchanged. A successful one replaces it. A lower revision never replaces a higher one                                                                                    | FR-27, FR-29, FR-30         |
| AC-18 | Changing one stored byte is found by "Check files". The model becomes corrupted in both tabs and cannot be used, and Repair downloads only that file                                                                                            | FR-31, FR-32, FR-35         |
| AC-19 | An engine gets files only for a usable model. While it holds them, removal succeeds and the files stay until it is released. Opening and recognition work while a download holds the work lock                                                  | FR-14, FR-33, FR-39         |
| AC-20 | Two tabs that start the same model cause one request per file. Different models run one after the other                                                                                                                                         | FR-14, FR-36                |
| AC-21 | A second tab shows progress, can cancel, and shows the stored state after the first closes or is ended                                                                                                                                          | FR-35, FR-37, FR-38, NFR-12 |
| AC-22 | Model messages use their own channel. Sending 100 of them causes no document check in another tab                                                                                                                                               | FR-40                       |
| AC-23 | The list shows installed models, sizes, last check and a total that counts shared files once. Removal asks first and leaves notes unchanged                                                                                                     | FR-41, FR-42, NFR-9         |
| AC-24 | "Clean up" deletes only what FR-71 allows, and its report names deleted, used, kept and failed files. It touches no other cache                                                                                                                 | FR-43, FR-71, NFR-9         |
| AC-25 | Deleting one file, or all files, makes the model missing. "Download again" restores it at the same revision, keeps its installation ID and downloads only what is missing                                                                       | FR-31, FR-44, FR-56         |
| AC-26 | Too little estimated space and little remaining space warn, and the person can continue. No estimate is stated. The needed space counts new files only, with the installed version, shared and kept files present                               | FR-45                       |
| AC-27 | The persistent storage hint appears only when it is not granted. F004 makes no request for it                                                                                                                                                   | FR-47                       |
| AC-28 | A backup has no model data. Merge and replace leave rows and files unchanged. A download running during a replacement does not write a record                                                                                                   | FR-48, FR-56                |
| AC-29 | Old preview rows disappear at the first read. Preview mode writes nothing and Smart Pen never selects a previewed model                                                                                                                         | FR-49                       |
| AC-30 | K1 to K6 each have a test that fails on the current code. K7 and K8 are corrected in the catalog                                                                                                                                                | FR-50                       |
| AC-31 | Order, details, offline, error and empty states match the design                                                                                                                                                                                | FR-51, FR-52, FR-53         |
| AC-32 | Typing and saving work during a download after Settings is closed. The result is announced once, in the tab that started it                                                                                                                     | FR-54, NFR-5                |
| AC-33 | Opening the app and editing a note causes no access to model storage, worker, lock or request                                                                                                                                                   | FR-31, NFR-1                |
| AC-34 | All measurements of the plan are recorded for the complete pipeline of a production build. Every run meets NFR-1 to NFR-6. NFR-7 is reported                                                                                                    | NFR-1 to NFR-7, NFR-15      |
| AC-35 | Keyboard use, names, announcements, contrast, 320 px width and reduced motion pass. Other models' actions do not move during a download                                                                                                         | NFR-10, NFR-11              |
| AC-36 | The tests need no external network and no file of 5 MB or more. The storage cases pass in Chromium, Firefox and Playwright WebKit, each reported under its own name. Safari is checked by hand, or documents say "not tested" and claim nothing | NFR-13, NFR-14              |
| AC-37 | Removing a model during its download, update, repair or check, at each stage up to the commit, leaves no record. Nothing brings it back without a new click                                                                                     | FR-55, FR-56, FR-58         |
| AC-38 | Cancel before the commit transaction installs nothing. Cancel after it reports that the installation had finished. Both orders are tested by holding the transaction                                                                            | FR-57                       |
| AC-39 | Late, repeated and foreign worker messages change neither progress, state nor storage                                                                                                                                                           | FR-59                       |
| AC-40 | Ending the worker while it writes never changes a file of an installed model. Tested with a cache that keeps truncated entries, and in Firefox                                                                                                  | FR-28, FR-59                |
| AC-41 | A queued operation stops without a request if, meanwhile, a newer revision was installed, the model was removed or revoked, or space became too low                                                                                             | FR-46, FR-56, FR-59         |
| AC-42 | A truncated or changed file is not reused, whether kept for a retry or used by another model. In the second case every model that uses it is marked                                                                                             | FR-32, FR-60                |
| AC-43 | Damage in a shared file marks all its models in one transaction. One repair restores all of them, except a model with other damage                                                                                                              | FR-32, FR-61                |
| AC-44 | During and after a failed repair, opening the model is refused. The same holds while it is in doubt. A check that cannot finish does not change the state                                                                                       | FR-62, FR-63                |
| AC-45 | A check, a repair, a removal and a clean-up started together in two tabs end in a valid state in every tested order, and none waits forever                                                                                                     | FR-14, FR-55, FR-71         |
| AC-46 | Clean-up in another tab does not delete files kept for a retry, of a running operation or of an open engine. After dismissing or closing the tab, they are deleted                                                                              | FR-70, FR-71                |
| AC-47 | Each manifest rule of FR-64 has a failing example. A changed file list under a published revision fails a test. A checksum from a response header has no effect                                                                                 | FR-64, FR-65                |
| AC-48 | A revoked model cannot start another recognition in any tab, also when messages are lost and in an older F004 build. It cannot be installed again below the blocked revision                                                                    | FR-67, FR-73                |
| AC-49 | The code from before F004 can load, simulate and delete the same model without changing the new rows, and shows no broken total. A row in a newer format is not changed                                                                         | FR-72                       |
| AC-50 | With every message dropped, a removal, cancellation, installation and damage mark lead to the right stored state. Another tab shows it at the next focus, and no operation installs after its cancellation                                      | FR-35, FR-37, FR-73         |
| AC-51 | A full storage during an update leaves the installed version usable and starts deleting the new files. A failing note save during a download, in the same or another tab, stops it, and the save is tried again                                 | FR-29, FR-46, FR-74         |
| AC-52 | Until an update is committed, and after a failed one, the installed version is shown, stays active and recognises with its own files. The production build contains no test catalog, address or switch                                          | FR-21, FR-69, NFR-16        |
| AC-53 | After an update followed by removal, revocation or reinstallation of the same revision, and after a repair of a shared file, an engine from before does not start another recognition. Tested with messages delivered and with all of them lost | FR-73, FR-75                |
| AC-54 | A recognition that runs during each of these changes ends normally. Its result is used or dropped as FR-75 says, and the engine is released before the next one. An unreadable database counts as not valid                                     | FR-73, FR-75                |
| AC-55 | With save and journal both failing, the content stays complete in the editor, the notice and Retry appear, editing goes on, and closing asks first. After space is available, Retry saves the newest content and the notice disappears          | FR-76                       |
| AC-56 | An automatic retry after another tab saved a newer version overwrites nothing and shows the conflict. It runs once and not in a loop                                                                                                            | FR-74                       |
| AC-57 | With all messages lost, an operation in another tab stops at the next file or before the commit, none starts while space is needed, and the waiting tab tries its save again when the operation has ended                                       | FR-74, FR-77                |

## 10. Decisions

**Decided by the owner on 2026-12-29:**

| ID  | Decision                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------ |
| Q1  | F004 can be completed without an approved model, using repeatable test models                                |
| Q2  | Use `@noble/hashes` for incremental SHA-256                                                                  |
| Q3  | Decide the host with the first approved model                                                                |
| Q4  | Low reported memory warns and does not block                                                                 |
| Q5  | 256 MiB (268,435,456 bytes, shown as "256 MB") is accepted as a provisional warning for remaining storage    |
| Q6  | No full hash at every engine load in F004. `openModel` keeps the option for F005                             |
| Q7  | The person may continue after an explicit storage warning                                                    |
| Q8  | At most 512 MB (512,000,000 bytes) per model                                                                 |
| Q9  | Matching Playwright Firefox and WebKit may be installed when T1 and T12 need them                            |
| —   | Prefer the Cache API, subject to T1. No OPFS fallback and no database migration unless shown to be necessary |

No decision blocks T1. The host (Q3), any approval of a model and full checks at load time (F005) are decided later.

# F004: Model Management and Integrity — Design

Status: **Revision 3. Approved and ready for T1. Everything here is proposed and not implemented**, unless a sentence says
it exists today. Requirements: [spec.md](spec.md), with the list of changes. Tasks: [implementation-plan.md](implementation-plan.md).

## 1. Overview

A worker streams each approved file into Cache Storage. Then it reads the stored file back and calculates its SHA-256.
When all files are correct, the page writes one record to the existing `models` store. **That transaction is the only
moment at which a model becomes installed.** A crash or a cancelled operation leaves at most files that no record
names. They are never used, only deleted.

| ID  | Decision                                                                                           | Main reason                                                                                    | Section |
| --- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------- |
| D1  | Store files in the Cache API. No second storage implementation                                     | Least code, no open file handles, streams with little memory                                   | §2      |
| D2  | The IndexedDB record is the commit marker                                                          | Firefox keeps truncated cache entries after a tab closes (measured)                            | §2.3    |
| D3  | No schema change and no higher coordination version                                                | The store exists, and older builds cannot touch the new rows (tested)                          | §3.3    |
| D4  | A model has a list of files                                                                        | TrOCR needs several                                                                            | §3.1    |
| D5  | Hash each file from storage, once, before the commit                                               | One rule for new, shared and kept files. It checks what was stored, not only what was received | §5.2    |
| D6  | One management operation at a time per browser profile, held by a Web Lock. Engines do not need it | No duplicates, simple clean-up, and the browser frees the lock after a crash                   | §6      |
| D7  | Own message channel for models                                                                     | Unknown messages on F001's channel make every other tab check all its documents                | §6.5    |
| D8  | No resuming inside a file                                                                          | It needs partial files that survive crashes                                                    | §4.4    |
| D9  | Every write gets a new, unique entry name                                                          | Writing again under the same name destroyed a valid file in Firefox (measured)                 | §2.1    |
| D10 | Preview mode stays in memory                                                                       | Its records mix with real ones and cause K2                                                    | §3.3    |
| D11 | A stored row for each operation. Cancelling and removing delete it                                 | The database decides who is first, also when messages are late or lost                         | §6.1    |
| D12 | Four separate states. The interface derives one main state from them                               | An installed model must stay usable during an update                                           | §4.3    |
| D13 | An engine is bound to an exact installation, not to a model ID                                     | After an update, removal or reinstallation, the same ID can mean other files                   | §10     |

## 2. Storage

### 2.1 Measurements

A temporary test page, outside the repository, streamed generated files from a local server. Computer: Intel Core
i7-1260P, 16 GB, Windows 11. Browsers: Chromium 161, Firefox 162 and WebKit 27.2 from Playwright. WebKit on Windows is **not**
Safari.

**Storing one 338 MiB file in Chromium, normal profile, hashing the incoming stream:**

| Method                                | Time         | Private memory of all browser processes at the peak | Extra disk |
| ------------------------------------- | ------------ | --------------------------------------------------- | ---------- |
| Download only, nothing stored         | 2.2 s        | 385 MiB                                             | None       |
| **Cache API, streamed**               | 6.6 s, 7.8 s | 416 MiB, 429 MiB                                    | 358 MiB    |
| OPFS, streamed with a sync handle     | 3.9 s, 6.2 s | 401 MiB, 406 MiB                                    | 357 MiB    |
| IndexedDB Blob, buffered, native hash | 15.4 s       | 1,392 MiB                                           | 358 MiB    |

The browser alone used about 350 MiB. These are one or two runs, and a short test run overlapped with the second, so
the times are only a rough guide. The large memory difference is clear. The disk column includes growth of the browser
profile itself. Reading a stored file back with its hash took 2.8 s and 5.2 s; without the hash 0.6 s and 0.5 s. **The complete pipeline of
this design (store, then read back) was not measured as one run.** T1 does that.

**What remains after an interrupted write:**

| Interruption                                             | Chromium                    | Firefox                                     | WebKit (Playwright) |
| -------------------------------------------------------- | --------------------------- | ------------------------------------------- | ------------------- |
| Error raised in the stream                               | Cache: nothing              | Cache: nothing                              | Cache: nothing      |
| Connection cut, or cancelled                             | Cache: nothing              | Cache: nothing                              | Not tested          |
| Worker ended                                             | Cache: nothing. OPFS: part  | **Cache: part, looks complete.** OPFS: part | Not tested          |
| Tab closed                                               | Cache: nothing              | **Cache: part (9 of 16 MiB)**               | Cache: nothing      |
| Browser process killed                                   | Cache: nothing, space freed | Not tested                                  | Not tested          |
| **Worker ended while rewriting a valid file, same name** | Valid file intact           | **Valid file destroyed**                    | Not tested          |
| **The same, but under a new name**                       | Valid file intact           | Valid file intact                           | Not tested          |

The last two rows are new. They show that revision 1, which wrote each file under its hash alone, could have damaged an installed
model during a repair or a second download. D9 prevents this.

Also measured: a cancelled write ended after 3 to 6 ms. The error of a failed write is different and unhelpful in each
browser (`NetworkError`, `NS_ERROR_FAILURE`, `TypeError`). OPFS failed in WebKit's private context, where the
Cache API worked. A 338 MiB Cache API write failed in a private Chromium window.

### 2.2 Comparison

| Criterion            | Cache API                            | OPFS                                                                                | IndexedDB (baseline)                             |
| -------------------- | ------------------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------ |
| Memory while storing | Low: stream                          | Lowest: chunks                                                                      | High: whole file, or our own chunk format        |
| Disk                 | One copy                             | One copy                                                                            | One copy                                         |
| Streaming write      | `cache.put` with a stream            | Sync handle, worker only. `createWritable` in Safari from 26                        | None                                             |
| Streaming read       | Yes, from the start                  | Yes, also from any position                                                         | Through a Blob                                   |
| Large files          | 338 MiB worked                       | 338 MiB worked, also suited to larger files                                         | Memory limits it                                 |
| Speed (above)        | Medium                               | Fastest                                                                             | Slowest                                          |
| Browser support      | Chrome 43, Firefox 41, Safari 11.1   | Sync handle: Chrome 102, Firefox 111, Safari 15.2                                   | All                                              |
| Private windows      | Worked in all three with small files | Failed in WebKit                                                                    | Not tested                                       |
| Offline              | Yes                                  | Yes                                                                                 | Yes                                              |
| Quota and eviction   | Shared by the whole site             | Same                                                                                | Same                                             |
| Interrupted write    | Usually nothing, but not in Firefox  | A partial file always remains                                                       | Transaction rolls back                           |
| Resuming             | No                                   | Possible                                                                            | Possible with chunks                             |
| Maintenance          | Put, match, delete. No handles       | Handles must be closed on every path, and an open one locks the file for other tabs | Chunk format, and large records beside the notes |

Support data: [MDN browser-compat-data](https://github.com/mdn/browser-compat-data), December 2026. Web Locks need Safari
15.4, so they decide the oldest browser, not the storage.

### 2.3 Decision: Cache API, subject to T1

- **Simplest.** A stream goes in and a stream comes out. There are no handles to close and no exclusive file locks.
- **Memory is as good as OPFS in practice.** The difference was about 20 MiB, compared with about 1 GiB for buffering.
- **OPFS is faster, but the network is slower than both.** At 100 Mbit/s, 338 MiB takes about 28 s.
- **Presence proves nothing.** Because of Firefox, only the record counts (D2). OPFS would need the same rule.

**T1 changes this decision** if a supported browser cannot meet NFR-3, NFR-4 or NFR-6 with the Cache API and can with OPFS. Then work stops
and the owner decides. Only `modelFiles.ts` and the worker know the storage, so the change would stay there. Two storage implementations at the
same time are not planned: every browser with Web Locks also has the Cache API.

The cache is named `paperleaf.models.v1`. Workbox's clean-up deletes only its own precaches, and nothing
serves these entries to the page.

## 3. Data

### 3.1 Catalog contract

```ts
type ApprovalStatus = 'research-only' | 'needs-review' | 'approved' | 'withdrawn'

interface CatalogModel {
  id: string // never reused for a different model
  name: string
  description: string
  method: string // "Transformer encoder-decoder, 8-bit"
  languages: readonly 'en'[]
  runtime: { id: string; features: readonly BrowserFeature[] }
  /** Null until measured in a browser. Never estimated from the file size. */
  runtimeMemoryMb: number | null
  suggestedDeviceMemoryGb: number
  accuracy: readonly AccuracyReport[]
  licence: {
    name: string
    url: string | null
    redistribution: 'allowed' | 'not-allowed' | 'unclear'
    note: string // plain language, shown to the person
  }
  approval: { status: ApprovalStatus; reviewedOn: string | null; evidence: string | null }
  source: { label: string; url: string }
  /** For candidates without a release. */
  approximateBytes: number
  release: ModelRelease | null
}

interface ModelRelease {
  version: string // shown to the person
  revision: number // increases with every change of the files
  totalBytes: number // must equal the sum of the files
  origins: readonly string[] // exact, such as "https://models.example", or "self"
  /** Null refuses every redirect. Needs a reason in the approval evidence. */
  redirects: { finalOrigins: readonly string[] } | null
  files: readonly ModelFile[]
}

interface ModelFile {
  name: string
  role: 'weights' | 'tokenizer' | 'config'
  format: 'onnx' | 'json' | 'text'
  url: string
  bytes: number
  sha256: string
}

interface AccuracyReport {
  origin: 'published' | 'paperleaf'
  metric: 'CER'
  percent: number
  dataset: string // "IAM test set, line images"
  subject: 'this-file' | 'original-model'
  sourceUrl: string
  note: string | null
}

/** Kept apart from approval: this is about safety, not about the licence. */
interface SecurityRevocation {
  modelId: string
  throughRevision: number
  reason: string // plain language, shown to the person
  announcedOn: string
}
```

- **Release identity** is the model ID and revision. A test keeps the list of files of every published revision, so changing one without a new revision fails.
- **Sizes.** Download size and installed size are the same, because nothing is unpacked. `totalBytes` repeats the sum on purpose: it catches a file forgotten in the review, which is how K7 happened.
- **Installation and integrity** are not in the catalog. It is the same for everyone, and they belong to this device (§3.2).
- **Validation.** `validateCatalog` applies FR-64 to everything in a unit test. `approvedRelease(model)` applies the same rules to one entry at download time. It is the only function that returns something downloadable, and returns `null` unless everything holds.
- **`supportedRuntimes`** lists the engines this build contains. It is empty until F005.
- **CER.** Published values of the candidates come from the IAM dataset, but their test sets, preprocessing and treatment of capital letters may differ, and TrOCR's values belong to the original models. The interface says so and does not rank them.

### 3.2 Rows in the models store

Three kinds of rows share the store. The prefix of the ID separates them from the rows of older builds.

```ts
/** Fields older builds read from every row. They keep their type, so old model lists still work. */
interface ModelRow {
  id: string
  version: string
  sha256: string
  bytes: number
  installedAt: number
  simulated: false
  format: 1 // a build that finds a higher number leaves the row alone
}

interface InstalledRow extends ModelRow {
  id: `install:${string}`
  modelId: string
  revision: number
  installationId: string // new with every install or update, unchanged by a repair
  files: { name: string; sha256: string; bytes: number; entry: string }[]
  damaged: string[] // entries that failed a check
  inDoubt: boolean // an engine could not load it
  checkedAt: number
}

interface OperationRow extends ModelRow {
  id: `operation:${string}` // so a model has at most one
  modelId: string
  operationId: string
  kind: 'install' | 'update' | 'repair' | 'check'
  status: 'active' | 'failed'
  targetRevision: number
  baseInstallationId: string | null
  kept: { sha256: string; entry: string }[] // complete files, only after a failure
}

interface BlockRow extends ModelRow {
  id: `block:${string}`
  modelId: string
  throughRevision: number
  reason: string
}
```

`entry` is the name of a stored file: `/__models/sha256/<hash>/<operationId>-<number>`. The hash makes equal files easy to find. The second part is
never used twice, so no write can reach an existing file.

```mermaid
erDiagram
    CATALOG_MODEL ||--o| MODEL_RELEASE : "approved release"
    MODEL_RELEASE ||--|{ MODEL_FILE : lists
    CATALOG_MODEL ||--o| INSTALLED_ROW : "same model"
    CATALOG_MODEL ||--o| OPERATION_ROW : "at most one"
    CATALOG_MODEL ||--o| BLOCK_ROW : "if revoked"
    INSTALLED_ROW ||--|{ FILE_REFERENCE : names
    OPERATION_ROW ||--o{ FILE_REFERENCE : "keeps after a failure"
    FILE_REFERENCE }o--|| CACHE_ENTRY : "exact entry"
    MODEL_RELEASE {
        int revision
        int totalBytes
    }
    INSTALLED_ROW {
        string installationId
        int revision
        list damaged
        bool inDoubt
    }
    OPERATION_ROW {
        string operationId
        string kind
        string status
        string baseInstallationId
    }
    BLOCK_ROW {
        int throughRevision
    }
    FILE_REFERENCE {
        string sha256
        string entry
    }
    CACHE_ENTRY {
        string entry PK
        stream content
    }
```

_Proposed, not implemented._ The catalog is part of the app, rows are in IndexedDB, entries are in Cache Storage. Several rows may name the same entry.

### 3.3 Older builds: why no migration and no higher coordination version

| Question                                           | Answer                                                                                                                                                                                                                                      |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does the schema fit?                               | Yes. `models` has the key `id` and no index. New kinds of rows need neither                                                                                                                                                                 |
| Can a build from before F004 damage a new row?     | No. It writes and deletes only the bare model ID, such as `bilstm-int8`. **Tested with today's code:** after loading, a simulated installation and a removal, the prefixed rows were unchanged and its total stayed a number                |
| What would go wrong with the bare ID (revision 1)? | An older tab in preview mode would replace the real record with a simulated one, and the model would be lost                                                                                                                                |
| Why not raise `COORDINATION_VERSION`?              | It would stop older open tabs from **saving notes** until they reload. That is too much for a problem the row names already solve                                                                                                           |
| And the database generation?                       | It is enough for what it means: `guardedWrite` refuses model writes after the library was replaced                                                                                                                                          |
| The active choice in `localStorage`?               | An older build deletes `paperleaf.activeModel` when it does not know the model (tested). F004 uses the new key `paperleaf.recognition.choice` with `native`, `off` or `model:<id>`, which also fixes K1. An old value `native` is read once |
| Builds after F004?                                 | They read `format`. Higher than known: the row is shown as managed by a newer version, and is neither used, changed nor cleaned up, including its files                                                                                     |

Rows with a bare ID can only come from preview mode. They are deleted at the first read (FR-49).

### 3.4 Backup

Nothing changes: backups contain no models, and a restore does not touch them. Models belong to the device and can be
downloaded again, while a file of several hundred MB would make a JSON backup unusable. A new test protects this.

## 4. Components and lifecycle

### 4.1 Components

```mermaid
flowchart TB
    subgraph page["Page (main thread)"]
        UI["ModelManager.vue<br/>ModelRow.vue"]
        Store["modelStore.ts<br/>state and actions"]
        Ops["modelOperations.ts<br/>queue, locks, cancel"]
        Repo["modelRepository.ts<br/>rows and commits"]
        Files["modelFiles.ts<br/>cache entries"]
        Cleanup["modelCleanup.ts<br/>leftovers"]
        Access["modelAccess.ts<br/>files for an engine"]
        Channel["modelChannel.ts<br/>messages"]
        Catalog["modelCatalog.ts<br/>modelApproval.ts<br/>originPolicy.ts"]
    end
    subgraph worker["Model worker, on demand"]
        W["modelFiles.worker.ts<br/>storeFile.ts, checkFile.ts"]
    end
    Host[("Approved origin")]
    IDB[("IndexedDB: models")]
    Cache[("Cache Storage")]
    Engine["Recognition engine<br/>(F005)"]
    UI --> Store
    Store --> Catalog
    Store --> Ops
    Store --> Repo
    Store --> Cleanup
    Store <--> Channel
    Ops --> W
    Ops --> Repo
    Ops --> Cleanup
    Repo -->|guardedWrite| IDB
    Host -->|stream| W
    W -->|write, then read back| Cache
    Files --> Cache
    Cleanup --> Files
    Cleanup --> Repo
    Engine -.-> Access
    Access --> Repo
    Access --> Files
```

_Proposed, not implemented._ `modelStore.ts`, `modelCatalog.ts` and `ModelManager.vue` exist today and will change.

| Module (under `src/features/recognition/models/`)                                       | Responsible for                                                                         |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `modelCatalog.ts`                                                                       | Data of all models, revocations and `supportedRuntimes`                                 |
| `modelApproval.ts`                                                                      | Catalog types, `validateCatalog`, `approvedRelease`                                     |
| `originPolicy.ts`                                                                       | Which origins a request may use. HTTPS only                                             |
| `modelState.ts`                                                                         | The four states, the main state and compatibility. No side effects                      |
| `modelStore.ts`                                                                         | What the interface shows, and its actions                                               |
| `operations/workerProtocol.ts`                                                          | Messages between page and worker, failure codes                                         |
| `operations/storeFile.ts`, `checkFile.ts`                                               | One file: request, limits, store; read back and hash. Get `fetch` and `cache` passed in |
| `operations/modelOperations.ts`                                                         | Start, queue, locks, worker, cancelling and the steps of each kind of operation         |
| `storage/modelFiles.ts`                                                                 | Cache name and entries: names, has, open, delete, list                                  |
| `storage/modelRepository.ts`                                                            | All transactions of §6.1                                                                |
| `storage/modelCleanup.ts`                                                               | Deletes files that nothing may use, and reports                                         |
| `modelAccess.ts`                                                                        | `openModel(id)` for engines                                                             |
| `modelChannel.ts`                                                                       | Messages between tabs                                                                   |
| `components/ModelManager.vue`, `ModelRow.vue`, `ModelDetails.vue`, `InstallConfirm.vue` | The interface                                                                           |

`src/workers/modelFiles.worker.ts` only connects `storeFile` and `checkFile` to messages. No module imports the store.

### 4.2 Installation, update and repair

```mermaid
sequenceDiagram
    actor P as Person
    participant O as Operations (page)
    participant W as Worker
    participant H as Approved origin
    participant C as Cache Storage
    participant R as models store
    P->>O: Confirm
    O->>R: Create operation row (ID, target, base installation)
    O->>O: Wait for the work lock (queued)
    O->>R: Read again: row, installation, blocks. Check catalog and space
    loop Each file the model needs
        alt A kept or shared copy exists
            O->>W: Check this entry
        else Download
            O->>W: Address, size, new entry name
            W->>H: GET, redirects refused
            H-->>W: Response
            W->>C: put(stream that counts bytes)
            W-->>O: Stored
        end
        W->>C: Read the entry back
        W->>W: Count and hash
        W-->>O: Verified, or a failure
    end
    O->>R: Commit in one transaction (§6.1)
    O->>O: Clean up, release the lock
    O-->>P: Ready
```

_Proposed, not implemented._ A shared copy that fails its check is marked as damaged for every model that uses it, and a new copy is
downloaded. A repair is the same path for the damaged and missing files only. The catalog holds only the newest release, so if the
installed revision is older than that, the interface offers the update instead of a repair. "Download again" for missing files is a repair at the
installed revision. A check uses the hashes in the
installed row and works for every version.

### 4.3 States

| State         | Values                                                                                      | Kept in                                |
| ------------- | ------------------------------------------------------------------------------------------- | -------------------------------------- |
| **Installed** | None, or version and revision                                                               | Installed row                          |
| **Operation** | None, queued, downloading, verifying, installing, cancelling, failed. With its kind         | Operation row, and memory of the owner |
| **Integrity** | Good, in doubt, damaged, missing                                                            | Installed row, and whether files exist |
| **Runtime**   | Inactive, loading, active, releasing                                                        | Memory of each tab                     |
| Offer         | Available, approval required, withdrawn, revoked, incompatible. Decides which actions exist | Catalog, block row, browser            |

```text
usable = installed AND integrity is good AND not revoked AND runtime is part of the app
active requires usable. The operation is not part of this rule.
```

The operation state changes as follows. "Leaves" means that the operation row is gone and the installed state is shown.

```mermaid
stateDiagram-v2
    [*] --> Queued: confirm, retry or check
    Queued --> Downloading: lock granted, files needed
    Queued --> Verifying: lock granted, files present
    Queued --> Failed: checks at the start fail
    Downloading --> Verifying: file stored
    Verifying --> Downloading: next file, or a copy was bad
    Verifying --> Installing: all files correct
    Verifying --> [*]: check finished
    Installing --> [*]: committed
    Downloading --> Failed: error
    Verifying --> Failed: wrong size or hash
    Installing --> Failed: commit refused
    Queued --> Cancelling: cancel or remove
    Downloading --> Cancelling: cancel or remove
    Verifying --> Cancelling: cancel or remove
    Installing --> Cancelling: cancel first in the database
    Cancelling --> [*]: worker stopped
    Failed --> Queued: retry
    Failed --> [*]: dismiss or remove
```

```mermaid
stateDiagram-v2
    state "Not installed" as None
    state "Installed" as Installed {
        [*] --> Good
        Good --> InDoubt: engine could not load
        Good --> Damaged: check failed
        Good --> Missing: file gone
        InDoubt --> Good: check passed
        InDoubt --> Damaged: check failed
        Damaged --> Good: repaired
        Missing --> Good: repaired
        Good --> Good: updated
    }
    [*] --> None
    None --> Installed: install committed
    Installed --> None: removed or revoked
```

_Proposed, not implemented._ The interface shows one main state, the first that applies:

| Order | Condition                          | Main state (FR-20)                                       | Also shown                                 |
| ----- | ---------------------------------- | -------------------------------------------------------- | ------------------------------------------ |
| 1     | An operation runs or waits         | Queued, downloading, verifying, installing or cancelling | Installed version and whether it is usable |
| 2     | Integrity is damaged               | Corrupted                                                | A failed repair                            |
| 3     | Files are missing                  | Missing                                                  | A failed download                          |
| 4     | In doubt                           | Corrupted, with "needs a check"                          |                                            |
| 5     | Installed                          | Ready                                                    | Active, a failed or available update       |
| 6     | A first installation failed        | Failed                                                   |                                            |
| 7     | Browser or runtime does not fit    | Incompatible                                             |                                            |
| 8     | Not approved, withdrawn or revoked | Approval required, with the exact reason                 |                                            |
| 9     | Otherwise                          | Not installed                                            |                                            |

So a failed update is shown as "Ready" with a message, never as a failed model.

**Four different amounts of bytes.** _Received_ bytes passed through the stream. _Stored_ is a whole file whose `put` finished. _Checked_ bytes were read back. _Installed_ is what
a record names. The interface shows received and checked bytes. Only the commit leads to "Ready".

| Failure code       | Cause                                               | Message (short form)                                                     |
| ------------------ | --------------------------------------------------- | ------------------------------------------------------------------------ |
| `network`          | Connection failed, redirect refused, or CORS        | The file could not be downloaded. Check the network and try again        |
| `server`           | Status other than 200                               | The server could not provide this file. Try again later                  |
| `source`           | Final origin is not listed                          | The download came from an unexpected address and was stopped             |
| `size`, `mismatch` | Not the approved file                               | The file does not match the approved model. It was not installed         |
| `space-low`        | Estimate too low at the start, and not accepted yet | The browser reports too little space. {size} is needed. Download anyway? |
| `storage-full`     | Quota reached                                       | There is not enough browser storage. This model needs {size}             |
| `notes-first`      | Saving a note failed because storage is full        | The download was stopped so that your notes can be saved                 |
| `storage`          | Cache or database error                             | The browser could not store the model. Private windows can cause this    |
| `superseded`       | Model, version or block changed meanwhile           | This model changed in another tab. Nothing was installed                 |
| `library-replaced` | Generation check failed                             | The library was replaced. Reload this tab, then download again           |
| `internal`         | Worker failed                                       | The operation stopped unexpectedly. Try again                            |

A browser reports a refused redirect, a CORS error and a broken connection with the same error, so they share `network`. `storeFile` records
all other causes itself, because the errors of a failed write do not say what happened (§2.1).

### 4.4 Retry, kept files and reuse

| File                                      | May be used again?                             | Removed when                                                                          |
| ----------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------- |
| Verified by an operation that then failed | Yes, by a retry in any tab, after a full check | Retry took it over and finished, cancel, dismiss, remove, tab closed, or storage full |
| Used by another installed model           | Yes, after a full check                        | No record names it                                                                    |
| Partial, or failed its check              | Never                                          | At once by the owner, otherwise at the next clean-up                                  |
| Of an abandoned operation                 | Never                                          | At the next clean-up                                                                  |
| Old version after an update               | Only until a running recognition ends          | When the engine is released                                                           |

- **Retry** creates a new operation. The same transaction replaces the failed row and takes over its `kept` list, so the files are protected without a gap.
- **A failed row is valid while its owner's tab is open,** which its lock proves (§6.2). This solves the contradiction in revision 1, where another tab could delete the files that a retry relied on.
- **Resuming inside a file** needs partial files, range requests, proof that the file on the server is unchanged, and hashing the partial file again. The candidates are 0.7 to 338 MB, and TrOCR Base is split into 88 MB and 250 MB. Restarting one file is acceptable.

## 5. Integrity and security

### 5.1 SHA-256

| Option                           | Memory         | Speed measured  | Cost                                                                    |
| -------------------------------- | -------------- | --------------- | ----------------------------------------------------------------------- |
| `crypto.subtle.digest`           | The whole file | About 600 MiB/s | None, but breaks NFR-3 for large models                                 |
| **`@noble/hashes`** (decided)    | One chunk      | About 127 MiB/s | 2.7 kB gzip, MIT, no dependencies of its own                            |
| `hash-wasm`                      | One chunk      | Not measured    | 18 kB file, WebAssembly                                                 |
| Own implementation               | One chunk      | Not measured    | About 80 lines to maintain                                              |
| List of hashes for parts, native | One part       | Native          | An unusual format that cannot be compared with published SHA-256 values |

The hash runs in the worker, which is needed anyway to keep the work off the main thread. A second speed measurement during other work was about
76 MiB/s.

### 5.2 Checks during an installation

```mermaid
flowchart TD
    A["Click on Download"] --> B{"approvedRelease<br/>returns a release,<br/>no block?"}
    B -->|No| X1["Refuse. No request"]
    B -->|Yes| O{"Origin exactly<br/>as listed, HTTPS?"}
    O -->|No| X1
    O -->|Yes| C["Request with CORS. No credentials,<br/>referrer, own headers or HTTP cache"]
    C --> R{"Redirect?"}
    R -->|"Yes, refused (default)"| X2["network.<br/>The target gets no request"]
    R -->|"Yes, release permits it"| D{"Final origin listed?"}
    D -->|No| X3["source. The request<br/>already happened"]
    R -->|No| E{"Status 200, announced<br/>size not too large?"}
    D -->|Yes| E
    E -->|No| X4["server or size"]
    E -->|Yes| G["Count bytes into a new entry.<br/>Stop at one byte too many"]
    G --> S["Stored: put finished"]
    K["Kept or shared copy"] --> V
    S --> V["Read the entry back,<br/>count and hash"]
    V --> J{"Exact size<br/>and SHA-256?"}
    J -->|No| X5["size or mismatch"]
    J -->|Yes| L["Verified for this operation"]
    L --> M["Commit when all files are verified"]
```

_Proposed, not implemented._

**Prevented or only rejected?**

| Situation                              | Does the other server get a request? | What protects                                                                                     |
| -------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Entry not approved, wrong origin, HTTP | No                                   | Checked before the request                                                                        |
| Redirect, release does not permit it   | Not the target                       | `redirect: 'error'` lets the browser stop at the first answer                                     |
| Redirect, release permits it           | **Yes, every address on the way**    | The app sees only the final origin. It can reject the response, not the request. The hash decides |
| Same, with a content security policy   | No, for origins outside the policy   | `connect-src` of the hosting. Recommended if a release ever needs redirects, not part of F004     |

- **Origins** are compared exactly: scheme, host and port. No wildcards and no patterns. `self` means the app's own origin.
- **CORS.** The server must send `Access-Control-Allow-Origin` with `*` or the app's origin. An opaque response is never accepted. Without own headers, no preflight request is needed.
- **Hugging Face** redirects downloads to a CDN host that can depend on the region (seen on 2026-12-29). It would need the redirect exception, which speaks against it when the host is chosen (Q3).
- **A smaller announced size** is not an error by itself, because compression can cause it and the header that shows this is hidden. The stored bytes decide.
- **Origin of checksums.** The reviewer downloads the files from the publisher, calculates the hashes, compares them with published ones, and records all of it in the evidence. The catalog then changes through a normal code review.

| Threat or fault                  | Safeguard                                                                                                             |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Exchanged or damaged file        | Size and hash from the catalog, calculated from the stored bytes                                                      |
| Endless or huge response         | Stop at the first byte too many. At most 512 MB per model                                                             |
| Script inside a model            | Only three formats. Entries are read as bytes or parsed as JSON. They are never given a page address, imported or run |
| Malicious but approved ONNX file | Out of reach of a hash. The review covers the origin, F005 runs models in a worker, and revocation stops their use    |
| Damage to notes                  | Model code opens only the `models` store and its own cache                                                            |

**Withdrawal and revocation:**

|                      | Licence withdrawn                     | Security revoked                                                               |
| -------------------- | ------------------------------------- | ------------------------------------------------------------------------------ |
| New download, update | No                                    | No, up to the blocked revision                                                 |
| Repair               | No, because it downloads again        | No                                                                             |
| Installed copy       | Stays usable, with a note             | Unusable at once. Row deleted, files cleaned up                                |
| Stored on the device | Nothing                               | Block row, so that older F004 builds and queued operations obey it too         |
| Takes effect         | With the app version that contains it | Same, before the first model access. Other tabs: before their next recognition |

### 5.3 When files are checked

| Moment                                  | Check                                              | Cost for 338 MiB                     |
| --------------------------------------- | -------------------------------------------------- | ------------------------------------ |
| App start, editing                      | None                                               | 0                                    |
| Before every commit                     | Full hash from storage, also for reused files      | 2.8 s and 5.2 s measured             |
| Opening the model list                  | Files exist                                        | One lookup per file (1 to 6 ms seen) |
| `openModel`                             | Record, block, damage and doubt marks, files exist | Small                                |
| Engine reads a file                     | Exact size. An error at the end means: do not use  | Part of the read (about 0.6 s)       |
| "Check files", or an engine cannot load | Full hash. In doubt and unusable until it passes   | As before a commit                   |

**Remaining risk.** A file that is changed later but keeps its size passes `openModel`. The engine may fail, which leads to a check, or it may
give wrong text. Notes cannot be changed by this, and a person confirms every conversion. The gap could be closed by hashing at every load. An engine is released after 60 s without use, so that
would repeat often. `openModel` therefore has the option `verify: 'full'`, and F005 decides with measured loading times (Q6).

## 6. Operations and several tabs

### 6.1 Transactions decide

All transactions use `guardedWrite` on the `models` store. IndexedDB runs them one after the other, also across tabs, so each race has exactly two possible results.

| Transaction       | Condition inside                                                                                                                                                                                                                                                                                   | Effect                                                                                                                                                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Start**         | No active operation of this model whose owner is alive                                                                                                                                                                                                                                             | Writes the operation row with a new ID. Takes over kept files                                                                                                                                                                  |
| **Commit**        | Row exists, same ID, active. No block for the target revision. Every file was verified by this operation. **Install:** no installed row. **Update:** `installationId` equals the base, target revision is higher. **Repair:** `installationId` equals the base, same revision, same list of hashes | Install and update write the installed row with a new `installationId`. Repair keeps the row and replaces entries. All rows that use a damaged or missing file with the same hash get the new entry. Deletes the operation row |
| **Check result**  | Row exists, same ID                                                                                                                                                                                                                                                                                | Sets or clears damage for the exact entry in **all** rows. Clears doubt if all files are good. Deletes the operation row                                                                                                       |
| **Cancel**        | Row exists with this ID                                                                                                                                                                                                                                                                            | Deletes it. Otherwise reports "already finished"                                                                                                                                                                               |
| **Remove**        | None                                                                                                                                                                                                                                                                                               | Deletes the installed row and any operation row of the model                                                                                                                                                                   |
| **Fail**          | Row exists, same ID                                                                                                                                                                                                                                                                                | Status failed, with the kept files                                                                                                                                                                                             |
| **Mark in doubt** | Same `installationId`                                                                                                                                                                                                                                                                              | The model is unusable until a check                                                                                                                                                                                            |
| **Revoke**        | Catalog of this build has a revocation                                                                                                                                                                                                                                                             | Writes the block (never lowers it), deletes installed and operation rows up to that revision                                                                                                                                   |

- **Is the owner alive?** A lock cannot be asked for inside a transaction. The start therefore looks at the locks first and then, inside the transaction, accepts only the row it looked at. If the row changed, it begins again.
- **Commit boundary.** Before the commit transaction completes, nothing is installed. After it, the operation is over and cannot be cancelled, only removed.
- **No silent return.** A removed model has no operation row and a different base, so an old operation fails both conditions.
- **A repair of missing files** is not a downgrade or a repeated installation: only updates need a higher revision.
- **Late check results** name an entry that repaired rows no longer contain, so they change nothing.
- If a block cannot be written, this build still refuses the revoked model, and tries to write the block again at the next read.
- If the owner cannot write "failed" because storage is full, it deletes its files anyway. The row then counts as abandoned after the tab closes.

### 6.2 Locks

| Rank | Lock                              | Mode                                       | Held by                                                       | Waits?                                             |
| ---- | --------------------------------- | ------------------------------------------ | ------------------------------------------------------------- | -------------------------------------------------- |
| 1    | `paperleaf.models.operation.<id>` | Exclusive                                  | The owner, before its row is written until the row is gone    | Never. The name is unique                          |
| 2    | `paperleaf.models.work`           | Exclusive                                  | One management operation or clean-up                          | Yes, in order. Cancelling ends the wait            |
| 3    | `paperleaf.models.entry.<entry>`  | Shared for engines, exclusive for clean-up | Engines while files are open. Clean-up for one file at a time | Engines briefly. Clean-up never: it skips the file |
| 4    | IndexedDB transaction             | Read and write                             | Every step above                                              | Yes. It never asks for a lock inside               |

**What the work lock is for.** It orders the operations that download, check, repair, install and clean up. It does not order the use of models: opening a model, reading its files and
recognition take only shared entry locks, so they go on during a long download. Cancel, remove and "in doubt" are single transactions and do not wait for it either.

**A signal outside the ranks.** `paperleaf.models.space-needed` is held in shared mode by each tab whose note save failed because storage is full (§8). It is only ever requested in shared mode, so it is
granted at once. Others only look whether it is held and never wait for it.

**Why nothing can deadlock.** Locks are only requested in rising rank. An operation holds 1 and 2 and waits for no lock after that. An engine holds only rank 3 and must let go
before it asks for a check. Clean-up is the only user of an exclusive rank 3 lock. It never waits for one, and while it holds one it runs only a transaction and one deletion. A tab that watches
another operation waits for its rank 1 or rank 2 lock and holds nothing except perhaps the signal, for which nobody waits. So no circle of waiting is possible. No lock is held while waiting for a person.

**Liveness.** An operation row whose rank 1 lock is free is abandoned, because the browser frees the locks of a closed or crashed tab. When a
retry in another tab takes over a failed row, the old owner lets go as soon as it notices; its lock has no meaning after that. A frozen
tab keeps its locks (E29). Locks are never stolen, since the frozen tab could continue writing.

### 6.3 Cancelling, late messages and ended workers

```mermaid
sequenceDiagram
    actor P as Person
    participant A as Owner tab
    participant W as Worker
    participant R as models store
    P->>A: Cancel (from any tab)
    A->>R: Cancel transaction
    alt Row was still there
        R-->>A: Deleted. Nothing can be installed now
        A->>W: Stop
        alt Answer within 2 s
            W-->>A: Stopped
        else No answer
            A->>W: End the worker
        end
        A->>A: Delete own entries, release locks
        W--xA: Late messages are ignored
    else Commit was first
        R-->>A: No such operation
        A-->>P: The installation had already finished
    end
```

_Proposed, not implemented._

- Each operation starts its own worker. Messages carry the operation ID and the file number. The page removes the listener when the operation ends and also ignores any other ID.
- From another tab, the cancel transaction runs there, and a message tells the owner. If it is lost, the owner notices at the next file, before the commit or when it gets focus. It may download some bytes too many, but cannot install.
- **Timing.** The cancel transaction and the message to the worker come first, so the limits of 100 ms for the interface and 500 ms for the transfer (NFR-4) apply to every worker that answers. Ending the worker after 2 s is the safety net for one that does not. It needs no separate limit, because nothing can be installed after the transaction anyway.
- An ended worker can leave its entry behind, even some time later. The name belongs to no row, so a later clean-up removes it.

### 6.4 Simultaneous actions

| First                          | Meanwhile                                                  | Result                                                                                                                                    |
| ------------------------------ | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Install, update or repair runs | Remove                                                     | Rows deleted. The operation stops, or its commit fails with `superseded`                                                                  |
| Check runs                     | Remove                                                     | The result is dropped                                                                                                                     |
| Check runs                     | Repair, update, second check, clean-up                     | Same model: joins the existing operation or is not offered. Other model: waits for the work lock                                          |
| Operation A runs               | Another model that shares a file is removed                | The file stays, because clean-up needs the work lock. The commit names it again, or clean-up deletes it                                   |
| Queued                         | Something changed                                          | Everything is read again after the lock: row, installation, blocks, approval and space                                                    |
| Engine opens a model           | Remove, update or clean-up                                 | The engine takes the entry locks, then reads the row again. If the row changed, it lets go and starts again or gives up                   |
| Engine is active               | Update commits, or the model is removed or installed again | A running recognition finishes and its result may be used. Then the engine is released. The next recognition opens what is installed then |
| Engine is active               | Damage, doubt, revocation or repair of a shared file       | A running recognition finishes, its result is not used, and the engine is released                                                        |

### 6.5 Messages and what is used from F001

| F001 part                           | Use                                                                                                                                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Web Locks as proof of life          | Same idea, for operations instead of tabs                                                                                                                    |
| "Messages say what to check"        | Same rule: a tab reads the stored rows again and does not trust the message                                                                                  |
| `tabId`, `guardedWrite`, generation | Used as they are                                                                                                                                             |
| Strict checks of each message       | Same style, own message types                                                                                                                                |
| The message channel                 | **Not shared.** `isMessage` rejects unknown types, and the coordinator then checks all documents. Older open builds would do that for every progress message |

The channel `paperleaf.models.v1` has seven small messages: `hello`, `changed`, `progress`, `stop`, `release`, `space-needed` and `space-released`. Each may be lost, late or repeated:

- `progress` is only for display. It is dropped if its operation is unknown or its number is not higher than the last one.
- `changed`, `stop` and `release` only lead to reading the rows again.
- `space-needed` and `space-released` have a second way that needs no message (§8).

| Situation               | With BroadcastChannel       | Without it                                                                                 |
| ----------------------- | --------------------------- | ------------------------------------------------------------------------------------------ |
| Changes in another tab  | Within 1 s in a visible tab | At focus, visibility or page return, and when a watched operation ends (its lock is freed) |
| Progress of another tab | At most twice per second    | "In progress in another tab", without numbers                                              |
| Stored state            | Correct                     | Correct. Nothing above depends on messages                                                 |

All browsers with Web Locks also have BroadcastChannel, so the second column is for blocked or failing channels. F001's fallback through `localStorage` is not repeated here.

```mermaid
sequenceDiagram
    participant A as Tab A
    participant L as Web Locks
    participant R as models store
    participant B as Tab B
    A->>L: Hold operation lock, request work lock
    A->>R: Start
    A-->>B: changed, progress
    B->>R: Read: operation of tab A
    B->>L: Wait for its operation lock, holding nothing
    alt A finishes
        A->>R: Commit
        A->>L: Release
    else A closes or crashes
        L->>L: Released by the browser
    else B removes the model
        B->>R: Remove (installed and operation rows)
        B-->>A: stop
        A->>A: End worker, delete own entries
        A->>L: Release
    end
    L-->>B: Granted, released at once
    B->>R: Read again and show the stored state
```

_Proposed, not implemented._

## 7. Recovery and clean-up

```mermaid
flowchart TD
    A["Model list opened, or<br/>Smart Pen needs a model"] --> B["Read all rows"]
    B -->|Read failed| B1["Say so, offer Try again.<br/>Keep choice and files"]
    B --> C["Delete old preview rows.<br/>Apply revocations"]
    C --> D["Work out the states.<br/>Do files exist?"]
    D --> F{"Model list open, and<br/>work lock free?"}
    F -->|No| G["Not now. The current owner<br/>cleans up at its end"]
    F -->|Yes| H["Delete rows of abandoned operations"]
    H --> I["Protected = files named by installed rows,<br/>failed operations with an open tab,<br/>rows in a newer format"]
    I --> J["For each other entry"]
    J --> K{"Entry lock free?"}
    K -->|No| K1["Report: in use"]
    K -->|Yes| N["Read rows again.<br/>Still not named?"]
    N -->|Named| K2["Keep"]
    N -->|Not named| M["Delete, then look again"]
    M --> Q["Report: deleted,<br/>or could not be deleted"]
```

_Proposed, not implemented._

- **Not at app start.** Model state matters only in the list and when Smart Pen needs an engine. Revocations are applied there before anything can be used.
- **All clean-up holds the work lock,** so no operation can be writing or committing. An operation cleans up under the lock it already holds.
- **Who else deletes entries?** Only an operation, for entries it wrote itself and no longer needs.
- **A failed read never leads to a deletion.** If a row has an unknown format and its files cannot be read from it, clean-up deletes nothing in that run.
- **When an engine lets go,** its tab tries a clean-up without waiting. If the work lock is busy, the current owner does it later.
- **Honest report.** For example: "Removed 68 MB of model files. 1 file is still in use and will be removed later. The browser may need a while to free the space." If a size is unknown, only the number of files is given.

## 8. Space

| Situation     | New bytes needed                          | Already on the device meanwhile     | Highest use of model storage       |
| ------------- | ----------------------------------------- | ----------------------------------- | ---------------------------------- |
| First install | All files that no good stored copy covers | Shared and kept files               | Those and the new files            |
| Update        | Files that differ from the old version    | The whole old version               | Old and new version until clean-up |
| Repair        | Damaged and missing files                 | The damaged files, until the commit | Installed size and the new copies  |
| Retry         | Files that are not kept                   | Kept files                          | As the first attempt               |

If a kept or shared copy fails its check, the need grows. The space is then compared again before that file is requested.

1. **Estimates are advice.** Free space is `quota - usage` from the existing `estimateStorage()`. Too little gives a warning, and the person may continue. Below 256 MiB remaining, a warning explains that notes need space too.
2. **Checked twice:** before the confirmation, and after the work lock is granted. If the second result is worse and was not accepted, the operation ends with `space-low` before any request.
3. In Chromium this rarely helps: the reported quota is always the usage plus 10 GiB ([announcement](https://groups.google.com/a/chromium.org/g/blink-dev/c/7q0YGQNVkjs), also measured). The interface says "the browser reports", and the real protection is the handling of a full storage.

**Notes come first.** Note saves never wait for a model lock. If one fails because storage is full:

```mermaid
sequenceDiagram
    participant N as Note save (any tab)
    participant S as storageStatus.ts
    participant O as Tab with the operation
    N->>N: Save fails: storage is full
    N->>N: Content stays in memory. Try the journal
    opt Journal fails as well
        N->>N: Notice: changes exist only in this tab
    end
    N->>S: Report full storage
    S->>S: Hold the space-needed lock (shared)
    alt Message arrives
        S-->>O: space-needed
    else Message is lost
        O->>S: Sees the lock at the next file or before the commit
    end
    O->>O: End the operation (notes-first), keep nothing
    O->>O: Try to delete own entries, then release the work lock
    S->>S: Work lock is free, or space-released arrived
    S->>N: Retry once with the checked save of F001
    alt Saved
        N->>S: Release the space-needed lock, clear the notice
    else Still full
        N->>N: Content stays in memory. Retry stays available
    else Another tab saved a newer version
        N->>N: Conflict notice of F001. Nothing overwritten
        N->>S: Release the space-needed lock
    end
```

_Proposed, not implemented._ The model part of this code loads only after such a failure.

- **The journal can fail too.** It uses `localStorage`, which has its own limit and can be full or blocked. Today's code already keeps the content in memory then, warns with "These changes exist only in this tab. Don’t close it. Export or copy them.", offers Retry in the status bar and asks before the page closes. F004 keeps all of this and promises no more. It adds that the notice disappears after everything was saved (S5).
- **What can be lost:** when both writes failed and the tab crashes, is ended by the system, or is closed in spite of the question, the unsaved changes are gone. No design inside the browser can prevent this while it refuses all writes.
- **The retry is an ordinary save.** It calls the same `flush` and title save as the Retry button, with the newest content. The revision check, generation check and conflict rules of F001 apply. It runs once for each ended operation, not in a loop. Saves that wait for a conflict decision are not repeated.
- **Why a lock as a signal?** A stored flag could fail for the same reason as the note, and a message can be lost. A held lock needs neither, is visible in every tab, and disappears with its tab.
- **How strong is this?** An operation looks for the signal when it gets the work lock, before and after each file, and before the commit. In the middle of a large file only the message or a failing own write stops it. Files kept by a failed operation have no such point: their tab drops them at the message or when it gets focus.
- **How long is it held?** Until no save of the tab fails because of full storage any more. Meanwhile a new operation ends with `notes-first` before any request.
- **When it ends:** the waiting tab requests the work lock in shared mode and lets go at once, so it notices the end without a message.

**Persistent storage** applies to the whole site and protects the notes much more than the models. Settings already
offers it. F004 only points to it, because some browsers ask the person a question, and that question should not
appear unexpectedly during a download.

## 9. Interface

It stays in Settings › Recognition models, uses existing controls (`Progress`, `AlertDialog`, buttons, state chips) and existing colour
variables. No new component library and no new colours.

```text
Recognition models                                                    [×]
┌──────────────────────────────────────────────────────────────────────┐
│ Recognition runs on this device. Models are optional and are only    │
│ downloaded when you choose one.                                      │
└──────────────────────────────────────────────────────────────────────┘
INSTALLED                                       Models use 68 MB [Clean up]
┌──────────────────────────────────────────────────────────────────────┐
│ Native recognition   ✓ Available                               [Use] │
├──────────────────────────────────────────────────────────────────────┤
│ Example Small   ↓ Downloading update                [Cancel] [···]   │
│ ███████████░░░░░░░░░░░░░░░░  28 MB of 68 MB received · 41%           │
│ Version 1 is installed and active. It stays usable.                  │
│ ▸ Details                                                            │
├──────────────────────────────────────────────────────────────────────┤
│ Example Line   ⚠ Corrupted                        [Repair] [Remove]  │
│ 1 of 2 files is damaged. Also used by Example Small.                 │
│ Your notes are not affected.                                         │
└──────────────────────────────────────────────────────────────────────┘
AVAILABLE
┌──────────────────────────────────────────────────────────────────────┐
│ Example Base   ⟳ Checking files                             [Cancel] │
│ ██████████████████░░░░░░░░░  214 MB of 340 MB checked · 63%          │
│ You can close Settings and keep writing. Keep this tab open.         │
├──────────────────────────────────────────────────────────────────────┤
│ TrOCR Small INT8   🔒 Approval required                              │
│ About 65 MB · Error rate 4.22% (published, original model)           │
│ ▾ Details                                                            │
│   Licence      Under review. …                                       │
│   Accuracy     Published: 4.22% on IAM, original model, not this file│
│                Measured by Paperleaf: not yet                        │
│                Results from different tests cannot be compared.      │
│   Memory       Not measured                                          │
│   Source       microsoft/unilm TrOCR ↗                               │
└──────────────────────────────────────────────────────────────────────┘
Preview mode …                                                  [ off ]
```

The real interface uses Lucide icons, not emoji. `[···]` holds Check files and Remove.

```text
┌ Download Example Base? ────────────────────┐   Narrow (320 px)
│ Download    340 MB, from models.example    │   ┌─────────────────────────┐
│ Licence     MIT ↗                          │   │ Example Base            │
│ Space       The browser reports 2.1 GB free│   │ ↓ Downloading           │
│                                            │   │ ██████░░░░░░░░          │
│ The host can see your IP address. Your     │   │ 142 MB of 340 MB · 41%  │
│ notes and handwriting are never sent.      │   │ [Cancel]                │
│                    [Cancel] [Download]     │   └─────────────────────────┘
└────────────────────────────────────────────┘
```

| Main state        | Chip                                    | Text                                                                  | Actions                       |
| ----------------- | --------------------------------------- | --------------------------------------------------------------------- | ----------------------------- |
| Not installed     | Not installed                           | Size, error rate                                                      | Download                      |
| Approval required | Approval required, Withdrawn or Blocked | Licence note, or the security reason                                  | None                          |
| Incompatible      | Incompatible                            | What is missing                                                       | None                          |
| Queued            | Waiting                                 | Another model operation is running, or "Waiting for another tab"      | Cancel                        |
| Downloading       | Downloading                             | Received bytes, total, percent                                        | Cancel                        |
| Verifying         | Checking files                          | Checked bytes, total, percent                                         | Cancel                        |
| Installing        | Installing                              | Text, no percentage                                                   | None                          |
| Cancelling        | Cancelling                              |                                                                       | None                          |
| Ready             | Ready, or Ready · Active                | Version, size, last check. Withdrawn note, failed or available update | Use or Turn off, Update, more |
| Failed            | Failed                                  | Reason and what to do                                                 | Try again, Dismiss            |
| Corrupted         | Corrupted, or Needs a check             | How many files, which other models, notes are safe                    | Repair or Check files, Remove |
| Missing           | Files missing                           | The browser removed the files                                         | Download again, Remove        |
| Offline (any)     | Unchanged                               | You are offline. Downloads need a connection                          | Download disabled             |

- **Remove is available during an update or repair.** The question then says: "This also stops the update."
- **Cancel came too late:** "The installation had already finished." with Remove as an action.
- **Stable layout.** The action area and a status line under the name have a reserved minimum height, so starting or finishing an operation does not move the rows below. Models move between "Installed" and "Available" only when the list is opened again, not under the pointer.
- **No flicker.** Checking and installing appear only after 300 ms. The number area uses tabular figures.
- **Focus.** When an action disappears, focus goes to the action that replaces it, or else to the model's heading.
- **Announcements.** One polite live region reports stage changes and results. The progress bar has a name and a value.
- **Disabled actions** have a visible reason, not only a `title`.
- **Notification.** The tab that started the operation shows one at the end, also when Settings is closed.
- **Settings › Storage and backup** gets one line: "Recognition models: 68 MB", with a link to the list.

## 10. Use by an engine

```ts
type EngineValidity =
  | 'current'
  | 'outdated' // updated, removed or installed again
  | 'unsafe' // revoked, damaged, in doubt, or a file was replaced by a repair
  | 'unknown' // the database could not be read

interface OpenModel {
  readonly version: string
  /** Fixed when the model is opened. */
  readonly identity: { installationId: string; revision: number; entries: readonly string[] }
  /** Streams a file. Fails at the end if the size is wrong, so use the data only after that. */
  read(name: string): Promise<ReadableStream<Uint8Array>>
  /** Compares the identity with the rows stored now. */
  validity(): Promise<EngineValidity>
  /** Lets go of the files, marks the model as in doubt and asks for a full check. */
  reportLoadFailure(): Promise<void>
  release(): void
}
declare function openModel(id: string, options?: { verify?: 'size' | 'full' }): Promise<OpenModel>
```

F005 will call this. Until then, a small test engine is its only user.

**`validity()`** reads the installed row and the block row in one transaction. A block for the revision gives "unsafe", also when the row was already deleted. So does a revocation in the
catalog of this build. Then the row must exist with the same `installationId` and revision, otherwise the engine is "outdated". Damage, doubt or a different entry gives "unsafe": a repair replaces an entry only because it was damaged or missing. Messages only make a tab look sooner.

```mermaid
sequenceDiagram
    participant S as Smart Pen
    participant E as Engine (version 1)
    participant R as models store
    S->>R: validity
    R-->>S: current
    S->>E: Recognise
    Note over R: Meanwhile: update, removal,<br/>reinstallation, repair or revocation
    E-->>S: Result (never interrupted)
    S->>R: validity
    alt current
        S->>S: Use the result, keep the engine
    else outdated
        S->>S: Use the result
        S->>E: Release
    else unsafe or unknown
        S->>S: Drop the result, keep the ink, tell the person
        S->>E: Release
    end
    Note over S: The next recognition opens<br/>the installed version, if any
```

_Proposed, not implemented._

| Change after the engine opened version 1         | Installed then                        | Validity                  | Next recognition             |
| ------------------------------------------------ | ------------------------------------- | ------------------------- | ---------------------------- |
| Update to version 2                              | Version 2, new installation ID        | Outdated                  | Opens version 2              |
| Removal                                          | Nothing                               | Outdated                  | Native recognition, or none  |
| Removal, then version 1 again                    | Version 1, **new installation ID**    | Outdated                  | Opens the new installation   |
| Update, then removal                             | Nothing                               | Outdated                  | Native recognition, or none  |
| Update, then removal, then version 2 again       | Version 2, new installation ID        | Outdated                  | Opens version 2              |
| Revocation, also after an update or removal      | Nothing up to the blocked revision    | Unsafe                    | Not possible with this model |
| Update to version 2, then only version 1 revoked | Version 2                             | Unsafe for the old engine | Opens version 2              |
| Shared file found damaged                        | Marked as damaged                     | Unsafe                    | After repair                 |
| Shared file repaired                             | Same installation ID, **other entry** | Unsafe for the old engine | Opens the repaired file      |
| Database cannot be read                          | Unknown                               | Unknown                   | Not until it can be read     |

If no recognition is running, an engine that is told about a change is released at once. Without a message, this happens before its next recognition or after the existing 60 s without use. Switching between models keeps today's order: end the old engine, then start the new one.

## 11. Performance

| Area            | Known today                                                                      | Limit                                                   | Baseline still needed (T1)                          |
| --------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------- |
| Start           | Initial JS 199,677 B and CSS 21,510 B gzip. Model code is not in the first files | NFR-1: +0.5 kB, no access                               | Fresh production build before the first change      |
| Settings chunk  | 16,090 B gzip                                                                    | NFR-2: +8 kB                                            | Same                                                |
| Worker          | Hash 2,679 B gzip                                                                | NFR-2: 6 kB                                             | None                                                |
| Pipeline memory | Storing alone: about +66 MiB over the idle browser, one valid run                | NFR-3: +100 MB (95.4 MiB), growth +30 MB (28.6 MiB)     | Complete pipeline, 64 MiB and 338 MiB, all browsers |
| Hash            | 127 MiB/s, state below 1 KiB plus one chunk                                      | None                                                    | A processor slowed 4 times                          |
| Storing         | 338 MiB in 6.6 to 7.8 s with a local server                                      | None                                                    | Without the hash in the stream                      |
| Reading back    | 338 MiB in 2.8 and 5.2 s                                                         | NFR-7: reported                                         | All browsers                                        |
| Commit          | Not measured                                                                     | None                                                    | 20 commits                                          |
| Cancelling      | 3 to 6 ms until the write failed                                                 | NFR-4: 100 ms and 500 ms. After 2 s the worker is ended | From the click                                      |
| Disk use        | 358 MiB for 338 MiB, including profile growth                                    | NFR-6: +10%                                             | Highest use during install, update and repair       |
| Recognition     | No engine                                                                        | F005                                                    | F005                                                |

The method is in [plan §4](implementation-plan.md#4-measurements). Download, storing, reading back and commit are reported separately and as a complete
pipeline. Reading back adds a few seconds to large models compared with revision 1. In exchange, one check covers all cases, and it proves what is really stored.
For devices with less memory, the important property is that memory does not grow with the file.

## 12. Risks and trade-offs

| Risk                                                     | Consequence                                 | Answer                                                                                        |
| -------------------------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------- |
| No candidate may ever be approved                        | The feature has no visible use              | It is still required for F005. The interface is honest                                        |
| Safari may buffer a whole file when writing to the cache | High memory with large models               | T1, if a Mac is available. Otherwise listed as not tested, with a size warning until measured |
| Damage that keeps the size after installation            | Wrong text or a failed engine until a check | Documented (§5.3), decision Q6                                                                |
| Interrupted 250 MB file starts again                     | Wasted data on poor connections             | Accepted (§4.4)                                                                               |
| One operation at a time                                  | A check waits for a long download           | Accepted. It removes a whole group of races. Remove and cancel never wait                     |
| Revocation needs an app update                           | An unsafe model stays usable on an old app  | Documented (spec §7). A list on a server would add a dependency that the project excludes     |
| A lost `stop` message                                    | Some bytes downloaded for nothing           | Accepted. Nothing can be installed                                                            |
| The hash library is compromised                          | Wrong check results                         | Exact version and lockfile. Unit tests compare it with the browser's SHA-256                  |
| Leftovers use space until the list is opened             | Temporary loss of space                     | Accepted, to keep the start free of model work                                                |

**Rejected:** one entry per hash (destroys valid files in Firefox); hashing the incoming stream as the only check (says nothing about the stored bytes); raising the coordination version (stops note saves in older tabs); stealing
locks (the old owner may still write); a service worker for downloads (it can be stopped at any time, and F008 owns it); the Background Fetch API (not in Firefox and
Safari); storing progress in IndexedDB (many writes, only useful for resuming).

## 13. Documentation after implementation

The diagrams above become current behaviour only when built. Then
[architecture.md](../../docs/architecture.md), the Archify sources of `model-management-flow`,
`database-relationships`, `component-architecture` and `system-architecture`, and the codebase guide are updated (T14). Document storage and
handwriting do not change.

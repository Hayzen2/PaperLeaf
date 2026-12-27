# Verification

Playwright uses at most two workers. Run browser tests
only through the guarded `npm run test:e2e -- <spec>` command.

A server that already runs on port 4173 is reused, whatever it serves. If another
program uses that port, set `PLAYWRIGHT_PORT` to a free one.

Test files moved in the codebase cleanup below. Older sections keep the paths
that were used when their results were recorded. The current layout is in the
[codebase guide](codebase-guide.md).

## Ink input: results

Same branch, after the software changes. All input was simulated. **Physical mouse, pen, tablet and
touchscreen tests are still pending**, so nothing here says how a real device behaves.

| Check                                                      | Result                                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------------ |
| `npm run check`                                            | Passed, 390 of 390 Vitest tests                                    |
| `npm run build`                                            | Passed, entry 200.87 kB gzip (+0.86, limit +1)                     |
| Full Playwright suite, once, 2 workers, development server | 197 of 206. The other 9 are explained below                        |
| `multi-tab.spec.ts` alone, development server              | 36 of 36, with the test that needs this server                     |
| `npm run test:e2e -- .../performance/ink.spec.ts --headed` | 11 of 11 in each of three runs, 10 of 11 in a later one, see below |

One test in `multi-tab.spec.ts` imports a source file, so it can only pass on the development server.

### The full suite

It ran once, with approval, on the final code. Every ink, editor, library and visual test passed.

- **One functional test failed.** "large notebook revalidates only loaded pages" waits 5 seconds for the
  first page of 300. A cold or busy development server needs longer, also with 3 pages. The test passes
  on a warm server. In 28 starts per build, taken in turns, the page appeared after 2.80 and 2.86 s
  (medians) in the old build and 2.86 and 2.89 s in the new one, so loading did not get slower.
- **Eight tests in the performance specs missed their time limits.** They ran on the development
  server, without a window, beside another worker. These are not valid measurements. Repeated alone on
  production builds:

| Spec              | Old, runs 1 and 2 | New, runs 1 and 2 |
| ----------------- | ----------------- | ----------------- |
| `library-scale`   | 3 of 4, 2 of 4    | 1 of 4, 4 of 4    |
| `performance/ink` | -                 | 10 of 11          |

The library limits are missed at random in both builds on this computer, with single moves of up to 1.1 s
in the old one. The library code did not change.

In the ink run all time limits were met: finishing 15 ms drawn and 28 ms presented, writing 0.9 ms,
panning 2.2 ms and pinching 11 ms (p95). The memory test "repeated work on a full page" ran out of its
6 minutes. Of three repeats, two passed in 2.4 minutes with 1.7 and 2.3 MB, and one ran out of time
again. The same 55 rounds were then timed step by step, twice per build: 269 and 143 s in the new build,
238 and 207 s in the old one. No step took over 4 seconds and the rounds did not get slower. See
"The test that ran out of time" below for what was found later.

### Before and after

The old build (`6e16ffd`) and the new one took turns, three full runs each, on the computer described
below. It was in normal use, not idle. After the tests, CPU load was 9 to 62%, and 1.0 to 2.6 GB of
memory was free. Every run is listed. Times are median / p95 / maximum in ms.

| Target                                      | Old, runs 1 to 3                                       | New, runs 1 to 3                               | New |
| ------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------- | --- |
| Script per frame, writing: median 8, p95 16 | 0.4 / 2.0 / 31, 0.5 / 28 / 64, 0.6 / 27 / 60           | 0.4 / 0.7 / 11, 0.5 / 0.7 / 10, 0.5 / 0.7 / 12 | Met |
| Pointer up to frame drawn: p95 50           | 15 / 28 / 31, 32 / 39 / 74, 30 / 37 / 76               | 10 / 13 / 22, 8 / 14 / 21, 7 / 13 / 21         | Met |
| Same, until presented: p95 50 (provisional) | 201 / 379 / 823, 448 / 472 / 513, 452 / 474 / 534      | 18 / 24 / 821, 16 / 31 / 821, 15 / 23 / 32     | Met |
| The two rows above, measured again: drawn   | 15 / 18 / 30, 30 / 37 / 103, 30 / 41 / 68              | 8 / 13 / 13, 8 / 13 / 22, 8 / 12 / 20          | Met |
| Measured again: presented                   | 197 / 223 / 227, 455 / 505 / 751, 451 / 493 / 681      | 17 / 21 / 27, 16 / 22 / 41, 16 / 22 / 38       | Met |
| Tasks over 50 ms in 60 s of writing: none   | 0, 2, 1                                                | 0, 0, 0                                        | Met |
| Script per frame, panning: p95 16           | 0.8 / 1.1 / 4, 1.2 / 1.7 / 6, 1.3 / 1.8 / 9            | 1.3 / 1.8 / 8, 1.3 / 1.7 / 8, 1.1 / 1.7 / 6    | Met |
| Script per frame, pinching: p95 33          | 46 / 469 / 556, 61 / 1,579 / 1,579, 78 / 1,416 / 1,416 | 5.0 / 6.8 / 11, 5.1 / 6.9 / 13, 5.2 / 7.5 / 37 | Met |
| Largest canvas: 8 million pixels            | 8.0, 8.0, 8.0                                          | 8.0, 8.0, 8.0                                  | Met |
| Undo, 100 strokes on a page: 10 MB          | 76.5, 76.7, 76.7                                       | 1.1, 1.1, 0.9                                  | Met |
| Undo, 100 strokes in a typed note: 10 MB    | 88.4, 88.9, 88.9                                       | 1.7, 1.6, 1.7                                  | Met |
| 50 rounds of work, full page: 5 MB          | 106.5, 113.2, 113.2                                    | 1.4, 1.6, 0.9                                  | Met |
| 50 rounds of work, blank page (comparison)  | 1.6, 1.3, 1.3                                          | 1.3, 1.3, 1.3                                  | -   |

Share of the time spent in pauses over 50 ms between presented frames, which has no target:

| Action   | Old, runs 1 to 3 | New, runs 1 to 3 |
| -------- | ---------------- | ---------------- |
| Writing  | 36, 78, 76%      | 0, 0, 0%         |
| Panning  | 0, 0, 0%         | 1, 0, 0%         |
| Pinching | 99, 99, 100%     | 0, 0, 0%         |

Canvas memory at pixel ratio 2 is 27 MB at the start (41 before), and still 61 MB at 200% zoom and 31 MB
after scrolling away. There was one live canvas and none was left behind. No test left extra documents
or event listeners.

### A mistake in the measurement

In two runs one stroke of 50 seemed to be presented after 821 ms, about when the next stroke started.
The browser had handled that pointer up inside a frame that had already begun. The test waited for the
following frame, which showed nothing new. The test now uses the first frame that is committed after
the pointer up. In two recorded traces this agrees with the browser's own mark for a presented event for
100 of 100 strokes, and the longest time was then 32 ms, not 821. The finishing test was then repeated for
both builds. The first values stay in the table.

Old and new builds use the same test file, test data and helper. Only the address differs. The helper was
also compared with the browser's marks on both builds: 25 of 25 strokes agree in the new
one, and 46 of 50 in two runs of the old one. The four others
come from one run in which the old build was far behind. "The four unmatched strokes" below explains them.

After these measurements the eraser was corrected: a wide, fast eraser could skip strokes in an area
enlarged to 300%. The later ink run above used the corrected build.

### Mouse input automated through Windows

**This is not a physical test.** A script sent mouse and keyboard input through the Windows `SendInput`
function to Chrome 159.0.8154.113 with a new, empty profile, a 1400 × 840 window at 200% scaling and the
production build. The browser received it as trusted mouse events. No person held a mouse or judged the
result, so the mouse row R1 in the hardware matrix stays pending.

| Scenario                      | Result | Notes                                                                                  |
| ----------------------------- | ------ | -------------------------------------------------------------------------------------- |
| M1 Slow and fast writing      | Passed | 35 strokes, then 20 undone one by one                                                  |
| M3 Dots and short strokes     | Passed | All 20 drawn and stored                                                                |
| M4 Tools and themes           | Passed | Same ink in light and dark. How it looks was not judged by a person                    |
| M5 Eraser, Undo and Redo      | Passed | No eraser end on a mouse                                                               |
| M6 Lasso, and keys elsewhere  | Passed | Only the circled stroke moved. Found a fault in Rename, see below                      |
| M7 Leaving the page or window | Passed | Alt+Tab during a stroke, 5 times. No stroke got stuck                                  |
| M11 Zoom and scroll           | Passed | Ink within 0.7 px of the pointer at 50, 100, 150 and 200%                              |
| M12 Resizing, paper size      | Passed | Within 0.5 px. No second screen was available                                          |
| M13 Moving between pages      | Passed | Every stroke stayed on its page                                                        |
| M14 Zoomed typed note         | Passed | Within 0.6 px, also with the area at 300%. Used 70%: the zoom buttons cannot reach 75% |
| M15 Save and reopen           | Passed | Same pixels after a reload and after restarting Chrome                                 |
| M16 Change in another window  | Passed | The conflict was shown and both versions kept. The other window used simulated input   |
| M17 Toolbar sizes and docks   | Passed | Page widths 1283, 771 and 500 px. Chrome windows cannot be 320 px wide                 |
| M18 Hover and other buttons   | Passed | No marks from hovering, or from the right and middle buttons                           |

M4, M6, M13 and M14 first stopped. For M4, M13 and M14 the cause was a mistake in the script: a color
threshold, waiting for a page that was not drawn yet, a zoom of 75% and waiting for a missing label. They
passed after the script was corrected. The app was not changed.

M6 stopped at a real fault, which is **still open**. Rename in the right-click menu of the library tree
opens the name field without focus, so typing does nothing until the field is clicked. Delete can then act on
the item and not on the name. The old build does the same, with and without selected strokes, so it is
older than this branch. The rest of M6 was completed by clicking the field first.

### The test that ran out of time

"Memory after repeated work on a full page" has a limit of 6 minutes and had reached it in 2 of 4 runs.
The limits were not changed.

- The unchanged test then passed 4 of 4 times, in 1.6 to 2.5 minutes, adding 0.8 to 1.5 MB (limit 5).
- Four runs of the same 55 rounds with every step timed took 71, 90, 90 and 115 s. Measuring the memory
  took about 0.7 s of that, so the test itself adds no delay. No step stalled.
- 20 rounds were timed with extra load on the computer, one run each:

| Extra load                    | New build | Old build |
| ----------------------------- | --------- | --------- |
| None                          | 22 s      | 81 s      |
| 12 processes using the CPU    | 52 s      | 92 s      |
| Another window using graphics | 54 s      | 104 s     |

The same build needs 2.4 times as long when something else uses the computer. This points to competition for
the computer, not to a fault in the app or the test: there is no stall, no memory growth, and the new
build was faster than the old one under each load. **It is not proven.** The timeout did not happen
again, and neither load alone was enough to reach 6 minutes. Each round draws the full page several times,
which makes the test sensitive to load. See F020 in [tasks.md](tasks.md).

### The four unmatched strokes

The comparison was wrong, not the measurement. It took the first event the browser reported as
presented after the commit. When the old build is far behind, that report can belong to an older frame that was still
waiting. The recorded data of the first run was not kept, so the situation was created again with shorter
pauses and extra graphics load. The time was then compared with the browser's own record for that exact pointer up.

| Run (25 strokes each)         | Helper has a time | Same as the browser's record | Same as the earlier comparison | Presented, median |
| ----------------------------- | ----------------- | ---------------------------- | ------------------------------ | ----------------- |
| Old, 800 ms pauses            | 25                | 25 of 25                     | 25                             | 506 ms            |
| Old, 800 ms, graphics load    | 25                | 25 of 25                     | 25                             | 608 ms            |
| New, 800 ms, graphics load    | 25                | 25 of 25                     | 25                             | 18 ms             |
| Old, 250 ms                   | 24                | 24 of 24                     | 10                             | 532 ms            |
| Old, 250 ms, graphics load    | 23                | 23 of 23                     | 12                             | 503 ms            |
| New, 250 ms, graphics load    | 25                | 25 of 25                     | 25                             | 15 ms             |
| Old, no pauses, graphics load | 4                 | 4 of 4                       | 1                              | 2,719 ms          |

Every time the helper gave is right. What remains uncertain:

- The original four strokes could not be examined again. The same kind of mismatch was reproduced, not
  those strokes.
- 24 strokes, all in the old build, have no time, because their frame was not presented before the recording
  ended. The real times are longer, so the old build's values in such runs are too good.
- A stroke without a time is counted in the result but not in the percentiles. The test fails if more than
  2 of 50 are missing.

### Limits of these results

- One computer, one browser version and simulated input. The baseline runs below used the older way of
  matching frames, as did the first full runs here.
- "Presented" is the time the browser reports. It is not the delay between a pen and the screen, which
  needs a real device and a camera.
- An erase, move, Undo, remote change or zoom still draws the whole page once. On a full page the screen
  can pause for that moment, as before. No target covers it. See F020 in [tasks.md](tasks.md).
- Holding Space to pan can also scroll the page if nothing in the page has focus. This is older than
  this branch and was not changed. See F021.

## Ink input: baseline

Branch `feat/003-ink-input-hardware-verification`, before any change to the app. These are
the results of the old code, to compare later builds with. All input was simulated.
**Nothing has been tested on a physical mouse, pen, tablet or touchscreen yet.**

| Check                                                      | Result                                                          |
| ---------------------------------------------------------- | --------------------------------------------------------------- |
| `npm run check`                                            | Passed, 238 of 238 Vitest tests                                 |
| `npm run build`                                            | Passed, entry 200.01 kB gzip                                    |
| `npm run test:e2e -- .../ink/input-devices.spec.ts`        | 2 of 2, against the production build and the development server |
| `npm run test:e2e -- .../performance/ink.spec.ts --headed` | 11 of 11 in each of three runs. It had no limits at that time   |

### Conditions

ASUS Zenbook UX3402ZA, Core i7-1260P, 16 GB RAM, Intel Iris Xe (driver 32.0.101.7088), 90 Hz
screen, Windows 11 build 26300, power connected, balanced power plan. Playwright's Chromium
161.0.8219.4, headed, graphics acceleration on, 1280 × 900, pixel ratio 1. The build is
commit `6e16ffd` of `main`, served with `vite preview`, with a page of 500 strokes of 40 points.

The computer was **not idle**: editors, a browser and another project's server stayed open. CPU
load was mostly 10 to 50% after each test, with single values of 72 and 95%, and 1.3 to 3.0 GB of
memory was free. Run 3 was about twice as fast as runs 1 and 2 in the graphics-heavy tests. Final
builds must be compared by alternating with the baseline build, not with this table alone.

### Results

Times are median / p95 / maximum in ms.

| Target                                      | Run 1             | Run 2            | Run 3            | Result |
| ------------------------------------------- | ----------------- | ---------------- | ---------------- | ------ |
| Script per frame, writing: median 8, p95 16 | 0.5 / 47 / 80     | 0.7 / 53 / 84    | 0.5 / 6 / 40     | Missed |
| Pointer up to frame drawn: p95 50           | 37 / 52 / 72      | 36 / 46 / 89     | 21 / 28 / 46     | Missed |
| Same, until the frame is presented          | 566 / 819 / 934   | 572 / 767 / 837  | 271 / 343 / 822  | Missed |
| Tasks over 50 ms in 60 s of writing: none   | 23, longest 3,924 | 8, longest 3,022 | 2, longest 52    | Missed |
| Script per frame, panning: p95 16           | 1.4 / 2.1 / 9.1   | 1.4 / 1.9 / 7.4  | 1.2 / 1.7 / 6.8  | Met    |
| Script per frame, pinching: p95 33          | 96 / 950 / 950    | 79 / 584 / 584   | 46 / 679 / 1,129 | Missed |
| Largest canvas: 8 million pixels            | 8.0               | 8.0              | 8.0              | Met    |
| Undo, 100 strokes on a page: 10 MB          | 76.7              | 76.7             | 76.5             | Missed |
| Undo, 100 strokes in a typed note: 10 MB    | 88.9              | 88.9             | 88.4             | Missed |
| 50 rounds of work, full page: 5 MB          | 112.8             | 112.9            | 109.5            | Missed |
| 50 rounds of work, blank page (comparison)  | 1.6               | 1.3              | 1.3              | -      |

Rendered frames have no target. Time between presented frames, with the pen or finger down:

| Action   | Run 1                           | Run 2                          | Run 3                            |
| -------- | ------------------------------- | ------------------------------ | -------------------------------- |
| Writing  | 11 / 487 / 489, 93% frozen      | 11 / 454 / 490, 93% frozen     | 11 / 22 / 325, 55% frozen        |
| Panning  | 11 / 21 / 33, 0% frozen         | 11 / 11 / 44, 0% frozen        | 11 / 11 / 44, 0% frozen          |
| Pinching | 53 / 2,082 / 2,082, 100% frozen | 10 / 1,891 / 1,921, 99% frozen | 289 / 1,075 / 1,899, 100% frozen |

"Frozen" is the share of that time spent in pauses over 50 ms between frames.

Sample counts per run: writing 78 to 413 frames in 19 strokes, finishing 50 strokes, panning 863 to
900 frames, pinching only 13 to 20 frames in 10 seconds, because hardly any were drawn. Memory
values are one per run.

Canvas memory was the same in every run. At pixel ratio 2 it is 41 MB at the start, 61 MB at 200%
zoom and 31 MB after scrolling away. There was one live canvas, at most two finished ones, and
none left behind. No test left extra documents or event listeners.

### What the numbers show

- **The screen freezes after each finished stroke on a full page.** The app redraws all 500 strokes.
  Its own script takes little time, but the graphics card is then busy for about 0.3 to 0.6
  seconds, and no frame appears meanwhile. New ink stays invisible until then. A page outside the
  app that draws the same 500 strokes froze for 270 to 490 ms in this Chromium and 345 to 560 ms in
  Chrome 159. Drawing only one new stroke gave 11 to 13 ms in both.
- **Script time and drawn frames hide this.** A frame counts as drawn before the graphics card has
  finished it. The time until it is presented is therefore recorded as well.
- **The longest tasks are waits.** In a task of 3.9 seconds the event handler ran for 49 ms. The rest
  fits waiting for the graphics card, but the trace does not name the cause.
- **Pinching redraws the full page for every zoom step** and shows about one to three frames a second.
- **The memory growth is Undo.** Each step keeps a full copy of the page. The same work on a blank
  page adds 1.3 to 1.6 MB, so there is no sign of another leak.

### Limits

- The browser's own long task observer reported fewer tasks than the trace (15, 5 and 1 against 23, 8
  and 2). The table uses the trace. A separate check with three slow tasks of known length found and
  labelled all three.
- Saving caused no task over 50 ms. During 60 seconds of writing without a pause of 0.6 seconds, only
  the recovery journal was written, about every 5 seconds. The document itself is saved after a pause.
- Presentation times come from the browser. They are not the delay from pen to screen.

## Codebase cleanup

Branch `refactor/codebase-organization`: source and tests were reorganized,
large modules split and comments shortened. No intended change to behaviour,
stored data or backup formats. This is not a feature.

| Check                                             | Result                                                                                                            |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `npm run check`                                   | Passed, 238 of 238 Vitest tests in 39 files                                                                       |
| `npm run build`                                   | Passed, entry 200.01 kB gzip (201.68 kB before)                                                                   |
| Workspace and multi-tab specs                     | 34 of 34                                                                                                          |
| Library, library-bulk and tree-rename specs       | 36 of 36                                                                                                          |
| Notebooks, handwriting and visual specs           | 15 of 15, visual baselines unchanged                                                                              |
| Responsive, note-editor and writing specs         | 11 of 11                                                                                                          |
| Performance: library-scale and save-latency specs | 4 of 4 and 1 of 1                                                                                                 |
| 27 screens, old build against new build           | Same accessible content. Up to 24 pixels differ by at most 2 of 255, as they do between two runs of the old build |

The specs ran in separate targeted runs, not as one full Playwright run. After the
rename fix below, only the checks, the build and the library and multi-tab specs
ran again.
Playwright finds the 91 earlier tests and 10 new ones, in 13 files. The save
timing test has its own file.

One test changed besides its imports:

- The long random ordering test has a 20 second limit instead of 5. It does 150
  rounds of real transactions, which takes 1 to 2.5 seconds alone but more than 5
  seconds when other test files ran at the same time, also before the cleanup.
  The workload and assertions did not change, and old and new code take the
  same time.

### Rename interrupted by a move

"Remote moves and renames keep the selection" failed during the cleanup. The
test was right: it found a fault in the app that was there before.

- **Cause.** When an update changes the order of the tree, the row's element
  moves and the browser takes focus away from it. The name field treated this
  as leaving the field, so it closed and saved the half-typed name. A focused
  row lost focus the same way, so F2 did nothing.
- **Effect of the cleanup.** The rename code did not change, and the three main tests
  also fail on the original code. The production build takes as long as before
  to draw the first move (median 20 ms, 10 samples each). The development server,
  which the tests use, went from 20 to 27 ms, because the bulk code is now in
  more files (28 requests instead of 21). That made the test lose the race
  in 6 of 6 runs instead of 1 of 6.
- **Fix.** The tree keeps focus, the typed name and the caret through an update.
  It opens a closed folder, scrolls, or keeps a search result when needed to
  show the item. If the item is deleted or in the Trash, the rename ends and
  nothing is saved. Finishing a rename still uses the checked save, so a name
  changed in another tab is not overwritten.
- **Tests.** `tree-rename.spec.ts` has 10 tests. Before the fix, 8 of the first 9
  failed; the ninth checks normal use. The tenth, about search, was added with
  the fix. Six race tests, including the original one without any added wait,
  passed 10 times in a row (60 of 60).
- **Limits.** If the item is trashed in another tab, the typed name is dropped
  without a message. An unfinished input method composition may end when the row
  moves; this was not tested. Both are tracked as F018.

### Bundle and save timing

Lazy chunks changed by less than 1 kB gzip, except Settings (13.93 to 16.20 kB)
because each section is now its own component. Startup loads the same files.

The 1 MB save still misses its target of at most 20% extra at p95, as it did
before the cleanup. The follow-up after F010 is unchanged.

Timings are median / maximum in ms, from one run before and one after against
the development server. Differences are within the variation between runs, so
they do not show that the code became faster.

| Measurement                         | Before    | After     |
| ----------------------------------- | --------- | --------- |
| Toggle one item                     | 52 / 56   | 30 / 54   |
| Select all in the tree              | 36 / 57   | 28 / 42   |
| Tags on 1,000 notes                 | 510 / 616 | 290 / 307 |
| Move 1,000 notes into a folder      | 441 / 623 | 279 / 296 |
| Move one note, flat library, folder | 5 / 324   | 4 / 5     |

Before the cleanup, library-scale failed 2 of 4 tests on this computer: the
toggle median was over 50 ms and one folder move took 324 ms.

## Completion records

F001 and F002 are complete and merged into `main`, F001 first. GitHub Actions
ran `npm ci`, `npm run check` and `npm run build` on Ubuntu with Node 22 for
each pull request and again on `main` after each merge. All runs passed.

| Feature                    | Pull request                                      | Merge commit                               | CI on the pull request                                                  | CI on `main` after the merge                                                                   |
| -------------------------- | ------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| F001: Multi-tab Editing    | [#1](https://github.com/Hayzen2/PaperLeaf/pull/1) | `53944c6a2b7d499dc349e0c82eb86e761a54db9b` | [Passed](https://github.com/Hayzen2/PaperLeaf/actions/runs/50997839207) | [Passed](https://github.com/Hayzen2/PaperLeaf/actions/runs/50998099382)                        |
| F002: Library Bulk Actions | [#2](https://github.com/Hayzen2/PaperLeaf/pull/2) | `3bf915fe3a86b3989024f5ce34bf7b54a5e9986d` | [Passed](https://github.com/Hayzen2/PaperLeaf/actions/runs/50998358560) | [Passed](https://github.com/Hayzen2/PaperLeaf/actions/runs/50998639214), 238 of 238 unit tests |

CI does not run Playwright, and the full Playwright suite was not run for
either feature. Relevant browser specs passed locally before the merges: 52 of
52 for F001 and 72 of 72 for F002.

Open after the merges:

- The user approved two exceptions to the 100 ms single-item target of F002,
  which is unchanged: the index repair after a schema v3 build wrote (210–632
  ms) and rebalancing about 10,000 identical positions (about 0.8 s).
- F001 missed its 20% save latency target for 1 MB documents (+30.2% at p95).
  Remeasure after F010 and follow decision D13; see Measurements under
  "Multi-tab editing and recovery".
- The tree in very tall windows is tracked as F017.
- Each section below lists its other limits under "Scope and limits".

## Library bulk actions

Built on `feat/002-library-bulk-actions`, now merged. Windows 11, Node 22,
Chromium from Playwright, two workers at most and one run at a time. The
large-library timings ran against production builds (`vite preview` on
port 4173, reused by Playwright) on an Intel Core i7-1260P laptop with
16 GB RAM. Machine conditions are recorded where they were captured, because
timings changed by up to three times between sessions.

### Verification results

- `npm run check` passed ESLint, Prettier, strict vue-tsc and 204 of 204
  Vitest cases across 36 files. After the ordering work it passed 238 of 238
  across 39 files.
- `npm run build` passed. The entry chunk is 200.69 kB gzip, 2.81 kB smaller
  than the F001 build (budget: at most 3 kB larger), because the library rows
  no longer pull the shared checkbox into it. The transaction module and the
  Move and Tags dialogs load as separate chunks. No dependency or worker was
  added.
- After the selection optimization:
  `npm run test:e2e -- tests/e2e/library-bulk.spec.ts tests/e2e/library.spec.ts tests/e2e/responsive.spec.ts tests/e2e/visual.spec.ts tests/e2e/workspace.spec.ts`
  passed **41 of 41** (library-bulk 23, library 3, responsive 8, visual 3
  against the existing baselines with none updated, workspace 4), and
  `npm run test:e2e -- tests/e2e/multi-tab.spec.ts --grep "title|deleting|trash"`
  passed **4 of 4**.
- Earlier in the same change: `notebooks.spec.ts --grep "inherit and override"`
  1 of 1.
- Concurrency tests use two Dexie connections released by explicit barriers
  (unit), or a second page with messages removed (browser). None rely on
  timing.

| Criteria                   | Result                         | Evidence                                                                                                                           |
| -------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 to AC-5               | Pass                           | Shared selection, pointer and keyboard selection, lifecycle and ARIA states (browser)                                              |
| AC-6, AC-21, AC-36, AC-37  | Pass                           | Selection model, announcements, update queue and one operation state (unit)                                                        |
| AC-7 to AC-11, AC-34       | Pass                           | Bulk and single moves, invalid and concurrent cycles, stored ordering and insertion fallback                                       |
| AC-12, AC-13, AC-14, AC-38 | Pass                           | Tag summary, choices and concurrent tags; favourites with mixed state                                                              |
| AC-15 to AC-20             | Pass                           | Rollback, vanished items, metadata only, remote deletion, moves and renames, no messages                                           |
| AC-22 to AC-25, AC-31      | Pass                           | Undo after later changes, missing parents, Trash in place, Undo once, combined hierarchy                                           |
| AC-26, AC-27               | Pass                           | Export and Trash from both toolbars; regression specs above                                                                        |
| AC-29                      | Pass                           | Toolbars at 320, 768 and 1280 px, no layout shift, bar never covers rows, 24 px targets, distinct row states                       |
| AC-30, AC-32, AC-33, AC-35 | Pass                           | Check and build; selection filtering, stamps and backups, stored ancestors (unit)                                                  |
| AC-28                      | Pass (approved)                | Final code within both budgets in 6 of 6 runs under the tested conditions; approved by the user, heavy load not verified           |
| AC-39                      | Pass (two approved exceptions) | Fractional positions: 0 of 690 commits over 100 ms; index repair after a v3 build and about 10,000 identical positions take longer |

### Measurements before the selection optimization

`tests/e2e/library-scale.spec.ts` seeds 10,010 items (a 2,000-item folder
inside a 10,000-item tree, all expanded). Each sample starts at the first
click or keydown and ends one animation frame after the page shows the
result (toolbar count, changed rows or toast), measured inside the page.
Tracing is off, because the trace recorder runs on the page thread. The
runs used production builds. Cells show median / maximum in milliseconds.
The budgets are 50 ms (median) for selection and 1,000 ms for operations.

| Run   | CPU load, free RAM | Toggle  | Clear       | Range       | All in folder | All in tree  | Tags      | Move in         | Move to root | Trash | Result |
| ----- | ------------------ | ------- | ----------- | ----------- | ------------- | ------------ | --------- | --------------- | ------------ | ----- | ------ |
| Dev 1 | not recorded       | 31 / 43 | 33 / 38     | 42 / 44     | 43 / 47       | **66** / 67  | 854 / 879 | 187 / **2,007** | 188 / 200    | 154   | Miss   |
| Dev 2 | not recorded       | 15 / 33 | 23 / 33     | 27 / 33     | 30 / 31       | 42 / 45      | 185 / 357 | 296 / 305       | 258 / 381    | 134   | Pass   |
| Dev 3 | not recorded       | 19 / 41 | 23 / 47     | 25 / 43     | 46 / 63       | **89** / 116 | 312 / 523 | 255 / 268       | 195 / 297    | 166   | Miss   |
| A     | just after a build | 39 / 73 | **53** / 81 | **58** / 78 | **77** / 84   | **74** / 77  | 573 / 714 | 450 / 453       | 539 / 627    | 241   | Miss   |
| B     | not recorded       | 43 / 67 | 39 / 54     | 42 / 61     | 40 / 52       | 43 / 49      | 251 / 265 | 258 / 268       | 254 / 255    | 255   | Pass   |
| 1     | 10%, 1.1 GB        | 32 / 77 | 33 / 42     | 36 / 39     | 44 / 46       | 45 / 52      | 245 / 272 | 252 / 279       | 254 / 260    | 224   | Pass   |
| 2     | 7%, 1.6 GB         | 29 / 43 | 36 / 40     | 36 / 41     | 46 / 47       | 47 / 49      | 322 / 332 | 374 / 425       | 365 / 416    | 298   | Pass   |
| 3     | 12%, 1.7 GB        | 33 / 51 | 44 / 49     | 47 / 53     | **56** / 81   | **60** / 63  | 335 / 337 | 420 / 441       | 412 / 427    | 282   | Miss   |
| 4     | 27%, 1.5 GB        | 46 / 91 | **67** / 86 | **90** / 96 | **74** / 76   | **86** / 106 | 453 / 480 | 415 / 576       | 464 / 500    | 428   | Miss   |
| 5     | 4%, 1.6 GB         | 39 / 67 | 49 / 54     | **57** / 61 | **65** / 65   | **58** / 58  | 322 / 360 | 360 / 412       | 419 / 424    | 291   | Miss   |
| 6     | 41%, 0.9 GB        | 47 / 84 | **58** / 79 | **78** / 84 | **72** / 94   | **63** / 88  | 419 / 442 | 444 / 446       | 423 / 437    | 395   | Miss   |

- "Dev" runs were taken while the code was still changing. The browser
  measured its own bar width from run 4 on.
- The selection budget was missed in 7 of these 11 runs. The 1,000-item
  operation budget was exceeded once, by a single 2,007 ms move in Dev 1.
- Timings changed a lot between runs of the same code, including for
  operations no change touched. The cause was not established: misses
  happened at 4% and 12% CPU load as well as at 27% and 41%, and the load was
  sampled only once, before each run.
- A CPU profile of select all showed most time in Vue updates, plus the bar
  measuring its own width when it appeared and the checkbox indicator reading
  computed style. The first was fixed before run 4 and the second by the
  optimization below.
- Earlier fixes found by measuring: windowed rows in large browser folders
  (all 2,000 rows made a toggle take 0.5–2.5 s), tree positions cached per
  library change, a cached shown set per surface, one shared favourite
  summary, and reading root items by key instead of scanning every note
  (root moves were about 1 s).

### Selection optimization

Profiling (Chromium timeline traces and CPU profiles of an unminified copy
of the build) showed that each selection change was mostly Vue update work:

- Every rendered row's checkbox was a chain of four components with a slot,
  so all visible rows re-rendered on every change, and each checkbox
  indicator read its computed style (an animation check) whenever its state
  changed, forcing style work before the first paint.
- The browser header and the selection bar each scanned every shown id to
  work out the "Select all" state.
- Clearing from the browser bar could make the tree search all 10,010 rows
  and read scroll sizes to take focus, which the browser already restores.

Changes:

- `SelectCheckbox.vue`: a single-element checkbox with the same shadcn-vue
  classes, `role="checkbox"`, `aria-checked` (including "mixed"),
  `data-state`, Space and click to toggle and Enter ignored. The check icon is
  always present and shown by state. Used in tree rows, browser list and grid
  rows and both "Select all" boxes. A row's checkbox now updates only when
  its own state changes.
- `selectionStore.selectAllState(surface)`: worked out once per selection and
  surface contents and shared by the header and the bar.
- The tree restores focus only when focus was inside its own bar.

Script, style, layout and paint time per action from the timeline traces
(milliseconds, mean of three, measured window only; paint after the measured
frame is not included, as in the benchmark):

| Action               | Build  | Window | Script | Style | Layout | Paint |
| -------------------- | ------ | ------ | ------ | ----- | ------ | ----- |
| Toggle               | before | 18.4   | 14.3   | 2.0   | 1.3    | 0.5   |
|                      | after  | 13.7   | 8.3    | 2.5   | 1.3    | 0.6   |
| Clear                | before | 14.9   | 10.8   | 2.3   | 1.0    | 0.5   |
|                      | after  | 11.7   | 5.6    | 2.4   | 0.4    | 0.6   |
| Shift range          | before | 23.8   | 17.0   | 2.9   | 1.8    | 0.6   |
|                      | after  | 13.0   | 4.9    | 2.5   | 1.3    | 0.5   |
| Select all in folder | before | 19.9   | 15.6   | 2.9   | 0.5    | 0.2   |
|                      | after  | 16.3   | 7.3    | 3.1   | 1.3    | 0.8   |
| Select all in tree   | before | 18.0   | 14.5   | 2.9   | 0.0    | 0.0   |
|                      | after  | 15.9   | 8.9    | 3.7   | 1.4    | 0.6   |

Script time was 39–71% lower; style, layout and paint did not improve. These
are three actions per cell from separate sessions, not alternated like the
benchmark below. An earlier "before" trace on a slower machine state showed
16.7–31.6 ms of script time, so treat the percentages as indicative.

Benchmark: the previous code ("before", rebuilt from a copy with only these
changes reverted) and the new code were built the same way and run
alternately. "Final" is the last build (`index-CwDjj6Wa.js`). Cells show
median / maximum in milliseconds.

| Run      | CPU load, free RAM | Toggle  | Clear   | Range   | All in folder | All in tree | Tags      | Move in   | Move to root | Trash |
| -------- | ------------------ | ------- | ------- | ------- | ------------- | ----------- | --------- | --------- | ------------ | ----- |
| before 1 | 9%, 2.7 GB         | 13 / 25 | 16 / 27 | 20 / 21 | 20 / 23       | 18 / 19     | 140 / 146 | 147 / 151 | 156 / 172    | 129   |
| after 1  | 8%, 2.7 GB         | 14 / 20 | 14 / 17 | 14 / 14 | 13 / 17       | 15 / 16     | 137 / 147 | 139 / 151 | 145 / 160    | 127   |
| before 2 | 14%, 2.9 GB        | 14 / 26 | 17 / 23 | 19 / 21 | 17 / 22       | 21 / 28     | 138 / 145 | 141 / 159 | 146 / 146    | 153   |
| after 2  | 7%, 2.9 GB         | 13 / 19 | 14 / 15 | 12 / 14 | 17 / 19       | 16 / 18     | 152 / 173 | 145 / 149 | 152 / 160    | 154   |
| before 3 | 11%, 3.1 GB        | 13 / 23 | 16 / 19 | 17 / 20 | 18 / 20       | 19 / 23     | 142 / 155 | 150 / 153 | 152 / 154    | 159   |
| after 3  | 12%, 3.2 GB        | 13 / 19 | 14 / 17 | 14 / 15 | 16 / 23       | 15 / 18     | 182 / 195 | 165 / 182 | 180 / 188    | 143   |
| final 1  | 12%, 2.9 GB        | 13 / 26 | 14 / 17 | 13 / 14 | 13 / 19       | 14 / 15     | 142 / 147 | 148 / 149 | 150 / 156    | 128   |
| final 2  | 3%, 2.9 GB         | 14 / 19 | 14 / 19 | 14 / 15 | 12 / 14       | 18 / 21     | 136 / 142 | 138 / 149 | 153 / 182    | 134   |
| final 3  | 26%, 3.0 GB        | 13 / 19 | 15 / 18 | 14 / 14 | 15 / 16       | 15 / 16     | 138 / 144 | 143 / 154 | 150 / 152    | 125   |

- The new code met both budgets in 6 of 6 runs: selection medians 12–18 ms
  and 1,000-item operations at most 195 ms.
- In the alternated runs, clear, range and both select-all actions were
  about 14–29% faster than before. A single toggle and the bulk operations
  were not faster.
- The previous code also passed in this session, so most of the difference
  from the earlier misses comes from the machine, not from the optimization.

**Conclusion.** The user approved these results. The 50 ms budget is verified
under the tested conditions: this laptop with 2.7–3.2 GB of free memory and
3–26% CPU load before the run. It has not been independently verified under
heavy load or low memory.

### Single-item moves

NFR-3 also asks for a single-item move within 100 ms. The first benchmark
did not cover it, so it was measured once on the final build with a temporary test:
20 moves to each destination in the same 10,010-item library, 1.6 GB free
and 4% CPU load. Commit time runs from opening the IndexedDB transaction to
its completion.

| Destination  | Commit median / max | Over 100 ms | From pointer press to commit, median / max | Over 100 ms |
| ------------ | ------------------- | ----------- | ------------------------------------------ | ----------- |
| Folder       | 15 / 69             | 0 of 20     | 40 / 84                                    | 0 of 20     |
| Library root | 67 / 172            | 5 of 20     | 93 / 188                                   | 8 of 20     |

That build listed the ids of the whole library to find the root items. In
three other runs (1.1–1.5 GB free), the time from click to visible toast was
58–118 ms with one 470 ms sample; 6 of 30 moves took over 100 ms.

**Without a migration (earlier attempt, replaced).** The root rows known in memory are
read again inside the transaction, and two index counts prove whether they
are all of them. The benchmark is now a permanent test, "single-item moves in
a large library" in `library-scale.spec.ts`, and fails if any commit takes
over 100 ms. Cells show commit median / maximum in milliseconds and, in
brackets, how many of 20 moves took over 100 ms. "Unseen change" means
another tab had just added a root item that this tab had not loaded.

| Run | CPU load, free RAM | Library of 10,010 items | Folder      | Root           | Root, unseen change |
| --- | ------------------ | ----------------------- | ----------- | -------------- | ------------------- |
| 1   | 19%, 1.8 GB        | Few root items          | 24 / 63 (0) | 27 / 87 (0)    | 81 / 99 (0)         |
| 2   | 27%, 1.6 GB        | Few root items          | 28 / 50 (0) | 27 / 58 (0)    | 77 / 129 (2)        |
| 3   | 20%, 1.6 GB        | Few root items          | 25 / 58 (0) | 29 / 68 (0)    | 75 / 112 (1)        |
| 4   | 8%, 1.0 GB         | 2,008 root items        | 22 / 63 (0) | 148 / 161 (20) | 291 / 305 (20)      |

- With few root items the root now meets the budget: 0 of 60 moves over.
- **Still missed:** after an unseen change (3 of 60 over), because every id
  must be listed again, and in a flat library (20 of 20 over, or 20 of 20
  after an unseen change), because every root row must be read. Run 4 used a
  temporary copy of the test with the 2,000 notes of "Big" at the root.
- From pointer press to commit, root moves took 13–135 ms in runs 1–3.
- The 1,000-item benchmark ran three times on this build (13–38% CPU,
  1.8–2.0 GB free): selection medians 10–18 ms, operations at most 195 ms.
- Another project's browser tests ran on the laptop during part of this
  session, so it was not idle.
- A first set of four runs is not counted: another project's server held the
  test port, so the tests opened the wrong application.

**Root order index (schema v5).** The user approved the
migration. The benchmark now covers two libraries: "nested" (10,010 items, 10
at the root) and "flat" (10,010 items at the root, plus 60 notes in a folder
to move). Each run makes 20 moves per column and, in the flat library, 8
drag-and-drop reorders at the root. Cells show commit median / maximum in
milliseconds.

| Run | Library | CPU load, free RAM | Folder  | Root    | Root, unseen change | Reorder at root |
| --- | ------- | ------------------ | ------- | ------- | ------------------- | --------------- |
| 1   | Nested  | 2%, 1.3 GB         | 24 / 64 | 25 / 55 | 29 / 74             | —               |
| 1   | Flat    | 23%, 1.6 GB        | 14 / 70 | 14 / 37 | 9 / 13              | 2 / 6           |
| 2   | Nested  | 20%, 1.7 GB        | 12 / 23 | 11 / 16 | 14 / 31             | —               |
| 2   | Flat    | 20%, 1.8 GB        | 14 / 40 | 14 / 20 | 8 / 34              | 2 / 3           |
| 3   | Nested  | 3%, 2.2 GB         | 12 / 23 | 12 / 25 | 14 / 28             | —               |
| 3   | Flat    | 17%, 2.1 GB        | 14 / 42 | 13 / 35 | 8 / 13              | 2 / 4           |

- The 100 ms budget is met in all 6 runs: 0 of 384 commits took longer, and
  the slowest move to the root took 74 ms.
- From pointer press to commit, one of 384 moves took over 100 ms (154 ms,
  first nested run). This includes the dialog and the page's own work.
- Bulk benchmark, 3 of 3 runs passed (4–25% CPU, 2.3–2.4 GB free): selection
  medians 13–16 ms, 1,000-item operations at most 250 ms.

At this stage a reorder between items with consecutive positions still
renumbered the whole list: 1,215, 1,321 and 1,492 ms with 10,010 root items.

**Fractional positions and the container index.** The user approved fractional
positions. A new benchmark of a folder with 10,000 notes
then showed a miss that earlier runs had not covered, because they moved items
into an empty folder: moving one item **into** the large folder took 216–292 ms
(20 of 20 over 100 ms), as every child was read. The `[parentId+order]` index,
added to schema v5 before it was committed, removes that read. The user approved it.

The final benchmark has three libraries: "nested" (10,010 items, 10 at the
root), "flat" (10,008 notes at the root) and "folder" (10,008 notes in one
folder). The long lists have consecutive positions as large as a timestamp,
like imported files. Each run makes 20 moves into a folder (in "folder"
runs, the one with 10,008 notes), 20 to the root and 20 to the root
after an unseen change by another tab, then drag-and-drop reorders: 8 between
consecutive positions, 16 at one spot until no number is left, and 1 among
equal positions. Commit median / maximum in milliseconds:

| Run | Library | CPU load, free RAM | Into folder | To root | Unseen change | Consecutive | Same spot | Equal |
| --- | ------- | ------------------ | ----------- | ------- | ------------- | ----------- | --------- | ----- |
| 1   | Folder  | 21%, 2.2 GB        | 4 / 6       | 3 / 6   | 3 / 8         | 3 / 5       | 3 / 7     | 6 / 6 |
| 1   | Flat    | 17%, 2.2 GB        | 3 / 5       | 3 / 5   | 3 / 5         | 4 / 5       | 3 / 4     | 4 / 4 |
| 1   | Nested  | 52%, 1.6 GB        | 3 / 5       | 3 / 4   | 3 / 4         | —           | —         | —     |
| 2   | Folder  | 25%, 2.2 GB        | 3 / 9       | 3 / 5   | 3 / 5         | 4 / 7       | 4 / 8     | 5 / 5 |
| 2   | Flat    | 29%, 1.6 GB        | 3 / 4       | 3 / 5   | 2 / 6         | 4 / 4       | 4 / 6     | 8 / 8 |
| 2   | Nested  | 28%, 2.0 GB        | 3 / 6       | 3 / 5   | 3 / 6         | —           | —         | —     |
| 3   | Folder  | 41%, 1.7 GB        | 4 / 8       | 4 / 6   | 3 / 4         | 4 / 7       | 4 / 6     | 6 / 6 |
| 3   | Flat    | 31%, 1.3 GB        | 4 / 7       | 4 / 6   | 3 / 4         | 5 / 6       | 4 / 6     | 4 / 4 |
| 3   | Nested  | 31%, 1.7 GB        | 3 / 5       | 3 / 6   | 3 / 8         | —           | —         | —     |

- The 100 ms budget is met in all 9 runs: 0 of 690 commits over, slowest 9 ms.
  Three single runs made while the test was being written also passed; one
  of their moves took exactly 100 ms and the others at most 14 ms. Two more
  flat runs stopped before the reorders, because the tree rows to drag were
  blank (see the tall-window note below); the test now scrolls once first.
- From pointer press to commit, moves with the dialog took at most 26 ms.
  Reorders took 75–184 ms, which includes the drag itself while the button is
  held down.
- Bulk benchmark, 3 of 3 runs passed (23–34% CPU, 1.6–2.0 GB free): selection
  medians 11–20 ms, 1,000-item operations at most 184 ms.
- **Not within 100 ms (approved exception):** a drop in the middle of about 10,000 items that all
  share one position. Half the list has to move over: 830 ms at the root and
  799 ms in a folder, one sample each. The items that moved over then have
  positions of their own.

Unit tests cover 60 insertions between the same two items (at most 64
neighbours moved over at a time, fewer than 12 times), equal and unusable
positions, 24 drops into one gap from two connections, Undo after neighbours
moved over, Undo when another tab moved one of them since, and 300 generated
lists at the root and in a folder.

Browser specs on the final code: library-bulk, library, multi-tab, notebooks
and workspace, 72 of 72 passed.

### Index repair after a schema v3 build wrote

This is separate from normal operation and is **not within the 100 ms budget**.
The user approved it as an exception; the target itself is unchanged.
A build from before F001 can still write to the library without the root index.
Loading the library in a current build repairs the index. If a move to the root
meets a wrong entry before that, the same move repairs the whole index first.
With 10,010 root items and a wrong entry before every move, the commit took
218–265 ms (median 231, 20 of 20 over). An earlier build of this change took
210–632 ms. The check that finds wrong entries is kept: skipping it would be
faster but could place items wrongly.

### Schema v5 migration and older builds

- Unit tests cover the upgrade from version 4, a failure after every row was
  rewritten (the database stays at version 4, unchanged), the retry, running
  it twice, every item writer, Undo, rollback of a failed write, backups, and
  12 root moves started together on two connections.
- Placement through the index gave the same orders as reading the whole root
  in 120 generated libraries.
- Real builds of the previous commit (schema v4) and of `main` (schema v3)
  were run against one database in Chromium:

| Step                                                                | Result                                                                                   |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| v4 build creates the sample library, this build upgrades it         | All items, documents, versions and the generation are identical                          |
| v4 build opens the upgraded database and moves an item to the Trash | Opens; the write is refused and it asks for a reload                                     |
| v3 build does the same                                              | Opens with a "newer version" notice; the write succeeds and leaves one wrong index entry |
| This build loads the library again                                  | The entry is repaired                                                                    |

- If a v3 build adds an item to the root while a current build is open, that
  item has no index entry until the current build next loads the library.
  An item moved to the root before then may be placed above it.

### Scope and limits

- The selection budget is not independently verified under heavy load or low
  memory (see the conclusion above).
- Two cases take over 100 ms, both approved by the user as exceptions: a drop among thousands of items that share one
  position, and the index repair after a schema v3 build wrote (see above).
- In a very tall window, the tree of a library with more than 150 rows shows
  blank space at the bottom until it is scrolled. This is older than F002 and
  is tracked as F017.
- New screenshot baselines of selected rows were not created; the colour
  check compares computed styles instead, and the existing visual baselines
  still pass with the new checkbox.
- The regenerated diagrams pass Archify's checks and were inspected as
  images. The component diagram now uses automatic layout: it has no line
  crossings, but some routes run around the edge of the drawing.
- Firefox, Safari, screen readers and touch devices were not tested.
- Older builds write without stamps; their changes are detected by value
  only.

## Multi-tab editing and recovery

Built on `feat/001-multi-tab-editing`, now merged.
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

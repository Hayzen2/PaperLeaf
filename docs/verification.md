# Verification

Playwright uses at most two workers. Run browser tests
only through the guarded `npm run test:e2e -- <spec>` command.

A server that already runs on port 4173 is reused, whatever it serves. If another
program uses that port, set `PLAYWRIGHT_PORT` to a free one.

Test files moved in the codebase cleanup below. Older sections keep the paths
that were used when their results were recorded. The current layout is in the
[codebase guide](codebase-guide.md).

## Faster ink edits, Space and Rename

Same branch, before the merge. Compared with commit `1ce52f1` ("old"). The fixes for Space and Rename are
approved. The build described here did not meet the limit for moving
reliably. The [last part](#exact-ink-after-every-edit) describes the current build, which still
misses it at times, and a prototype that meets it. F020 stays open. All input was simulated.
**No physical mouse, pen, tablet or touchscreen was tested.**

| Check                                                                      | Result                                                       |
| -------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `npm run check`                                                            | Passed, 408 of 408 Vitest tests                              |
| `npm run build`                                                            | Passed, entry 200.96 kB gzip (limit 201.01)                  |
| `tree-rename.spec.ts` and all `tests/e2e/ink/*.spec.ts`, production build  | 125 of 125                                                   |
| All `tests/e2e/ink/*.spec.ts` again, with two new tests                    | 107 of 107                                                   |
| `performance/ink-edits.spec.ts --headed`, 500 strokes, before the pictures | **1 of 3 runs passed.** Erasing passed in all, moving in one |
| `partial-redraw.spec.ts --headed`, graphics acceleration on                | 13 of 13, no different pixel                                 |
| `notebooks/*.spec.ts` and `visual.spec.ts`, production build               | 15 of 15                                                     |
| `library.spec.ts` and `library-bulk.spec.ts`, production build             | 26 of 26                                                     |
| `multi-tab.spec.ts`, development server                                    | 36 of 36                                                     |
| `performance/ink.spec.ts --headed`, existing limits unchanged              | 11 of 11                                                     |

The full Playwright suite was not run, because only these areas changed.

### Causes and fixes

- **Rename.** While a menu closes, it keeps the focus inside and takes it back at once. About 0.3 s
  later it gives the focus to the row in the tree, where Delete moves the item to the Trash. The name
  field now takes the focus after the menu has let go, and the menu no longer returns it to the row. The
  "More actions" menu had the same fault. F2 was right already. Seven of the first eight new tests failed on
  the old build. Trashing the item by mistake is one of them.
- **Space.** Nothing cancelled the scrolling that browsers do for Space. It is now cancelled only when the
  pointer is over a handwriting area that can be panned. A focused button is no longer pressed when
  Space is released after a pan, and losing the window focus ends the pan. Four of the six tests failed on the
  old build. In text, Space now only types. Before, it also started a pan.
- **Slow edits.** Each edit drew the whole page again. One complete redraw of 500 strokes took about 270 ms, of
  which the app used 13. The rest is the browser painting some 20,000 short pieces of ink.

### Drawing only what changed

The painter compares the strokes on the canvas with the new list, clears the area around the difference
and draws every stroke that touches it again, in order. A moved selection is one picture that follows the
pointer. Zooming with keys or the wheel stretches the picture and draws it sharply after a pause of 120 ms.
Unchanged strokes from another tab are recognized, so they are not drawn again.

| One redraw of 500 strokes                          | Total  | App only | Decision                                        |
| -------------------------------------------------- | ------ | -------- | ----------------------------------------------- |
| Everything, as before                              | 273 ms | 13 ms    | Kept for size, zoom, theme and new stroke order |
| Changed area, sending all strokes                  | 12 ms  | 4 ms     | -                                               |
| Changed area, sending the 10 strokes that touch it | 7 ms   | 0.2 ms   | Chosen                                          |
| Canvas in main memory                              | 54 ms  | 50 ms    | Blocks the page and doubles the canvas memory   |
| One path per stroke                                | 68 ms  | 1 ms     | Changes how strokes look                        |
| Filled outlines                                    | 79 ms  | 21 ms    | Changes how strokes look, can leave holes       |

**Same picture.** The tests erase, move, undo, redo and change strokes from another tab, with overlapping
pen, pencil and highlighter, in both themes and zoomed, and compare every pixel with a complete redraw. With an
area made too small on purpose, these four tests fail.

### Before and after

Two production builds, the same test file, headed, on the computer described in the baseline below. Median / p95 /
maximum in ms until the browser reports the frame as presented. The old and new builds ran in turn. Rounds 1 and 2 ran
one after the other, round 3 later, when the computer was slower.

| 500 strokes of 40 points                  | Old, 1          | New, 1          | Old, 2          | New, 2          | Old, 3              | New, 3          |
| ----------------------------------------- | --------------- | --------------- | --------------- | --------------- | ------------------- | --------------- |
| Erase, first stroke gone                  | 208 / 289 / 289 | 9 / 24 / 24     | 214 / 259 / 259 | 9 / 23 / 23     | 735 / 1,011 / 1,067 | 9 / 23 / 23     |
| Erase, eraser lifted                      | 14 / 186 / 197  | 19 / 20 / 20    | 15 / 163 / 164  | 19 / 20 / 20    | 15 / 617 / 625      | 19 / 19 / 19    |
| Undo erase                                | 194 / 250 / 255 | 11 / 24 / 24    | 180 / 196 / 232 | 11 / 24 / 24    | 650 / 1,209 / 1,209 | 13 / 24 / 24    |
| Redo erase                                | 189 / 206 / 217 | 10 / 23 / 23    | 183 / 194 / 198 | 9 / 19 / 24     | 681 / 771 / 786     | 13 / 23 / 24    |
| Lasso moving, pointer to frame            | 35 / 57 / 211   | 10 / 11 / 22    | 35 / 54 / 189   | 11 / 11 / 22    | 155 / 358 / 966     | 11 / 11 / 22    |
| Lasso move finished, 50 strokes           | 204 / 225 / 342 | 30 / 41 / 41    | 209 / 238 / 302 | 30 / 31 / 40    | 938 / 1,729 / 1,729 | 41 / 51 / 52    |
| Undo that move                            | 175 / 184 / 184 | 28 / 33 / 38    | 220 / 240 / 251 | 29 / 36 / 37    | 664 / 796 / 798     | 32 / 46 / 59    |
| Zoom, first picture (soft in new)         | 179 / 199 / 222 | 15 / 23 / 23    | 188 / 209 / 248 | 13 / 18 / 22    | 689 / 937 / 980     | 17 / 23 / 23    |
| Zoom, sharp drawing itself                | 178 / 197 / 221 | 181 / 300 / 335 | 187 / 208 / 246 | 200 / 227 / 232 | 687 / 935 / 978     | 239 / 316 / 341 |
| Change from another tab, from its drawing | 200 / 264 / 264 | 9 / 13 / 13     | 199 / 419 / 419 | 4 / 8 / 8       | -                   | -               |

Each value has 20 samples, except 240 for lasso moving and 8 for another tab. At most one event per row and run had no
matching frame. Those are not in the percentiles.

These runs were made while other programs were in use. The controlled runs below decide about the limits.

- **Erase, Undo and Redo of an erase stay below 50 ms (p95) in every run.**
- **Moving about 50 strokes does not always.** One more run of the new build alone, on a busy computer, gave
  63 / 85 / 85 for the move and 61 / 111 / 270 for its Undo. A complete redraw took 515 ms in that run.
- **The sharp picture after zooming comes later than before**, by the pause of 120 ms. In exchange, the
  zoom shows at once, and several steps cause one drawing instead of one each.
- Tasks over 50 ms: none in the new build. The old one had 1 of 264 ms in round 1, none in round 2 and 9 in round 3.

| Larger pages, 8 samples  | Old, 1,000    | New, 1,000 | Old, 2,000    | New, 2,000 |
| ------------------------ | ------------- | ---------- | ------------- | ---------- |
| Erase, first stroke gone | 1,088 / 1,743 | 14 / 32    | 1,829 / 2,847 | 18 / 26    |
| Erase, eraser lifted     | 1,461 / 2,483 | 19 / 24    | 2,211 / 2,929 | 18 / 29    |
| Undo erase               | 1,168 / 1,741 | 22 / 50    | 1,775 / 1,799 | 23 / 39    |
| Redo erase               | 906 / 1,248   | 20 / 28    | 1,782 / 2,296 | 20 / 47    |
| Lasso move finished      | 1,048 / 1,310 | 129 / 153  | 2,150 / 2,251 | 229 / 307  |
| Undo that move           | 898 / 998     | 132 / 158  | 1,749 / 1,827 | 273 / 408  |
| Redo that move           | 1,202 / 1,526 | 130 / 152  | 1,746 / 1,961 | 272 / 368  |

These pages have no limit. One controlled run per build. Median / maximum in ms. The selection grows with
the page, to about a tenth of its strokes. With 2,000 strokes, each sharp drawing after a zoom is still one
task of 58 to 118 ms, as in the old build.

An earlier run of the larger pages showed a single "eraser lifted" time of 1.5 and 2.9 s in the new build, and similar
ones in the old. There the eraser had met strokes that were already gone, so there was no result to wait for. The test
now uses untouched strokes and checks that each gesture erases something, and these values are gone in both builds.

### Controlled runs

Three runs per build, in the order old, new, new, old, old, new. Each started only when the processor load was
below 15% (measured 9 to 14%). No other test, server or build of this project was running. **Chrome, Edge and the
editor stayed open**, because they were in use, so the computer was quiet but not empty. Median / p95 / maximum in ms until
the frame is presented, 20 samples each.

| 500 strokes                           | Limit (p95)  | Old, 1              | Old, 2          | Old, 3          | New, 1       | New, 2           | New, 3           |
| ------------------------------------- | ------------ | ------------------- | --------------- | --------------- | ------------ | ---------------- | ---------------- |
| Erase, first stroke gone              | 50, required | 194 / 376 / 384     | 168 / 195 / 195 | 163 / 225 / 225 | 9 / 23 / 51  | 9 / 23 / 53      | 9 / 23 / 28      |
| Erase, eraser lifted                  | 50, required | 12 / 308 / 331      | 16 / 131 / 131  | 14 / 142 / 152  | 20 / 20 / 20 | 20 / 20 / 20     | 19 / 20 / 20     |
| Undo erase                            | 50, required | 438 / 731 / 941     | 162 / 176 / 185 | 164 / 177 / 200 | 11 / 24 / 24 | 8 / 24 / 24      | 14 / 23 / 27     |
| Redo erase                            | 50, required | 461 / 598 / 962     | 159 / 170 / 171 | 286 / 315 / 334 | 9 / 23 / 23  | 11 / 23 / 23     | 10 / 24 / 24     |
| Lasso move finished, about 50 strokes | 75           | 863 / 1,748 / 1,953 | 309 / 565 / 609 | 334 / 575 / 598 | 30 / 31 / 31 | 31 / 42 / 42     | 41 / **52** / 52 |
| Undo that move                        | 75           | 461 / 1,123 / 1,123 | 280 / 298 / 311 | 438 / 508 / 860 | 40 / 47 / 53 | 41 / **62** / 62 | 42 / 48 / 53     |
| Redo that move                        | 75           | 447 / 531 / 798     | 286 / 327 / 348 | 422 / 447 / 456 | 42 / 49 / 52 | 46 / **56** / 59 | 41 / 47 / 47     |
| Zoom, first picture                   | -            | 453 / 493 / 574     | 299 / 332 / 340 | 445 / 460 / 462 | 18 / 24 / 26 | 17 / 24 / 33     | 16 / 21 / 24     |

- **Erasing meets its limit in every run.** The performance test now enforces it. The old build misses it.
- **Moving did not meet 50 ms reliably.** The highest p95 is 62 ms here. The limit was then set to 75 ms, see below.
- Heap added by 60 erases with Undo: 0.6 MB old, 0.5 MB new, in every run.

### What is left in a move

The app itself needs about 2.5 ms: it finds the difference, draws 60 strokes for 46 selected ones and decodes
nothing again. The rest is painting in the browser, plus 10 to 20 ms until any frame is shown. Each
stroke consists of about 40 short curves.

| Painting only, median in ms                           | Moved 40 px across | 60 px down | 150 px across, 100 down | 300 px both ways |
| ----------------------------------------------------- | ------------------ | ---------- | ----------------------- | ---------------- |
| End of a move, now: one box                           | 25                 | 27         | 36                      | 76               |
| One box per stroke                                    | 30                 | 33         | 46                      | 104              |
| Only the moved strokes, the least possible            | 22                 | 20         | 23                      | 40               |
| Undo, now: one box around both places if they overlap | 24                 | 27         | 46                      | 77               |
| Undo, two boxes in one pass                           | 31                 | 33         | 48                      | 115              |
| Undo, two boxes one after the other                   | 42                 | 39         | 41                      | 76               |

- **The columns cannot be compared with each other.** The computer became slower during this test: the same
  strokes took 22 ms at the start and 40 at the end. This is also why the runs above differ.
- **The box does include the way between both places** when they overlap. Separating them helps in one of the
  distances, by 10%, and makes a short move much slower, because strokes on both sides are drawn twice. Not changed.
- **A copy of the selection's picture** needs almost no time, but differs from drawn ink by up to 5 of 255 at
  whole pixels and up to 182 between them. Used later, followed by an exact drawing.
- **Straight lines instead of curves** take 8 ms instead of 24 for 48 strokes, and 53 instead of 223 for the whole
  page. They change soft edges by up to 97 of 255, and large curves look slightly angular. Everything would look a little
  different, so this needs a decision and was not done.

When a move ends, the ink is already visible at its new place, so this wait shows only in Undo and Redo.

### Verification of the final limits

The approved limits are 50 ms (p95) for erasing and 75 ms (p95) for moving about 50 strokes. The test enforces both. Three
isolated runs were made under the conditions above, with the same build as before. After two of them failed, three
more were made while the use of the graphics card by other programs was recorded. All six are listed.

| p95 in ms, new build          | Limit | Run 1   | Run 2   | Run 3 | Check 1 | Check 2 | Check 3 |
| ----------------------------- | ----- | ------- | ------- | ----- | ------- | ------- | ------- |
| Erase, Undo and Redo, highest | 50    | 23      | 26      | 24    | 24      | 24      | 24      |
| Move finished                 | 75    | **152** | **106** | 53    | 75      | 75      | **85**  |
| Undo that move                | 75    | **128** | **139** | 48    | **100** | **86**  | **141** |
| Redo that move                | 75    | **99**  | **143** | 49    | **77**  | **78**  | **77**  |
| Complete redraw, median       | -     | 459     | 492     | 307   | 434     | 439     | 435     |
| Undo of a move, median        | -     | 77      | 83      | 43    | 69      | 69      | 62      |

- **Erasing passes in every run. Moving passes in 1 of the 3 runs, and in none of the 3 checks.**
- **The app does the same work each time.** In all 13 runs of this build with 500 strokes, the median of a move, its Undo
  and its Redo was 9 to 19% of a complete redraw in the same run. A complete redraw itself took from 181 to 515 ms.
- When a complete redraw took 332 ms or less, every move stayed below 75 ms. At 434 ms or more, every run missed it somewhere.
- **Why the speed changes** was found later, see [Exact ink after every edit](#exact-ink-after-every-edit). Other programs used about 4% of the graphics card (median, 16% at p95) in the
  recorded runs, so they do not explain it. Processor load before each run was 12 to 15%.
- The limits in milliseconds stay. The share of a complete redraw is only used to understand a result.

### Exact ink after every edit

This part came after the runs above. An earlier version showed moved ink as it had been carried and drew it exactly
0.4 seconds later. That was fast, but **not approved, and it is removed**. The current build draws every edit
exactly in its first frame. Undo and Redo copy stored pictures, with at most 8 MB per window, which is approved. See
[design.md](../specs/003-ink-input-hardware-verification/design.md), §6.4 and §6.5.

**Result.** Erasing, Undo and Redo meet their limits. **The exact end of a move does not meet 75 ms reliably with
Canvas 2D.** An isolated WebGL prototype met it. Its successor is an experimental part of the app, off by
default, see [WebGL as an experiment](#webgl-as-an-experiment).

**What takes the time.** One processor thread of the browser's graphics process cuts every short curve into
triangles. The speed changes with the processor: the same page took 1.2 to 1.5 times as long on this laptop's slow
cores as on its fast ones.

**Three runs of each build in turn, 500 strokes.** Median / p95 / maximum in ms until the browser reports the frame as
presented. Production builds, headed. Every sample is included.

| Action                                    | Limit | Canvas 2D, current build                                    | WebGL prototype                            |
| ----------------------------------------- | ----- | ----------------------------------------------------------- | ------------------------------------------ |
| _First feedback:_ ink follows the pointer | -     | 11 / 11 / 22, 10 / 11 / 33, 10 / 11 / 33                    | 11 / 11 / 43, 11 / 11 / 33, 10 / 11 / 50   |
| _Exact picture:_ move by 40 px            | 75    | 30 / 41 / 41, 47 / 52 / 63, 42 / 60 / 62                    | 19 / 30 / 30, 15 / 28 / 30, 17 / 26 / 30   |
| Move to other places                      | 75    | 40 / 53 / 73, 47 / 74 / 75, 51 / **115** / 129              | 19 / 30 / 30, 18 / 24 / 29, 18 / 23 / 29   |
| Move of 50 crossing strokes               | 75    | 49 / 63 / 63, 48 / 63 / 63, 62 / **116** / 116              | 18 / 29 / 29, 18 / 30 / 30, 17 / 28 / 28   |
| Move of 50, mixed tools                   | 75    | 47 / 74 / 74, 48 / 61 / 61, 74 / **117** / 117              | 18 / 30 / 30, 26 / 32 / 32, 24 / 30 / 30   |
| Move of 100 crossing strokes              | 75    | 63 / **86** / 86, 95 / **150** / 150, 102 / **137** / 137   | 29 / 33 / 33, 18 / 28 / 28, 19 / 28 / 28   |
| Move of 100, mixed tools                  | 75    | 64 / **115** / 115, 102 / **151** / 151, 96 / **146** / 146 | 18 / 37 / 37, 18 / 35 / 35, 18 / 26 / 26   |
| Move at pixel ratio 2                     | -     | 45 / 65 / 65, 57 / 118 / 118, 67 / 132 / 132                | 19 / 30 / 30, 18 / 28 / 28, 17 / 30 / 30   |
| Undo of the 40 px move                    | 75    | 15 / 23 / 108, 18 / 27 / 29, 21 / 28 / 46                   | 10 / 23 / 558, 14 / 24 / 169, 17 / 24 / 35 |
| Redo of the 40 px move                    | 75    | 15 / 23 / 23, 20 / 25 / 30, 20 / 31 / 33                    | 14 / 23 / 24, 11 / 17 / 23, 16 / 23 / 23   |
| Undo or Redo, other pages, highest p95    | 75    | 42                                                          | 40                                         |
| Undo or Redo at pixel ratio 2, highest    | -     | 121                                                         | 27                                         |
| Erase, first stroke gone                  | 50    | 8 / 24 / 31, 10 / 23 / 39, 10 / 23 / 41                     | 7 / 11 / 13, 8 / 23 / 24, 10 / 24 / 24     |
| Erase, eraser lifted                      | 50    | 18 / 19 / 20, 13 / 19 / 24, 13 / 20 / **2,485**             | 19 / 20 / 120, 14 / 18 / 19, 11 / 19 / 22  |
| Undo or Redo of an erase, highest p95     | 50    | 24                                                          | 24                                         |
| Sharp redraw after a zoom, median and p95 | -     | 192 / 207, 247 / 308, 276 / 315                             | 10 / 22, 8 / 22, 11 / 22                   |

Each run has 240 samples for the first feedback, 32 for moves to other places, 16 for the other pages and pixel ratio 2, and 20 for
everything else. The processor load before the runs was 25, 50 and 62% for the prototype and 32, 61 and 63% for the current build, because
another project's tests were running. The limit is meant
for about 50 strokes. With 50, Canvas 2D passes two of three runs and is close to the limit even then. The rows with 100
strokes were measured first, because the test selected twice as many on crowded pages. Both sizes are now in the
test, with the same limit. In three earlier
runs of the current build the move by 40 px had a p95 of 85, 74 and 52. Two runs of the prototype before these, on a computer so
busy that tests ran out of time, had p95 values of up to 104 ms and are not in the table.

**Ways to draw the exact end of a move with Canvas 2D.** Measured alone, on two pages and two moves. Add 10 to 20 ms for the frame.

| Way                                                            | Median, p95     | Difference to a complete redraw                                                                                          |
| -------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Draw the changed area (current)                                | 75-120, 116-134 | None                                                                                                                     |
| Copy free parts, draw only the crossings (squares of 32)       | 80-197, 130-212 | None. Slower, because long strokes cross many squares                                                                    |
| Stored background, draw only the moved strokes on it           | 54-56, 61-74    | Up to 6 of 255, and wrong as soon as other ink belongs on top                                                            |
| Draw in main memory, then copy                                 | 28-42, 37-58    | None to itself, but 26% of the ink pixels differ from today's look. Blocks the page, 107 to 131 ms for a full redraw     |
| Groups of overlapping strokes, draw only groups with moved ink | Calculated      | Exact, but 60 to 106 strokes of 500 must still be drawn, and up to 287 on crowded pages. That is 0 to 26% fewer than now |

**The prototype**

- Every edit equals its own complete redraw, pixel by pixel: 12 of 12 tests for light and dark, zoomed, over and
  under other colors, pencil and highlighter.
- A complete redraw of 500 strokes took 14 to 24 ms, with 2 to 3 ms of page code, and 114 ms the first time. Canvas 2D took 507 to 766 ms.
- After the graphics context was taken away, Canvas 2D drew the page at once, with exactly its own look.
- Without graphics hardware it is slower than Canvas 2D: 549 to 963 ms instead of 216 to 384.
- The handwriting chunk grows from 48.9 to 52.1 kB gzip, and the entry chunk stays within its limit (200.98 of 201.01 kB).

**How its ink differs from today's**, with 60 strokes per tool, as seen on the paper. Values are of 255.

| Tool              | Pixels that differ by more than 8 | Mean difference | Largest |
| ----------------- | --------------------------------- | --------------- | ------- |
| Pen with pressure | 32%                               | 6.7             | 66      |
| Pen, one width    | 40%                               | 8.2             | 63      |
| Pencil            | 45%                               | 9.1             | 81      |
| Highlighter       | 1% light, 4% dark                 | 0.7 to 0.9      | 52      |
| Shape             | 20%                               | 4.5             | 58      |
| Dot               | 22%, slightly smaller             | 7.0             | 98      |

These are soft edge pixels. At six times the size the two look almost the same, but they are not equal. The change at
the moment the pen is lifted, from the live stroke to the finished one, is not larger than today.

**Memory, three separate kinds.** After 30 moves and 45 Undos and Redos on one full page.

| Kind                                                   | Canvas 2D, current build        | WebGL prototype                     |
| ------------------------------------------------------ | ------------------------------- | ----------------------------------- |
| Estimated: page canvases                               | 7.1 MB                          | 7.1 MB                              |
| Estimated: stored pictures, or the shared WebGL canvas | **7.7 MB, never more than 8.0** | 4.2 MB, and about 5 MB inside WebGL |
| Estimated: after the document was closed               | 0                               | 4.2 MB (kept for the window)        |
| Measured: JavaScript heap, opened and after the edits  | 12.9 and 20.0 MB                | 13.4 and 17.0 MB                    |
| Measured: graphics process, private memory             | 162 to 205 MB                   | 157 to 172 MB                       |
| Measured: graphics memory of that process              | 144 to 168 MB                   | 131 to 135 MB                       |
| Measured: both after closing the document              | 180 and 112 MB                  | 156 and 99 MB                       |

The graphics process belongs to the whole browser and keeps freed memory for a while, so its values are larger than the canvases
and change by some 10 MB without any edit. One measurement per build.

**Stored pictures cannot be stale.** A picture is used only where exactly the same stroke objects, in the same order, must show.
Tests compare the page with a complete redraw after other edits, Undo, Redo, a change from another tab and a change of window size, zoom,
theme and pixel ratio, and check that switching and closing documents gives the memory back.

**Outliers and long tasks**

- **A single Undo after up to 683 ms**, in most runs but not in all. In the traced cases Chromium asks the graphics driver for information once (`GetDawnInfo`), about two
  minutes after it starts, and its graphics thread waits 225 to 522 ms for the answer. It happens on an empty page too, in both builds, and only
  shows when an edit falls into that moment. The app cannot prevent it.
- **Long tasks while erasing.** In traces they lasted 52 to 133 ms but used 1 to 16 ms of processor time. The page
  was waiting for the processor, twice in garbage collection. Saving took 56 to 61 ms, a known exception.
- **One frame after 2,485 ms while erasing** in the last run, without a long task on the page. It happened with 0.6 GB of free memory. Its
  cause was not recorded. In a separate trace a task of 1,949 ms used 6 ms of processor time, so waiting for the computer is likely.
- **A stroke right after a move** waits for the exact drawing of the move, so it is as late as that.

**How often.** One traced run per build with 300 edits, 500 strokes. Recording makes both a little slower. No sample is left out.

| Action                    | Samples | Canvas 2D: p95, maximum, over 75 ms | Prototype: p95, maximum, over 75 ms |
| ------------------------- | ------- | ----------------------------------- | ----------------------------------- |
| Move by 40 px             | 60      | 114, 150, **56**                    | 38, 50, 0                           |
| Undo                      | 120     | 45, 67, 0                           | 40, 238, 2                          |
| Redo                      | 60      | 45, 97, 1                           | 32, 58, 0                           |
| Erase                     | 40      | 19, 41, 0                           | 23, 38, 0                           |
| Stroke right after a move | 20      | 84, 107, 7                          | 39, 42, 0                           |

In five earlier rounds of erasing the script aimed below the visible page and erased nothing. Those rounds have no result to wait for and
are not counted.

**Larger pages**

No limit applies. One run per build, median / p95 in ms, 8 to 16 samples, so p95 is the maximum.

| Action                    | 1,000, Canvas 2D | 1,000, prototype | 2,000, Canvas 2D | 2,000, prototype |
| ------------------------- | ---------------- | ---------------- | ---------------- | ---------------- |
| Move by 40 px             | 182 / 228        | 19 / 27          | 333 / 367        | 28 / 39          |
| Move to other places      | 217 / 327        | 25 / 30          | 340 / 605        | 26 / 40          |
| Undo of those moves       | 46 / 77          | 21 / 28          | 39 / 72          | 27 / 34          |
| Redo of those moves       | 44 / 70          | 20 / 30          | 54 / 164         | 27 / 69          |
| Erase, eraser lifted      | 17 / 25          | 15 / 19          | 17 / 36          | 16 / 21          |
| Undo of an erase          | 26 / 125         | 15 / 34          | 29 / 58          | 19 / 25          |
| Redo of an erase          | 21 / 364         | 13 / 19          | 21 / 113         | 19 / 29          |
| Sharp redraw after a zoom | 1,154 / 1,373    | 13 / 22          | 2,281 / 2,536    | 13 / 32          |

**Checks of the current build**

Another project's browser tests ran most of the time, and free memory was at times below 1 GB. Many tests then ran out of
time and were repeated. A repeated test counts as passed only if it passed without a change to the app.

| Check                                                                       | Result                                                                                                 |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `npm run check`                                                             | Passed, 426 of 426 Vitest tests. Two earlier runs had 13 and 3 failures under load, which passed alone |
| `npm run build`                                                             | Passed, entry 200.96 kB gzip (limit 201.01), handwriting chunk 48.9 kB                                 |
| All `tests/e2e/ink/*.spec.ts`                                               | 112 of 124, then the other 12 in repeated runs                                                         |
| `moved-ink.spec.ts` and `partial-redraw.spec.ts`, headed, every pixel equal | 29 of 30, then the zoom test below                                                                     |
| All `notebooks/*.spec.ts`                                                   | 12 of 12                                                                                               |
| `tree-rename.spec.ts` and `visual.spec.ts`                                  | 23 of 23                                                                                               |
| `multi-tab.spec.ts`                                                         | 32 of 36, then the other 4 in repeated runs                                                            |
| `performance/ink.spec.ts --headed`                                          | 11 of 11                                                                                               |
| `performance/ink-edits.spec.ts --headed`                                    | **Fails** for the end of a move, see the table. All other limits pass                                  |

- The slowest pixel and position tests need 26 to 30 seconds on this computer under load, which is their time limit. They
  passed in a copy with a longer limit. When the computer was quieter, all 26 tests of
  `position.spec.ts` and `partial-redraw.spec.ts` passed with the normal limit.
- "Zooming in steps draws the page once" sent its key presses from outside the browser. Under load they came more than
  120 ms apart, so the app rightly drew between them. The test now sends them from the page. What it expects did not change.
- "Large notebook revalidates only loaded pages" failed under load, as in the runs before. Alone it passed twice on this build and twice
  on `1ce52f1`, with the same three documents read.

### WebGL as an experiment

The prototype above was rebuilt as an experimental part of the app. It is **off by default** and not in normal
production builds. These results come from the app itself, with the time for drawing, copying and
showing the picture included. How it works is in
[design.md](../specs/003-ink-input-hardware-verification/design.md), §6.5.

**Result.** All limits were met in all three isolated runs, 13 of 13 tests each. Canvas 2D, run once right after them,
passed 8 of 13: the five tests for moving 50 or 100 strokes failed, with 96 to 193 ms (p95).

**Three runs with 500 strokes.** Median / p95 / maximum in ms until the browser reports the frame as presented.
Experimental production build, headed, Intel Iris Xe, 90 Hz. Every sample is included.

| Action                                   | Limit | WebGL, runs 1 to 3                            | Canvas 2D, one run  |
| ---------------------------------------- | ----- | --------------------------------------------- | ------------------- |
| Ink follows the pointer                  | -     | 10 / 11 / 11, 10 / 11 / 21, 10 / 11 / 11      | 10 / 11 / 95        |
| Erase, first stroke gone                 | 50    | 9 / 18 / 55, 11 / 25 / 59, 11 / 24 / 50       | 13 / 24 / 24        |
| Erase, eraser lifted                     | 50    | 18 / 18 / 29, 19 / 19 / 19, 19 / 20 / 20      | 18 / 19 / 19        |
| Undo of an erase                         | 50    | 17 / 23 / 47, 14 / 24 / 29, 11 / 24 / 24      | 14 / 22 / 28        |
| Redo of an erase                         | 50    | 14 / 17 / 18, 19 / 24 / 41, 10 / 19 / 24      | 12 / 19 / 22        |
| Move by 40 px                            | 75    | 18 / 19 / 29, 19 / 30 / 30, 19 / 30 / 30      | 53 / 62 / 63        |
| Undo of it                               | 75    | 16 / 24 / 30, 22 / 37 / **173**, 18 / 24 / 34 | 24 / 44 / **250**   |
| Redo of it                               | 75    | 15 / 19 / 24, 17 / 28 / 37, 19 / 24 / 24      | 17 / 25 / 30        |
| Move to other places                     | 75    | 19 / 30 / 43, 26 / 38 / 49, 19 / 29 / 43      | 62 / **96** / 96    |
| Move of 50 crossing strokes              | 75    | 19 / 43 / 43, 19 / 42 / 42, 19 / 43 / 43      | 85 / **118** / 118  |
| Move of 50, mixed tools                  | 75    | 19 / 54 / 54, 19 / 43 / 43, 19 / 43 / 43      | 85 / **118** / 118  |
| Move of 100 crossing strokes             | 75    | 26 / 51 / 51, 19 / 43 / 43, 19 / 42 / 42      | 119 / **185** / 185 |
| Move of 100, mixed tools                 | 75    | 28 / 39 / 39, 19 / 43 / 43, 19 / 44 / 44      | 118 / **193** / 193 |
| Undo or Redo of these moves, highest p95 | 75    | 55, 41, 36                                    | 47                  |
| Move at pixel ratio 2                    | -     | 18 / 54 / 54, 19 / 52 / 52, 19 / 54 / 54      | 81 / 134 / 134      |

With 16 samples the p95 is the maximum. The first move after opening a page is usually the slow one, with 42 to
54 ms.

**Larger pages.** No limit applies. Highest p95 of the three WebGL runs, and of the one Canvas 2D run, in ms.

| Action                         | 1,000, WebGL | 1,000, Canvas 2D | 2,000, WebGL | 2,000, Canvas 2D |
| ------------------------------ | ------------ | ---------------- | ------------ | ---------------- |
| Move of 100 or 200 strokes     | **143**      | 353              | 54           | 467              |
| Undo or Redo of it             | 53           | 42               | 43           | 52               |
| Move by 40 px                  | 30           | 173              | 40           | 251              |
| Undo or Redo of the 40 px move | **661**      | 45               | 57           | 41               |
| Erase, eraser lifted           | 19           | 19               | 52           | 29               |
| Undo or Redo of an erase       | 52           | 104              | 42           | 41               |

**Outliers.** Nothing is left out.

- **Moves on pages with 500 strokes:** 1 of 1,044 times was over 75 ms, an Undo with 173 ms. **Erasing:** 3 of 240 were over
  50 ms, with 50, 55 and 59 ms, one per run and always the first stroke of an erase.
- One Redo took 661 ms and one Undo 173 ms, although the page needed at most 16 ms. One zoom took 1,101 ms, with a task of
  898 ms on the page. These runs were not traced. [Later traces](#where-the-slowest-actions-come-from) caught the same kinds.
- The slowest first move on 1,000 strokes took 143 ms, in the run with the busiest processor.
- Other programs used the processor. Its load at the end of each test was 28 to 90% in run 1, 12 to 56% in run 2 and
  12 to 64% in run 3, with 0.8 to 2.6 GB of free memory. For Canvas 2D it was 12 to 33%, so load does not explain its slower moves.
- For 5 of 48 first strokes of an erase on larger pages the exact time was not known. They are not in the numbers.

#### Where the slowest actions come from

The same edits were repeated for several minutes and every process of the browser was traced: 443 actions with 500 strokes
and 396 with 1,000, all with WebGL. Windows was also asked every 50 ms what the thread of the page was doing. Other programs
used 70 to 96% of the processor and about 0.8 GB of memory was free, so the times are worse than in the benchmark. Recording adds to them.

| Slowest cause of an action over 75 ms                              | 500 | 1,000 | Longest  | Whose time                                       |
| ------------------------------------------------------------------ | --- | ----- | -------- | ------------------------------------------------ |
| Windows call that puts the picture on the screen (`Present`)       | 4   | 2     | 4,126 ms | Windows and graphics driver, 1 to 3 ms processor |
| Windows call that asks for the screen timing                       | 1   | 1     | 291 ms   | Windows                                          |
| Thread of the page stopped                                         | 1   | -     | 730 ms   | Windows, 9 ms processor. Exact reason not proven |
| Graphics thread stopped                                            | 1   | -     | 300 ms   | Windows, 6 ms processor                          |
| Garbage collection, or code that runs again after a pause          | 2   | -     | 157 ms   | JavaScript engine, about 60 ms processor         |
| Browser paints the page, mostly text and buttons after a zoom step | 6   | 21    | 115 ms   | Graphics process, 15 to 45 ms. Not ink           |
| Several small parts                                                | 2   | 4     | 91 ms    | -                                                |

- **The late Undo and Redo.** An Undo took 1,315 ms and the Redo behind it 1,085 ms. About two minutes after its start,
  Chromium asked the graphics driver for information (`CollectDawnInfo`, 828 ms), and a `Present` of 575 ms followed. The
  page used 8 and 6 ms.
- **The app is not needed for it.** An empty page that only changes the color of a box had `Present` calls of 1,273 and
  610 ms among 714.
- **The late zoom.** In an earlier trace four handlers of the page took 180 to 877 ms with 5 to 10 ms of processor time. Nothing had been
  sent to the graphics card yet, and no garbage collection ran, while other threads went on. In the later run Windows
  reported the thread as waiting inside the system, not for a processor. Memory being read back from disk is likely, because
  Windows read 3,000 to 11,000 pages per second, but a test page that only used memory did not show it in 75 seconds.
- **No upload of data and no WebGL call** was the reason for any slow action. One wait of the page for the graphics process
  (`WaitForToken`) happened during a `Present`, in a task of the browser without page code.
- **Nothing was changed in the app,** because no cause was in it. Limits and samples are unchanged.
- **Canvas 2D in the same trace:** 142 of 267 actions needed more than 60 ms of real processor time in the graphics
  process, up to 1.7 seconds for a zoom. Those are the curves that WebGL avoids.

**Other work with WebGL**, `performance/ink.spec.ts`: page code while writing 0.9 ms per frame (p95), a
finished stroke on the screen after 24 ms (limit 50), panning 1.6 ms, pinching 6.8 ms and no long task in a minute of
writing. At first 9 of 11 passed. The two canvas memory tests expected no canvas outside the page, but WebGL
keeps two. The tests now require exactly these two and still none for Canvas 2D. Repeated, both pass
with both renderers.

**Memory.** 180 edits on a page of 500 strokes, then scrolling and switching documents. One run per build.

| Kind                                                    | Canvas 2D           | WebGL               |
| ------------------------------------------------------- | ------------------- | ------------------- |
| Calculated: page canvases                               | 3.6 to 6.8 MB       | 3.4 to 6.8 MB       |
| Calculated: stored pictures                             | 7.3 MB, 7.6 at most | None                |
| Calculated: shared surface                              | None                | 4.0 MB              |
| Calculated: texture and buffer                          | None                | 1.0 and 0.25 MB     |
| Measured by the browser: its second copy of the surface | None                | 4.0 MB              |
| **Together, without page canvases**                     | **At most 8 MB**    | **About 9.5 MB**    |
| Measured: heap when opened, after 180 edits, at the end | 13.6, 22.4, 19.3 MB | 13.5, 18.9, 19.1 MB |
| Measured: graphics process, private memory              | 186 to 248 MB       | 184 to 254 MB       |
| Measured: graphics memory of that process               | 142 to 184 MB       | 151 to 185 MB       |
| Measured: both, 11 s after the handwriting was closed   | 138 and 115 MB      | 133 and 105 MB      |

- **Real allocation.** Chromium's own memory report lists 4.00 MB for the surface, 4.00 MB for its second copy and 0.03 MB for the buffer
  at that moment. It does not list the texture of 1.0 MB, whose size follows from its format. So about 9.0 MB are in use, and 9.5 MB is the
  most when the buffer (0.25 MB) and the collected shapes (0.25 MB) are full. After the handwriting is closed the report has no graphics memory for WebGL.
- The sum for WebGL includes 0.25 MB that the page uses to collect the shapes. The surface does not grow with pages, strokes or
  pixel ratio. All of it is released 10 seconds after the last handwriting closes.
- The stored pictures are not kept beside WebGL.
- The graphics process belongs to the whole browser. The difference between the two is smaller than its normal variation.

**Look. The two are similar but not identical.** Side by side, with the differences:
[light](../specs/003-ink-input-hardware-verification/images/ink-renderers-light.png),
[dark](../specs/003-ink-input-hardware-verification/images/ink-renderers-dark.png),
[zoom and pixel ratio](../specs/003-ink-input-hardware-verification/images/ink-renderers-zoom.png). Final approval of the look is pending. Invented handwriting at 100% and pixel ratio 1. Values are of 255 and
only count pixels with ink. Dark mode differs by at most 2 points in each share.

| Content              | Differ by more than 8 | By more than 32 | Mean | Largest |
| -------------------- | --------------------- | --------------- | ---- | ------- |
| Thin pen, 1.2 px     | 51%                   | 2.6%            | 10.8 | 80      |
| Thick pen, 5 px      | 22%                   | 2.4%            | 4.9  | 67      |
| Pen with pressure    | 26%                   | 2.1%            | 6.0  | 67      |
| Pencil               | 41%                   | 1.7%            | 9.0  | 59      |
| Highlighter over ink | 13%                   | 0.8%            | 3.2  | 70      |
| Crossing strokes     | 14%                   | 0.2%            | 3.0  | 51      |
| Curves               | 28%                   | 0.8%            | 6.0  | 71      |
| Dots                 | 8%                    | 0.2%            | 1.6  | 48      |
| Shapes               | 17%                   | 0.5%            | 3.5  | 51      |
| Mixed, 50% zoom      | 29%                   | 6.3%            | 8.1  | 72      |
| Mixed, 300% zoom     | 6%                    | 0.7%            | 1.7  | 60      |
| Mixed, pixel ratio 2 | 9%                    | 1%              | 2.4  | 74      |

- The differences are in the soft edges. The total amount of ink differs by 0.14% at normal size and 0.18% at 50%. Single pixels of thin
  lines at 50% differ by up to 122, because Canvas 2D itself breaks such lines up there.
- **When the pen is lifted,** the picture changes less than with Canvas 2D: by at most 94 instead of 132 for the pen, 77 instead
  of 137 for the pencil and 24 instead of 30 for the highlighter.
- **When a selection is picked up,** nothing changes. **When it is put down,** single pixels change by up to 126 with both
  renderers, because highlighter returns to its place between other ink.
- Drawing with Canvas 2D and the exported SVG are unchanged. 360 strokes in light and dark gave the same drawing commands and the same
  file before and after the shared rules were introduced. Stored strokes are not changed.

**Browsers and failures**

| Check                                                                                              | Result                                                            |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `webgl-renderer.spec.ts`, Chromium 161, with and without graphics card                             | 18 of 18 each                                                     |
| `webgl-browsers.spec.ts`, Chromium 161, Firefox (Playwright 1586) and WebKit (Playwright 2405)     | 2 of 2 each. WebKit first failed twice, see below                 |
| Installed Chrome 159: renderer and frame specs                                                     | All pass. 4 of them, and one that was stopped, only when repeated |
| Installed Edge 159: renderer, frame and browser specs                                              | All 22 pass. 2 of them only when repeated                         |
| Same graphics card through OpenGL and through Vulkan instead of Direct3D: renderer and frame specs | 20 of 20 each                                                     |
| No WebGL, only a slow WebGL, broken shaders                                                        | Canvas 2D draws exactly its own picture                           |
| Context lost while writing, erasing and moving, and given back                                     | No empty picture, no lost stroke, same stored data                |
| Context lost with another document open, back while hidden or after returning                      | No lost stroke                                                    |
| Context lost three times                                                                           | Canvas 2D until the page is loaded again                          |
| Resources after closing the last handwriting                                                       | 0 after 10 seconds                                                |

**Repeated browser tests.** Chrome, Edge, Firefox and WebKit had tests that ran out of time or found no page after 5 seconds, while
other programs used most of the processor. They passed when repeated: WebKit three rounds, Edge three rounds in a row
after one more failure at opening the app. In WebKit the page showed its ink 0.7 seconds after loading. Load is the likely cause, not a proven one.

**Checks that could not be done**

| Check                                 | Why                                              | What was done instead, which does not replace it  |
| ------------------------------------- | ------------------------------------------------ | ------------------------------------------------- |
| Safari on a Mac or iPad               | No device. Safari does not exist for Windows     | Playwright's WebKit, which **is not Safari**      |
| NVIDIA, AMD, Apple or phone graphics  | The only graphics card here is Intel Iris Xe     | Same card and maker, through OpenGL and Vulkan    |
| A physical pen, with pressure         | Needs a person. A GAOMON GM116HD V2 is connected | Simulated pen input                               |
| A finger or pen on a real touchscreen | Needs a person                                   | Simulated touch input                             |
| Delay from the pen to the light       | The browser cannot measure it                    | Time until the browser reports the frame          |
| A real driver restart or sleep        | Would disturb other programs on this computer    | Context taken away by the browser's test function |

**Test with a real pen, for a person.** Start `npm run dev` and open the app. For WebGL, run
`localStorage.setItem('paperleaf.experimental.inkRenderer', 'webgl')` in the browser console and reload. Remove the entry for Canvas 2D.
Do every step with both, and note the model of the tablet, the browser, and pass or fail.

1. Write a few lines slowly and fast. The ink follows the pen, without gaps, jumps or missing starts.
2. Press lightly and firmly. The lines get thinner and thicker.
3. Lift the pen many times. No line jumps, flickers or changes its look noticeably.
4. Zoom to 200% and write at once. The ink is under the pen.
5. Select some writing, move it, undo and redo. Nothing disappears, even for a moment.
6. Erase a few strokes, undo, and reload the page. All strokes are there.
7. Let the computer sleep and wake it with the page open. All ink is there and writing works.

#### Complete test suites with both renderers

All 24 functional specs, two workers. WebGL ran headed on the real graphics card, except the screenshots. The performance specs
ran one at a time, because work beside them changes the times.

| Run                                              | Canvas 2D              | WebGL                            |
| ------------------------------------------------ | ---------------------- | -------------------------------- |
| First, on the development server                 | 253 passed, 5 failed   | 231 passed, 21 failed, 6 skipped |
| Second, after the fix below, on production build | 258 passed, 1 failed   | 251 passed, 2 failed, 6 skipped  |
| `performance/ink-edits`, 500 to 2,000 strokes    | 7 passed, **6 failed** | **13 passed**                    |
| `performance/ink`                                | 11 passed              | 10 passed, 1 failed              |
| `performance/library-scale`                      | 1 passed, 3 failed     | 4 failed                         |
| `performance/save-latency`                       | 1 passed               | 1 passed                         |

`multi-tab.spec.ts` always needs the development server. The 6 skipped tests check how Canvas 2D stores its pictures.

**A fault in the app, now fixed.** "areas in a document at 200%" found the ink 17 px beside the pen, and 10 px with Canvas 2D. The position of a
handwriting area was read at once, but its width came from the browser one frame later. A pen that touched the area
before that frame, right after a zoom, **saved** its stroke in the wrong place. The fault is older than WebGL and is also in the last commit. Both
are now measured together. A new test in `position.spec.ts` holds the report of the new size back: 106 px beside the pen before the
fix, under it afterwards.

**Every other failure**

| Test                                                           | Cause                                                                                                                                                | Certain? |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Most tests of the first run that ran out of time               | Starting the browser and the app took 15 to 33 of 30 seconds on a busy computer. On the production build they passed                                 | Likely   |
| Three screenshots, first WebGL run                             | The window. Canvas 2D headed differs by exactly the same number of pixels. Headless they pass with WebGL                                             | Yes      |
| "presence shows a document open in another tab"                | 6 seconds after the tab was closed the browser still held its locks, so the label was right. The test now waits for the browser first                | Yes      |
| "writing without a pause is covered by the recovery journal"   | After nine strokes the computer paused for longer than the 600 ms of autosave, which then saved. The test now uses the longest delay in the settings | Yes      |
| "large notebook revalidates only loaded pages"                 | Cold development server. The app opens 300 pages in 0.7 to 1.7 s on the production build                                                             | Likely   |
| "ink moved over and under highlighter", once with WebGL        | WebGL had not drawn after 5 s. It then started in 40 of 40 new pages within 171 ms, and three repeated rounds passed. The test now reports the state | **No**   |
| "pinch keeps the paper between the fingers", in an earlier run | The test waited 100 ms, not for a frame. With frames delayed by 160 ms it failed by exactly one step. It now waits for two frames                    | Yes      |
| Long tasks while writing, once with WebGL: 287, 286 and 58 ms  | Almost no work in the two long ones. No long task in three repeated minutes                                                                          | Likely   |
| First move in a large library: 131 to 293 ms, limit 100        | Not from this work. Eight runs per build, taken in turns: over the limit 3 times each, up to 619 ms in the last commit and 421 ms now                | Yes      |

The single "moveIntoFolder" of the library test took over its limit of 1 second once and was not traced.

**Editing with 500 strokes in this run,** highest p95: erasing with Undo and Redo 24 ms with WebGL and 24 ms with Canvas 2D (limit 50).
Moving 73 and 484 ms (limit 75), its Undo and Redo 24 and 72 ms. The 73 ms are close to the limit: the first move after
opening the page took 185 ms and the second 73, the other 30 at most 31.

The errors of all failed tests and all times are kept in
[the evidence file](../specs/003-ink-input-hardware-verification/evidence/runs-2026-12-28.md). The recordings of the failures were deleted by mistake.

#### Start of WebGL and the first move

**Start: a fault of the app, now fixed.** Asking for a WebGL context stopped the page for 249 to 506 ms when a page with 500 strokes opened, because
the graphics process was still drawing that page with Canvas 2D. On an almost empty page it was 9 to 86 ms. A wait like this can also
explain the start that once took over 5 seconds, but that is not proven.

| Delay before the start, 500 strokes | The page stops for (4 openings each) |
| ----------------------------------- | ------------------------------------ |
| None                                | 292, 342, 348, 376 ms                |
| 300 ms                              | 6, 51, 78, 94 ms                     |
| 600 ms                              | 6, 7, 7, 7 ms                        |
| 1,000 ms                            | 5, 5, 6, 7 ms                        |
| 1,500 ms                            | 5, 5, 6, 7 ms                        |

WebGL now starts one second after the first handwriting has opened, when the browser is idle and nobody writes. The new benchmark
"WebGL starts without stopping a full page that opens" measured 329 ms (p95) before and 8 ms after, with a limit of 50.
Until then Canvas 2D draws, so an edit in the first second has the speed of Canvas 2D.

**First move.** In six new pages the first move took 19 to 39 ms and later ones 17 to 29 ms. The code of the page runs for the first time, so its handler
needs 9 to 20 ms instead of 5 and one frame is missed. Canvas 2D has the same (10 to 27 ms). It is not the start of WebGL, and the
limit is met, so nothing was changed. **The first move of 185 ms did not come back.** That run was not traced, so its cause is
not proven.

**Changed tests.** No check of the recovery, zoom and pinch tests was removed or made weaker. They only wait differently: for two frames, for the browser to close a tab,
and with an autosave delay of 3 seconds instead of 0.6, so the journal is now tested with that delay only. With WebGL, two tests of complete redraws count one copied part instead of
each line, and still compare the picture. For Canvas 2D they are unchanged. Tests without WebGL now wait until the app has tried to use it.

**Steady ink.** `continuous.spec.ts` compares the ink in every frame that is shown while writing, lifting the pen, zooming, moving, and undoing and
redoing, in light and dark. It passes with both renderers. With ink deliberately missing for one frame it fails.

**Size.** Normal build: entry chunk 200.80 kB (limit 201.01), handwriting chunk 49.42 kB instead of 48.85, no WebGL code.
Experimental build: 200.79 and 50.00 kB, and 4.83 kB more that load only when the renderer is turned on.

#### Runs after the later start of WebGL

| Run                                               | Canvas 2D            | WebGL                           |
| ------------------------------------------------- | -------------------- | ------------------------------- |
| Ink and notebook specs, Canvas 2D also Rename     | 158 passed, 1 failed | 130 passed, 1 failed, 6 skipped |
| `performance/ink`, busy computer                  | 10 passed, 1 failed  | 10 passed, 1 failed             |
| `performance/ink-edits`, processor up to 98% busy | -                    | 10 passed, **4 failed**         |
| `performance/ink-edits`, processor 8 to 16% busy  | -                    | **14 passed**                   |

**Moves with WebGL depend on the load.** On the quiet computer no single move, Undo or Redo of 500 to 2,000 strokes took over
75 ms; the highest p95 was 41 ms for a move and 24 ms for its Undo and Redo. On the busy computer single actions took 107 to 504 ms. Four rounds of three tests,
in turns with the build that starts WebGL at once, failed one test each: 397 and 235 ms with the later start, 142 and 504 ms
without it. So the later start is not the cause. In the slow Redos the code of the page ran for at most 27 ms. The rest of the time passed outside
it, in the browser, the graphics driver or Windows. Two slow moves had a page task of 314 and 463 ms. Neither was traced, so this
is not explained further. **The limit of 75 ms is therefore met on a quiet computer only.**

**A test that drew too early.** "stored pictures are not used after a change from another tab" failed twice on the busy computer. The second tab drew before
the change of the first had arrived. With that message held back on purpose, the app behaves correctly: the second
tab keeps its stroke, saves nothing over the other version and asks which one to keep. The test now waits until the second tab shows the move and its Undo.
It then passed in 5 of 5 runs alone, and in the whole file with both renderers. All its earlier checks are still there.

Long tasks while writing (2 with WebGL, 18 with Canvas 2D) did not come back in two repeated minutes with each renderer. "handwriting paper" ran out of
time once while the title was filled in, before any ink, and passed when repeated.

#### Conditions for WebGL as the default

Recommended, all of them open:

1. The look is approved from the pictures side by side.
2. The benchmark passes in several runs on a quiet computer, and a slow move on a busy computer is traced to its cause.
3. The drawing tests pass on at least one computer with another graphics chip, such as AMD, NVIDIA or Apple.
4. Real Safari draws correctly, or keeps Canvas 2D until it is tested. WebKit in the tests is not Safari.
5. Writing with a real pen works. Until then the default would rest on simulated input.
6. Canvas 2D stays as the fallback, with a setting to go back to it.

### Repeated checks before completion

Made on 2026-12-29 with the production build and Canvas 2D, headed, without changed time limits. Runs marked with a star
overlapped with tests of other projects. All runs are listed, in the order they were made.

| Run                                   | Passed     | Result                                                                    |
| ------------------------------------- | ---------- | ------------------------------------------------------------------------- |
| `npm run check`, 1\*                  | 477 / 477  |                                                                           |
| Writing, panning, zoom and memory 1\* | 11 / 11    | Finished stroke presented after 30 ms (p95, limit 50)                     |
| Erase, move and memory 1\*            | 2 / 2      | See below                                                                 |
| Writing, panning, zoom and memory 2\* | **9 / 11** | "Writing on a full page" and "long tasks" ran out of time after 6 minutes |
| Erase, move and memory 2              | 2 / 2      | See below                                                                 |
| Writing, panning, zoom and memory 3   | 11 / 11    | 22 ms                                                                     |
| Erase, move and memory 3              | 2 / 2      | See below                                                                 |
| `npm run check`, 2                    | 477 / 477  |                                                                           |
| Writing, panning, zoom and memory 4   | 11 / 11    | 21 ms                                                                     |
| Erase, move and memory 4              | **1 / 2**  | Undo of a move missed its limit                                           |
| Writing, panning, zoom and memory 5   | 11 / 11    | 22 ms                                                                     |

| p95 in ms                     | Limit | Run 1\* | Run 2 | Run 3 | Run 4   |
| ----------------------------- | ----- | ------- | ----- | ----- | ------- |
| Erase, Undo and Redo, highest | 50    | 23      | 24    | 23    | 24      |
| Move finished                 | 75    | 62      | 53    | 53    | 53      |
| Undo that move                | 75    | 23      | 24    | 22    | **835** |
| Redo that move                | 75    | 24      | 23    | 25    | 23      |

- **The two tests that ran out of time:** Windows reported too little memory at 02:00 and 02:06, during that run, and
  another program's database service crashed. This is the likely cause, but it is not proven. In the writing test the page
  element was missing, so the number of strokes was never compared.
- **The slow Undo:** two of the 20 key presses took 835 and 1,624 ms. They are one pause apart, which fits a single stall of about
  1.6 seconds. The app had already painted at its start. The cause is not known. No other tests ran and Windows
  reported nothing. Single stalls were also seen in earlier runs. The limit for moving decides F020 only.

### Memory, size and startup before the stored pictures

| Value                                               | Old                 | New              |
| --------------------------------------------------- | ------------------- | ---------------- |
| JavaScript heap added by 60 erases with Undo        | 0.6 and 0.6 MB      | 0.6 and 0.5 MB   |
| Canvas memory, 8 pages, pixel ratio 1 and 2, zoomed | 27 and 61 MB        | 27 and 61 MB     |
| Undo of 100 strokes, page and typed note            | below 10 MB (limit) | 1.1 and 1.7 MB   |
| 50 rounds of work on a full page                    | 0.8 to 1.5 MB       | 1.6 MB (limit 5) |
| Entry chunk, gzip                                   | 200.87 kB           | 200.96 kB        |
| Handwriting chunk, loaded on demand, gzip           | 46.2 kB             | 47.1 kB          |
| All scripts, gzip                                   | 557.6 kB            | 558.6 kB         |
| First paint, median / maximum of 11 starts          | 644 / 752 ms        | 588 / 808 ms     |
| Page loaded, median / maximum                       | 662 / 807 ms        | 617 / 828 ms     |

No canvas, buffer, worker or dependency was added at that point. The bounds of strokes are kept with the strokes and released with
them. No detached canvas or extra listener was found. The difference at startup is within the variation.

### Remaining limits

- Zoom, a new size, another theme or pixel ratio and a new order of strokes still draw the whole page once.
- Without graphics acceleration, a few soft edge pixels at the border of a changed area differ from a complete
  redraw, by at most about a fifth of the brightness range. They do not add up.
- The end of a move of 50 strokes takes up to 117 ms (p95) with Canvas 2D, and 151 ms for 100 crossing strokes. The limit of 75 ms stays and is not met.
- Undo steps whose pictures no longer fit into 8 MB are painted again. At pixel ratio 2 an Undo or Redo of a move then takes up
  to 121 ms (p95). At pixel ratio 1 about 20 moves of 50 strokes fit.
- On a busy computer all times grow.
- One computer, one browser version, simulated input and a computer that was not idle.

## Ink input: results

Same branch, after the software changes. All input was simulated. **No physical mouse, pen, tablet or
touchscreen was tested**, so nothing here says how a real device behaves.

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
result, so it does not count for the mouse row R1 in the hardware matrix.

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

M6 stopped at a real fault, which is **fixed since**, see the section above. Rename in the right-click menu of the library tree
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
- In this build, an erase, move, Undo, remote change or zoom still drew the whole page once, and holding
  Space to pan could scroll the page. Both changed later, see
  [Faster ink edits, Space and Rename](#faster-ink-edits-space-and-rename).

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
F001 or F002. Relevant browser specs passed locally before the merges: 52 of
52 for F001 and 72 of 72 for F002.

**F003: Ink Input and Hardware Verification** was completed on 2026-12-29, based on
automated verification and acceptance by the project owner. Its pull request,
[#4](https://github.com/Hayzen2/PaperLeaf/pull/4), holds the merge commit and the CI results.

- **The hardware gate was closed by this acceptance, not by tests.** No physical mouse,
  touchscreen or pen tablet was tested. All input was simulated.
- The last automated results, including the failed runs, are under
  [Repeated checks before completion](#repeated-checks-before-completion).
- F020 stays open: the time limit for moving ink is not met reliably. The WebGL renderer stays an
  experiment, off by default and not part of normal builds.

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

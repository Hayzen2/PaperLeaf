# F003: Ink Input and Hardware Verification — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

Status: **Revision 5. G1 and G2 are met. The software tasks T2 to T10, with T8b, are done, except the
physical mouse row. Commits, pushes and the merge need the gates in §2.**

**Goal:** Make handwriting input reliable with mouse, pen and touch, and record
how it behaves on real devices.

**Architecture:** One gesture is active per window. A small module without Vue or browser
code decides what overlapping pointers do and how an action ends. `InkSurface.vue` carries
it out. The drawing engine, stroke format and database stay the same.

**Tech stack:** Vue 3, TypeScript, Pinia, Canvas 2D, Pointer Events, Vitest,
Playwright (Chromium).

**Spec:** [spec.md](spec.md) and [design.md](design.md).

## Global constraints

- No new dependency, database schema change or stroke format change. Schema stays 5.
- Entry chunk grows by at most 1 kB gzip (200.01 kB at the last measurement).
- Playwright: at most 2 workers, one run at a time, only named spec files, through
  `npm run test:e2e -- <files>`. Never the full suite. Performance specs run alone.
- `npm run check` and `npm run build` pass before every commit.
- Source comments use simple English and never mention task or requirement IDs.
- Simulated input is never recorded as a hardware result.
- Each fix starts with a failing test, or a recorded device failure if a test
  cannot reproduce it.
- Benchmarks run alone against production builds, and check that they reached Paperleaf.
- Targets are never weakened, and exceptions never added, without your decision.

## Review focus

Cases that are easy to miss. Each has a test in the task named.

1. Closing a document tab during a stroke: the stroke is saved, and the record is released
   afterwards (T4).
2. Reusing strokes from a typed note: the list and each stroke are plain data and can be
   stored. The test data is not frozen, because freezing hides the problem (T8).
3. Capture lost for an old mouse action arrives after the next click, which has the same
   pointer number: the new stroke continues, because it has another identity (T2, T3).
4. A palm stays down between two pen strokes: the second stroke is complete (T3).
5. A page that contains an old invisible dot shows it after the update (T7).
6. A stroke ends while text is being composed in the same note: the text stays protected (T4).

## 1. Files

| File                                                                     | Change                                                      | Tasks       |
| ------------------------------------------------------------------------ | ----------------------------------------------------------- | ----------- |
| `src/features/ink/gestures.ts`                                           | New. Gesture rules and the one active gesture               | T2          |
| `src/features/ink/inkStore.ts`                                           | Holds the gesture object. `drawing` is derived from it      | T3          |
| `src/features/ink/components/InkSurface.vue`                             | Uses the gesture object, scale, keys, reuse of stroke data  | T3–T9       |
| `src/features/ink/types.ts`                                              | `readonly` stroke data                                      | T8          |
| `src/features/ink/pointerInput.ts`                                       | New. `contactOf`, `toSurfacePoint` and pressure rules       | T2, T6, T7  |
| `src/features/ink/plainStrokes.ts`                                       | New. Stroke data without Vue proxies                        | T8          |
| `src/features/ink/drawing/geometry.ts`                                   | `replaceStrokes`, `dotPressure`                             | T7, T8      |
| `src/features/ink/drawing/surfaceCanvas.ts`                              | New. Canvas size and view, used by both canvases            | T8b         |
| `src/lib/usePixelRatio.ts`                                               | New. Follows the pixel ratio of the screen                  | T6          |
| `src/features/notebooks/pageStack/inkHistory.ts`, `useInkPageRecords.ts` | Loaded pages share strokes with Undo                        | T8          |
| `src/features/ink/drawing/renderer.ts`, `inkSvg.ts`                      | Still dots                                                  | T7          |
| `src/features/ink/drawing/basePainter.ts`                                | New. Adds strokes, redraws changed areas or redraws all     | T8b, T15    |
| `src/features/ink/drawing/changedAreas.ts`                               | New. Finds the areas that an edit changed                   | T15         |
| `src/features/ink/drawing/decodedStrokes.ts`                             | New. Reuses decoded strokes for equal copies                | T15, T19    |
| `src/features/ink/drawing/regionStore.ts`                                | New. Pictures of changed parts for Undo and Redo            | T19         |
| `src/features/library/components/LibraryTree.vue`                        | Rename from a menu gets and keeps the focus                 | T17         |
| `src/features/notebooks/components/InkPageStack.vue`                     | Ends the action before release. Zoom around the fingers     | T4, T5      |
| `src/features/editor/components/DocumentEditor.vue`                      | Ends the action before release                              | T4          |
| `src/features/workspace/workspaceStore.ts`                               | `closeTab` ends the action first                            | T4          |
| `src/features/documents/documentStore.ts`                                | Protection per source: pointer or composition               | T4          |
| `src/features/workspace/components/WorkspaceShell.vue`                   | Ends the action when hidden. `isTextTarget` moves out       | T4, T9      |
| `src/lib/textTarget.ts`                                                  | `isTextTarget`, moved without changes                       | T9          |
| `src/features/ink/components/HandwritingToolbar.vue`                     | Stylus-only button                                          | T9          |
| `src/features/settings/components/sections/HandwritingSection.vue`       | Text that matches tested devices                            | T13         |
| `tests/e2e/support/pointer.ts`                                           | New. Simulated pen and touch through the debugging protocol | T1          |
| `tests/unit/ink/`, `tests/integration/ink/`, `tests/e2e/ink/`            | New tests                                                   | T1–T10      |
| `tests/e2e/performance/ink.spec.ts`                                      | New. Timing and memory                                      | T1, T8, T10 |

## 2. Approval gates

| Gate | Needed before                             | Condition                                                                                                                                 |
| ---- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| G1   | T1                                        | **Met.** You approved the documents and Q7. This commit contains documents only                                                           |
| G2   | T2                                        | **Met** on 2026-12-23. Baseline seen, T8b added, target for presented frames added, other targets unchanged                               |
| G3   | The first implementation commit and push  | You approve committing and pushing code to `feat/003-ink-input-hardware-verification`. The approval for the documents does not cover code |
| G4   | Calling the software complete             | T1 to T10 done, every criterion in spec §8.1 that can be checked before a merge passes, no known blocking defect. HW-1 is not needed      |
| G5   | Merge to `main`                           | G4, T13 done, CI green on the exact pushed commit, and your explicit approval for **Path A** or **Path B**                                |
| G6   | Checking F003 in `docs/tasks.md` (Path A) | HW-1 to HW-4 pass (AC-18), CI green on `main` after the merge, and your approval                                                          |

**Path A:** G5, then G6 with all hardware results. **Path B:** G5 with hardware pending. F003
stays unchecked, its entry lists the pending rows R1 and R3 to R5, and other features go on. When
a device becomes available, T11 and T12 run for that row, and G6 follows.

## 3. Tasks

T1 to T4 run in order. T5 to T9, with T8b after T8, follow one at a time, because they change the same component.
Then T10, T13 and T14. T11 and T12 run whenever a device is available, before or after the merge.

### T1: Baseline and test tools

**Files:** create `tests/e2e/support/pointer.ts`, `tests/e2e/ink/input-devices.spec.ts`,
`tests/e2e/performance/ink.spec.ts`, `tests/e2e/support/performanceTrace.ts`. Change
`playwright.config.ts` (optional port).

**Produces:**

```ts
export interface PenOptions {
  pressure?: number
  button?: 'tip' | 'barrel'
}
export async function pointerInput(page: Page): Promise<{
  pen(
    type: 'down' | 'move' | 'up' | 'hover',
    x: number,
    y: number,
    options?: PenOptions,
  ): Promise<void>
  /** The full list of fingers on the screen after this change. */
  touch(
    type: 'start' | 'move' | 'end' | 'cancel',
    fingers: { id: number; x: number; y: number }[],
  ): Promise<void>
}>
export async function storedStrokes(page: Page, pageId: string): Promise<EncodedStroke[]>
```

- [x] Confirm that the branch starts from current `main`. Read spec §2 again and
      correct it if `main` changed.
- [x] Write `pointerInput` with `Input.dispatchMouseEvent` (`pointerType: 'pen'`) and
      `Input.dispatchTouchEvent`. The protocol has no eraser end, so unit tests and
      hardware cover that.
- [x] Add tests "mouse, pen and touch each draw one stroke" and "stylus-only: one
      finger scrolls and leaves no mark". Both pass on the current code.
- [x] Write the performance spec from design §12. It only records results until T10.
- [x] Copy the production build of `main` out of the repository as the baseline build.
- [x] Run the performance spec three times against it. Record results, conditions and
      versions in `docs/verification.md`. Stop for G2.

Run: `npm run test:e2e -- tests/e2e/ink/input-devices.spec.ts` (2 passed), then
`npm run test:e2e -- tests/e2e/performance/ink.spec.ts --headed` against the production server.

### T2: Gesture rules

**Files:** create `src/features/ink/gestures.ts` and `tests/unit/ink/gestures.test.ts`.
**Produces:** the interface in design §2.1.

- [x] Failing tests, one per row or cell of: the endings table (FR-10), the overlap table
      (design §4) and the start rules (FR-33). Include eraser `button: 5` and
      `buttons: 32`, barrel `button: 2`, and `contactOf` with an empty pointer type (mouse).
- [x] Failing tests for ownership, with a fake `protect` that records its calls:
  - a pen on page 2 during a touch action on page 1: calls in order are `end('discard')` for
    page 1, `protect(p1, false)`, `protect(p2, true)`, `begin` for page 2;
  - ending twice calls `end` and `protect(id, false)` once;
  - every gesture has a new id, also after `reset()` and when pan becomes pinch;
  - `interrupt(oldId)` and `captureLost(oldId, pointerId)` do nothing while a newer gesture is
    active, also with the same pointer number, surface and document. `isActive(oldId)` is false;
  - `interrupt()` without an id ends whatever is active;
  - protection is released if `end` throws, and the next action can start;
  - an ignored touch stays ignored after the pen lifts, and a new touch beside it is ignored;
  - a primary touch, a reused number and `reset()` each forget old touches;
  - a third finger, and the finger left after a pinch, do nothing.
- [x] Implement `resultOf`, `contactOf` and `createGestureOwner`. `end` always runs the four
      steps of design §2.1 in that order.

Run: `npx vitest run tests/unit/ink/gestures.test.ts`.

### T3: One active gesture in the app (K1–K5, K10)

**Files:** `inkStore.ts`, `InkSurface.vue`, `input-devices.spec.ts`; create
`tests/e2e/ink/interruptions.spec.ts`.

**Produces:** in `inkStore`, `gesture: GestureOwner` and `drawing: ComputedRef<boolean>`, which is
false while panning and pinching.

- [x] Failing browser tests in `input-devices.spec.ts`:
  - "a palm does not change a pen stroke", for stylus-only on and off, one and two contacts,
    before and during the stroke: 1 stored stroke from x 100 to 200, and the paper has not moved;
  - "a palm on the next page does not hide or lose the stroke";
  - "a palm that stays down does not block the next stroke";
  - "a finished touch stroke stays when the pen arrives";
  - "a pen interrupts touch on another page", for draw, erase, move, pan and pinch: page 1 is
    unchanged and page 2 has 1 stroke;
  - "hover, other buttons and barrel contact leave no mark".
- [x] Failing browser tests in `interruptions.spec.ts`:
  - "a cancelled touch leaves no mark"; "a cancelled pen keeps the stroke";
  - "a cancelled eraser brings strokes back", "a cancelled move returns the strokes and keeps
    the selection", "a cancelled shape disappears": the save status, stored revision and Undo
    button are unchanged;
  - "changing tool during an action affects the next one";
  - "leaving the canvas continues the stroke, and lifting outside ends it";
  - "20 strokes without a pause are all stored in order", and 20 Undo steps on a page remove them.
- [x] Forward all pointer events to `ink.gesture`. Keep the returned id for cleanup, frames, timers
      and "capture lost", and check `hasPointerCapture` first for the last one.
- [x] Copy the tool settings at pointer down. Set the active page only when a gesture starts.
- [x] Remove `cancelGesture`, `finishDrawing` and the old gesture flags.

Run: `npm run test:e2e -- tests/e2e/ink/input-devices.spec.ts tests/e2e/ink/interruptions.spec.ts`.

### T4: End actions before anything is released (K12, FR-34)

**Files:** `InkSurface.vue`, `InkPageStack.vue`, `DocumentEditor.vue`, `workspaceStore.ts`,
`WorkspaceShell.vue`, `documentStore.ts`, `interruptions.spec.ts`,
`tests/e2e/workspace/multi-tab.spec.ts`,
`tests/integration/documents/documentStoreConflict.test.ts`.

**Produces:** `interact(id: string, active: boolean, source?: 'pointer' | 'composition'): void`,
with `'pointer'` as the default.

- [x] Failing tests in `interruptions.spec.ts`. After each, the stroke is stored, and a second
      stroke can be drawn:
  - "a stroke is kept when its page leaves the view";
  - "a stroke is kept when its document tab is switched", and "closed", each for a handwritten
    note and a typed note;
  - "a stroke is kept when handwriting mode is turned off";
  - "a stroke is journaled when the browser tab is hidden", with autosave held back;
  - "after an interrupted eraser, strokes are back, Undo works and hovering changes nothing";
  - "Space is released when the window loses focus" (S1).
- [x] Failing tests in `multi-tab.spec.ts`:
  - "a palm that lifts does not end protection";
  - "a remote change during an interrupted stroke gives a conflict with both versions";
  - "a remote change during a discarded move simply refreshes the page";
  - "a remote deletion during an interrupted stroke offers to keep it".
- [x] Add the calls of design §8.1 at the places named there, before the existing cleanup.
- [x] Failing integration tests in `documentStoreConflict.test.ts`, with a change from another
      connection while both sources are active:
  - the pointer ends first, then composition; and the other way round: the change is handled only
    after the second one, and local edits lead to a conflict with both versions;
  - ending the same source twice does not release the other;
  - with one source, everything works as before.
- [x] Failing browser test in `multi-tab.spec.ts`: "a stroke during text composition keeps the text
      protected". Another test closes the editor during composition: the document is not left
      protected.
- [x] Change `interact` as in design §8.3 and pass `'composition'` from `DocumentEditor.vue`.

Run: `npm run test:e2e -- tests/e2e/ink/interruptions.spec.ts`, then
`npm run test:e2e -- tests/e2e/workspace/multi-tab.spec.ts`, and
`npx vitest run tests/integration/documents`.

### T5: Two-finger pan and pinch (K6, K7, S6)

**Files:** `InkSurface.vue`, `InkBlockView.vue`, `InkPageStack.vue`; create
`tests/e2e/ink/gestures.spec.ts`.

**Produces:** event `zoom: [next: number, anchor?: { clientX: number; clientY: number }]`.

- [x] Failing tests: "two fingers scroll the page" in both modes (320 px drag scrolls
      320 ± 2 px, 0 strokes); "a pinch works across two pages"; "pinch keeps the paper between
      the fingers" (at most 8 px); "a third finger leaves no mark"; "one finger draws after a
      pinch has fully ended"; "one finger after a hidden tab is not a pinch"; "a zoomed
      handwriting area pans with two fingers".
- [x] Scroll by the movement of the midpoint. Apply the anchor after the layout updates.

Run: `npm run test:e2e -- tests/e2e/ink/gestures.spec.ts`.

### T6: Position at every zoom (K8, S2)

**Files:** `geometry.ts`, `InkSurface.vue`; create `tests/unit/ink/coordinates.test.ts`,
`tests/e2e/ink/position.spec.ts`.

**Produces:**

```ts
export function toSurfacePoint(
  client: { x: number; y: number },
  rect: { left: number; top: number; width: number; height: number },
  view: { width: number; height: number; pan: { x: number; y: number }; zoom: number },
): { x: number; y: number }
```

- [x] Failing unit tests, with a canvas 800 wide in layout pixels:
  - 1200 px wide on screen, zoom 1, no pan: 300 px from the left gives x = 200;
  - 1600 px wide on screen, zoom 3, pan x = 60: 660 px from the left gives x = 90;
  - the result does not depend on `devicePixelRatio`;
  - encoding and decoding changes a position by at most 0.05;
  - simplifying keeps the first and last point, and moves the line by at most 0.4.
- [x] Failing browser tests, start and end within 1 CSS px:
  - pages at 50, 100, 150 and 200%, also scaled down in a narrow window;
  - areas at document 50, 100, 150, 200% combined with area 50, 100 and 300%, with and
    without a pan offset;
  - after scroll and resize, in portrait and landscape, at pixel ratios 1, 2 and 3, and after
    the ratio changes while the page is open;
  - "strokes keep their coordinates after zoom, paper size and spacing changes";
  - "pages show the same strokes after leaving the view".
- [x] Use the function in `toBlock`, and divide pan movement by the screen scale. Add a pixel
      ratio listener only if the S2 test fails.

Run: the unit file, then `npm run test:e2e -- tests/e2e/ink/position.spec.ts`.

### T7: Dots, pressure and eraser (K9, S3, S4, S5)

**Files:** `geometry.ts`, `renderer.ts`, `inkSvg.ts`, `InkSurface.vue`; create
`tests/unit/ink/pressure.test.ts`, `tests/unit/ink/renderer.test.ts`,
`tests/e2e/ink/tools.spec.ts`.

**Produces:**

```ts
/** `previous` is the last value in the same stroke. */
export function normalizePressure(
  device: Device,
  pressure: number | undefined,
  previous?: number,
): number
/** Gives a finished stroke medium pressure if the pen reported only zeros. */
export function settlePressure(points: StrokePoint[], reported: boolean): StrokePoint[]
```

- [x] Failing unit tests: mouse and touch with any value give 0.5; pen 0.3 gives 0.3; 0.004 and 0
      give 0.01; 1.5 gives 1; `NaN` and `undefined` give the previous value, or 0.5; a stroke with
      only zeros ends as 0.5; a stroke with 0, 0.2, 0 ends as 0.01, 0.2, 0.01; a light point
      still has the light width after encoding and decoding.
- [x] Failing renderer tests: `arc` is called once for points that are all in one place, also for a
      stored stroke. Existing stored strokes give the same drawing calls as before.
- [x] Failing browser tests: "a still press leaves a visible dot" for pen, pencil and highlighter,
      pressure on and off; "a fast eraser removes every stroke it crosses"; "the eraser keeps the
      paper".
- [x] Browser tests for tools without coverage: highlighter transparency, shapes, and lasso
      select, move and Undo.
- [x] Check still dots in SVG output, and fix only if missing. Use the event itself when the
      combined event list is empty.

Run: the unit files, then `npm run test:e2e -- tests/e2e/ink/tools.spec.ts`.

### T8: Undo memory and shared data (K15)

**Files:** `types.ts`, `InkSurface.vue`; create `tests/unit/ink/sharing.test.ts`,
`tests/integration/ink/strokePersistence.test.ts`, `tests/integration/ink/pageHistory.test.ts`.

**Produces:** in `geometry.ts`,
`replaceStrokes(current: readonly EncodedStroke[], changed: ReadonlyMap<string, InkStroke | null>, added?: readonly InkStroke[]): EncodedStroke[]`.
`null` removes a stroke.

- [x] Failing unit tests: unchanged strokes are the same objects; a moved stroke is a new object
      with the same id, and the old one is unchanged; frozen input raises no error.
- [x] Integration tests. The first uses frozen data. The others use data that is not frozen:
  - 200 steps of draw, erase and move, then all Undo, all Redo, and new edits after a partial Undo:
    every state equals a copy made earlier. Unchanged strokes are shared across all steps. Step 201
    drops the oldest;
  - strokes are unchanged after save and reload, version restore, backup and restore;
  - strokes read through a reactive node view, and lists that already contain a proxy, can be saved
    (no `DataCloneError`), and `isReactive` is false for the list, each stroke and its points;
  - the stored strokes equal the output of the current `encodeStroke` exactly, also for unchanged
    strokes after several edits;
  - a discarded action writes nothing, and a page released from memory reloads its strokes;
  - a change from another connection gives a conflict and keeps the stroke for recovery.
- [x] Failing browser tests in the performance spec, named "memory": 100 short strokes on a full page
      add at most 10 MB, on a page and in a typed note.
- [x] Make stroke data `readonly`. Apply `toRaw` to the list and to each stroke
      before reusing them, and create every new list with `replaceStrokes`. Keep decoded strokes
      in a map for the current list only, and clear it on unmount.

Run: `npx vitest run tests/unit/ink tests/integration/ink`, then
`npm run test:e2e -- tests/e2e/performance/ink.spec.ts --grep "memory" --headed`.

### T8b: Drawing only what changed (K16, K17)

**Files:** `InkSurface.vue`, `inkStore.ts`; create `src/features/ink/drawing/basePainter.ts`,
`tests/unit/ink/basePainter.test.ts`, `tests/e2e/ink/rendering.spec.ts`.

**Produces:** `createBasePainter()` with `paint(canvas, view, strokes, dark, hidden?)`, which decides
between adding strokes and a complete redraw, and `forget()`.

- [x] Failing unit tests with a recorded drawing context: an added stroke draws only itself; erased,
      moved, reordered, hidden or replaced strokes, and each change of size, zoom, pan, theme or canvas,
      redraw everything; the same input draws nothing.
- [x] Failing browser tests:
  - "added strokes match a complete redraw" for pen, pencil, highlighter over ink and shapes, with
    pressure on and off, in both themes: 0 different pixels;
  - "a finished stroke is visible in every frame";
  - "a pinch does not redraw per step", counted in drawing calls, on a page and in an area;
  - "the page is sharp after a pinch", also when a pen interrupts it, and the pen draws within 1 px.
- [x] Use the painter in `InkSurface.vue`, erase at most once per frame, and scale during a pinch.
- [x] Measure NFR-2, NFR-3 and NFR-4 again. If a target is still missed, report it.

Run: the unit file, `npm run test:e2e -- tests/e2e/ink/rendering.spec.ts`, then the performance spec
alone.

### T15: Redrawing only the changed areas (FR-40, FR-39)

**Files:** `InkSurface.vue`, `basePainter.ts`, `changedAreas.ts`, `decodedStrokes.ts`, `geometry.ts`,
`surfaceCanvas.ts`; tests `basePainter.test.ts`, `decodedStrokes.test.ts`, `partial-redraw.spec.ts`,
`performance/ink-edits.spec.ts`.

- [x] Profile a complete redraw and compare alternatives before choosing one.
- [x] Unit and browser tests: the picture after each edit equals a complete redraw.
- [x] Redraw changed areas, move the selection as one picture, wait for a pause while zooming, and reuse
      decoded strokes after a change from another tab.
- [x] Measure the old and new production builds in turn, on 500, 1,000 and 2,000 strokes.

### T16: Space pans without scrolling (FR-41)

**Files:** `InkSurface.vue`, `tests/e2e/ink/space-pan.spec.ts`.

- [x] Tests that fail on the old build, then the fix.

### T17: Rename from a menu

**Files:** `LibraryTree.vue`, `tests/e2e/library/tree-rename.spec.ts`. Found during M6. It belongs to the
library, and is fixed here because Delete could act on the item instead of its name.

- [x] Tests that fail on the old build, then the fix.

### T18: Limits for edits and the remaining time of a move (NFR-14, NFR-15)

**Files:** `tests/e2e/performance/ink-edits.spec.ts`, `tests/e2e/ink/partial-redraw.spec.ts`. No change to the app.

- [x] Count what a move draws, and compare separate areas, one area per stroke, a copied picture and cheaper
      pieces of ink.
- [x] Enforce the limit for erasing. It fails on the old build. Measure Redo of a move too.
- [x] Test that ink stays in place while a zoom waits for its sharp drawing.
- [x] Three runs of each build in turn, started only when the computer was quiet.
- [x] Enforce the approved limit of 75 ms for moving about 50 strokes.
- [ ] Pass both limits in three isolated runs. Erasing passed all of them, moving one of three. Continued in T19.

### T19: Stored pictures for Undo and Redo (FR-42, NFR-15)

**Files:** `regionStore.ts`, `basePainter.ts`, `changedAreas.ts`, `decodedStrokes.ts`, `InkSurface.vue`; tests
`regionStore.test.ts`, `basePainter.test.ts`, `decodedStrokes.test.ts`, `moved-ink.spec.ts`,
`performance/ink-edits.spec.ts`.

- [x] Find out which part of the browser needs the time, and why it varies.
- [x] Compare stored paths, stored regions, tiles and mixed copying on the same page and moves.
- [x] Tests that fail without the pictures, then stored regions.
- [x] Store only what changes, so that long Undo sequences fit into the limit.
- [x] Approval of up to 8 MB (Q11). Make room before a region is created, so that the limit is never exceeded.
- [x] Remove the delayed exact drawing after a move, which was not approved. Test that moved ink is exact in the
      first frame, and that no stale picture appears.
- [x] Find the cause of single late Undo frames.
- [ ] Meet 75 ms for the exact end of a move. Canvas 2D does not reach it reliably.

### T20: WebGL prototype for finished ink (NFR-15, Q12)

Isolated. Not part of the app, and removed from the working copy.

- [x] Draw the same strokes with WebGL and measure time, look, memory and size.
- [x] Run the pixel and performance tests against a build with it.
- [x] Decision: build it into the app as an experiment, off by default. Continued in T21.

### T21: Experimental WebGL renderer (NFR-15, Q12)

**Files:** `strokeShape.ts`, `areaPainter.ts`, `inkRenderer.ts`, `webgl/webglPainter.ts`, `webgl/strokePieces.ts`,
`webgl/shaders.ts`, `renderer.ts`, `inkSvg.ts`, `basePainter.ts`, `InkSurface.vue`; tests `strokeShape.test.ts`,
`strokePieces.test.ts`, `inkRenderer.test.ts`, `basePainter.test.ts`, `webgl-renderer.spec.ts`, `webgl-browsers.spec.ts`,
`support/inkRenderer.ts`, `performance/ink.spec.ts`.

- [x] One place for the shape and look of strokes. Check that Canvas 2D and the SVG export do not change.
- [x] The renderer, its switch, lazy loading, fallback and release, with tests.
- [x] Ink in progress and dragged ink use the same renderer as finished ink.
- [x] Compare the look for each tool, theme, zoom and pixel ratio.
- [x] Lost and restored contexts, missing and slow WebGL, broken shaders. Chromium, Firefox and WebKit.
- [x] Three isolated performance runs of the app, and memory after edits, scrolling and document switching.
- [ ] Approval to use it by default (Q12).
- [ ] Other graphics cards and Safari on a real device.

### T22: Verification before WebGL can be the default (Q12)

**Files:** `InkSurface.vue`; tests `continuous.spec.ts`, `position.spec.ts`, `webgl-renderer.spec.ts`, `gestures.spec.ts`,
`interruptions.spec.ts`, `multi-tab.spec.ts`, `support/ink.ts`, `support/inkRenderer.ts`; `playwright.config.ts`.

- [x] Trace the slowest Undo, Redo and zoom. No cause is in the app. Why Windows stopped the page thread is not proven.
- [x] Compare the ink in every frame while writing, zooming, moving, undoing and redoing.
- [x] Lose the context with another document open, while hidden, and again and again.
- [x] Complete suites with both renderers. Find the cause of each failure, not only repeat it. One is not proven.
- [x] Fix strokes that were saved beside the pen right after a zoom. The fault was older and affected both renderers.
- [x] Chrome, Edge, Firefox, WebKit, and the same graphics card through OpenGL and Vulkan.
- [x] Start WebGL in a quiet moment, so that it no longer stops a page that opens.
- [x] Measure the real memory of WebGL, and keep side-by-side pictures and the errors of all failed runs.
- [ ] Approval of the look, from the side-by-side pictures.
- [ ] Safari, other graphics cards and a real pen. Needs devices and a person.

### Changes made during T2 to T9

- **Entry chunk.** The first version was 1.28 kB larger, over the limit. Helpers that only the surface
  uses moved out of `gestures.ts`, `geometry.ts` and `renderer.ts` into modules that load with it.
- **Undo after a restart.** With a handwritten note open at startup, the text editor could finish
  loading after the page view and take over Ctrl+Z. The older fault is fixed in `DocumentEditor.vue`,
  because "Undo works" is part of these tests.
- **Repeated work.** Sharing strokes alone left 15.1 MB after 50 rounds. Pages are read again on each
  tab change, so `InkHistory.share` was added.
- **Hidden areas.** Handwriting areas far outside the view kept the memory of one canvas. Fixed with T8b.
- **Tests.** `multi-tab.spec.ts` needs the development server for one test, which imports a source file.

### T9: Keys, wheel and toolbar (K11, K13)

**Files:** `InkSurface.vue`, `HandwritingToolbar.vue`, `WorkspaceShell.vue`; create
`src/lib/textTarget.ts`, `tests/e2e/ink/toolbar.spec.ts`.

**Produces:** `isTextTarget(target: EventTarget | null): boolean`, moved without changes.

- [x] Failing tests:
  - "keys in text fields and dialogs do not touch selected strokes": Backspace, Delete and Escape in
    the note title, the search dialog, a library rename and an open dialog without a text field;
  - "one Ctrl + wheel step zooms once": a page goes from 100% to 110%, and over an area only the area
    zoom changes;
  - "stylus-only is visible in the toolbar": a button named "Stylus only" with `aria-pressed`, at 320,
    768 and 1280 px, in each dock position and both themes, usable by keyboard;
  - "the toolbar does not move during an action".
- [x] Ignore selection keys in text fields, dialogs and surfaces that are not current.
- [x] Add the button to `HandwritingToolbar.vue` with the existing `ToolButton`. Compare light and dark
      screenshots by eye.

Run: `npm run test:e2e -- tests/e2e/ink/toolbar.spec.ts tests/e2e/notebooks/handwriting.spec.ts`.

### T10: Regression and performance

- [x] Turn on the NFR limits in the performance spec. Run old and new builds alternately, three times
      each, as in design §12.
- [x] If a target is missed, profile and report. The target stays until you decide.
- [x] Run, one after the other:
      `npm run test:e2e -- tests/e2e/ink/input-devices.spec.ts tests/e2e/ink/interruptions.spec.ts tests/e2e/ink/gestures.spec.ts tests/e2e/ink/position.spec.ts tests/e2e/ink/tools.spec.ts tests/e2e/ink/toolbar.spec.ts`,
      then
      `npm run test:e2e -- tests/e2e/notebooks/handwriting.spec.ts tests/e2e/notebooks/notebooks.spec.ts tests/e2e/workspace/multi-tab.spec.ts tests/e2e/workspace/responsive.spec.ts`.
- [x] `npm run check` and `npm run build`. Compare the entry chunk size.

### T11: Hardware verification

Needed: a production build, a clean browser profile, and a camera for pen and hand videos. Only
devices you can use. Nothing has to be bought.

- [ ] Record exact models, drivers and versions in the matrix (design §9).
- [ ] Mouse (R1), before G6. Mouse input automated through Windows is recorded in
      `docs/verification.md`, but does not count here.
- [ ] The connected tablet (R7), if you can use its pen. The laptop screen (R8), if it is a touchscreen.
- [ ] R3, R4 and R5 when devices are available. Otherwise they stay Pending.
- [ ] Keep videos outside the repository. Record file names and small cropped screenshots only, with no
      personal content.
- [ ] On the first real pen, look at the pencil in M4 and bring K14 back for a decision.

### T12: Device defects

For each failure:

1. Reproduce it 5 times. Record device, browser, steps and rate.
2. Compare with another program on the same device, to see if the app, browser or driver causes it.
3. Rate it with spec §8 (blocking or not). A missing optional capability is not a defect.
4. Write a failing automated test. If simulation cannot show it, say so and use the manual scenario.
5. Make the smallest fix, run the affected specs, and repeat the failed scenario and M1 on that device.
6. If the browser or driver is the cause, document the limit and any setting that helps.

Stop and ask if a fix needs a new dependency, a format change or a larger redesign. After any fix,
repeat the first group of specs in T10.

### T13: Documentation and diagrams

- [x] `docs/verification.md`: automated results, measurements, hardware results and what is pending.
- [x] `docs/architecture.md`, `docs/requirements.md` and `docs/codebase-guide.md`: the new module and
      tested capabilities.
- [x] `docs/tasks.md`:
  - F003: software results, links and the list of pending hardware tests. Correct the directory name
    for this specification. Do not check the box before G6;
  - F006: replace "real-device checks from F003" with "the software part of F003. Its claims are limited
    to devices tested in F003".
- [x] README and `HandwritingSection.vue`: claim only tested devices.
- [x] Update `handwriting-flow` and `performance-memory-architecture` with Archify, as in
      `docs/diagrams/README.md`. Check the other two named in design §14.

### T14: Review, CI and merge

- [ ] Check every row of §4 against its evidence.
- [x] Remove test output and the baseline build. Stop servers and browsers started for testing.
- [x] After G3, commit per task and push.
- [ ] Check CI for the pushed commit: `gh run list --commit <sha>` and `gh run view <id>`. Record the
      commit and result.
- [ ] Open a pull request that says Path A or Path B and lists pending tests. Never merge before G5.
- [ ] After the merge, check CI for the merge commit on `main` in the same way. If it fails, fix that
      before any other work.

## 4. Traceability

| Requirement         | Acceptance          | Decisions     | Defects | Edge cases          | Tasks       | Automated tests                                                           | Manual          |
| ------------------- | ------------------- | ------------- | ------- | ------------------- | ----------- | ------------------------------------------------------------------------- | --------------- |
| FR-1, FR-2          | AC-1, AC-8          | D1            | —       | E5                  | T1, T3, T5  | input-devices, gestures                                                   | M1, M4, M8      |
| FR-3                | AC-2                | D1, D2        | K2, K3  | E3                  | T2, T3      | gestures (unit), input-devices                                            | M8, M9, M10     |
| FR-4                | AC-3                | D15           | S4      | E12                 | T7          | pressure, renderer (unit)                                                 | M2              |
| FR-5                | AC-3, AC-25         | D2            | —       | —                   | T2, T3      | gestures (unit), input-devices                                            | M5, M18         |
| FR-6                | AC-4, AC-21         | D1, D2        | K1–K4   | E2, E3, E5, E15     | T2, T3      | gestures (unit), input-devices                                            | M8              |
| FR-7                | AC-1, AC-26         | —             | S5      | E21                 | T3, T7      | interruptions, tools                                                      | M1              |
| FR-8                | AC-5                | D7            | K9      | E12                 | T7          | renderer (unit), tools                                                    | M3, M18         |
| FR-9                | AC-6                | D4            | K10     | —                   | T3          | interruptions                                                             | M4              |
| FR-10, FR-28        | AC-7                | D3, D14       | K5, K12 | E6, E11, E20        | T2, T3, T4  | gestures (unit), interruptions, multi-tab                                 | M7, M8, M13     |
| FR-11, FR-12        | AC-7                | D3            | K12     | E7, E13             | T2, T3, T4  | gestures (unit), interruptions                                            | M7              |
| FR-13, FR-14        | AC-4, AC-21         | D1, D2        | K1–K4   | E1, E4, E15         | T2, T3      | gestures (unit), input-devices                                            | M8, M9          |
| FR-15, FR-16, FR-17 | AC-2, AC-8          | D5            | K6, K7  | E14                 | T2, T5      | gestures (unit and browser)                                               | M10             |
| FR-18, FR-32        | AC-19               | —             | —       | E4                  | T13         | Document review                                                           | M9              |
| FR-19               | AC-9                | D6            | K8, S2  | E11                 | T6          | coordinates (unit), position                                              | M11, M12, M14   |
| FR-20, FR-21        | AC-10               | D6            | —       | —                   | T6, T8      | position, strokePersistence                                               | M12, M13        |
| FR-22, FR-23        | AC-11               | D12           | S3, K14 | —                   | T7, T10     | tools, handwriting, notebooks                                             | M4, M5, M6, M17 |
| FR-38               | AC-27               | D18           | K16     | —                   | T8b         | basePainter (unit), rendering, performance/ink                            | M1, M4          |
| FR-39               | AC-28               | D19           | K17     | E14, E15            | T8b         | rendering, performance/ink                                                | M10             |
| FR-40               | AC-29               | D20, D21      | —       | —                   | T15         | basePainter, decodedStrokes (unit), partial-redraw, performance/ink-edits | M5, M6          |
| FR-41               | AC-30               | D23           | S1      | E7                  | T16         | space-pan                                                                 | M14             |
| NFR-14              | AC-31               | D20           | —       | —                   | T18         | performance/ink-edits                                                     | —               |
| NFR-15              | AC-31               | D20, D21, D24 | —       | —                   | T18, T19    | performance/ink-edits                                                     | —               |
| FR-42               | AC-29, AC-32        | D24           | —       | —                   | T19         | regionStore, basePainter (unit), moved-ink                                | —               |
| FR-24               | AC-12               | D9            | K11     | —                   | T9          | toolbar                                                                   | M6              |
| FR-25               | AC-13               | D11           | —       | —                   | T9          | toolbar, responsive                                                       | M17             |
| FR-26               | AC-14               | D10           | K13     | —                   | T9          | toolbar                                                                   | M11             |
| FR-27               | AC-15               | D8            | —       | E10                 | T8          | strokePersistence, notebooks                                              | M15             |
| FR-29               | AC-11, AC-24, AC-26 | D8            | K15     | E22                 | T3, T8      | pageHistory, interruptions                                                | M5              |
| FR-30               | AC-16, AC-23        | D3, D13, D16  | —       | E9, E20, E23        | T4, T8      | multi-tab, documentStoreConflict, strokePersistence                       | M16             |
| FR-31               | AC-18               | —             | —       | —                   | T11, T12    | None. Automated tests do not count                                        | All             |
| FR-33               | AC-25               | D2            | —       | —                   | T2, T3      | gestures (unit), input-devices                                            | M18             |
| FR-34               | AC-23               | D13           | K12, S1 | E6, E7, E8, E9, E19 | T4          | interruptions, multi-tab                                                  | M7, M13, M16    |
| FR-35               | AC-21, AC-22        | D3            | K12     | E16, E17, E18       | T2, T3      | gestures (unit)                                                           | M7              |
| FR-36               | AC-22               | D2            | S6      | E1, E2, E16, E18    | T2, T5      | gestures (unit and browser)                                               | M8, M9          |
| FR-37               | AC-24               | D8, D17       | K15     | E22                 | T8          | sharing (unit), pageHistory, strokePersistence                            | M5              |
| NFR-1 to NFR-7      | AC-17               | D8            | K15     | —                   | T1, T8, T10 | performance/ink                                                           | M1 (judgement)  |
| NFR-8 to NFR-10     | AC-13               | D11           | —       | —                   | T9, T10     | toolbar, responsive                                                       | M4, M17         |
| NFR-11              | AC-18               | —             | —       | —                   | T11         | Review of evidence                                                        | All             |
| NFR-12              | AC-17, AC-20        | —             | —       | —                   | T10         | Build output                                                              | —               |
| NFR-13              | AC-17               | —             | —       | —                   | T1, T10     | performance/ink                                                           | —               |
| HW-1                | AC-18               | —             | —       | —                   | T11, T12    | —                                                                         | R1, R2          |
| HW-2, HW-3, HW-4    | AC-18               | —             | —       | —                   | T11, T12    | —                                                                         | R3, R4, R5      |
| HW-5 to HW-9        | —                   | —             | —       | —                   | T11, T12    | —                                                                         | R6 to R10       |
| All                 | AC-20               | —             | —       | —                   | T10, T14    | check, build, CI on the branch and `main`                                 | —               |

K14 has no task until it is judged on physical hardware.

### Regression scenarios

| Scenario                                        | Where                                   |
| ----------------------------------------------- | --------------------------------------- |
| Pen interrupts touch on another page            | T2 unit, T3 `input-devices`, M8         |
| Cancelling eraser and lasso actions             | T2 unit, T3 `interruptions`             |
| Stale pointer events after a new gesture begins | T2 unit                                 |
| Component unmounting during an active stroke    | T4 `interruptions`                      |
| Undo snapshot immutability                      | T8 `sharing`, `pageHistory`             |
| Rapid consecutive strokes                       | T3 `interruptions`, M1                  |
| Combined zoom levels                            | T6 `coordinates`, `position`, M14       |
| Keyboard input inside text fields and dialogs   | T9 `toolbar`, M6                        |
| Remote changes during interrupted handwriting   | T4 `multi-tab`, T8 `strokePersistence`  |
| Stroke and text composition at the same time    | T4 `documentStoreConflict`, `multi-tab` |
| Reused strokes stored as plain data             | T8 `strokePersistence`                  |

## 5. Readiness

| Part                                  | Ready                                                                                                                                                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Baseline (T1)                         | Done                                                                                                                                                                                                          |
| Software (T2 to T10, T8b)             | Done, committed and pushed                                                                                                                                                                                    |
| Space and Rename (T16, T17)           | Done and approved. Committed, not pushed                                                                                                                                                                      |
| Faster edits (T15, T18 to T21)        | On a quiet computer all limits are met with the experimental WebGL renderer, which is off by default. With Canvas 2D the end of a move misses 75 ms. Committed, not pushed. F020 is open until Q12 is decided |
| Mouse verification                    | Pending. Needs a person. Not for G5                                                                                                                                                                           |
| Connected tablet and laptop screen    | Depends on Q2. Optional                                                                                                                                                                                       |
| Phone or tablet, active stylus, Wacom | Pending. No device available                                                                                                                                                                                  |
| Merging as Path B                     | Possible after G5                                                                                                                                                                                             |
| Completing F003 (Path A)              | Not possible until R1, R3 to R5 pass                                                                                                                                                                          |

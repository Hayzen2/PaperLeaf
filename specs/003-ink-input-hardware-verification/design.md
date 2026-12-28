# F003: Ink Input and Hardware Verification — Design

Status: **Revision 5. Approved for the software tasks.** Requirements:
[spec.md](spec.md). Tasks: [implementation-plan.md](implementation-plan.md).
The changes in each revision are listed at the start of the specification.

## 1. Current architecture

| File (under `src/features`)                | Responsibility                                                     |
| ------------------------------------------ | ------------------------------------------------------------------ |
| `ink/components/InkSurface.vue`            | Pointer events, gestures, both canvases, lasso, eraser             |
| `ink/drawing/geometry.ts`                  | Stroke encoding, bounds, hit tests, simplification, pressure width |
| `ink/drawing/renderer.ts`                  | Drawing one stroke, canvas pixel limits                            |
| `ink/drawing/inkSvg.ts`                    | Strokes as SVG for export                                          |
| `ink/inkStore.ts`                          | Tool, colour, widths, active surface, "is drawing" flag            |
| `ink/components/InkBlockView.vue`          | A handwriting area in a typed note. Undo comes from the editor     |
| `ink/components/InkPaperLayer.vue`         | Guidelines as SVG under the ink                                    |
| `notebooks/components/InkPageStack.vue`    | The scrolling page stack, zoom and which pages have canvases       |
| `notebooks/pageStack/useInkPageRecords.ts` | Loading, saving and releasing page strokes                         |
| `notebooks/pageStack/useInkPageHistory.ts` | Undo and Redo for pages                                            |
| `editor/components/DocumentEditor.vue`     | The typed note editor. Pushes its content to the document store    |
| `documents/documentStore.ts`               | Autosave, revision checks, and `interact()`, which delays updates  |

How it works today:

- **Two canvases.** The base canvas holds finished strokes. The live canvas holds
  the stroke in progress and is redrawn once per frame.
- **Coordinates.** `toBlock` turns a pointer position into page units using the
  canvas position, the pan offset and the zoom.
- **Storage.** A finished stroke is simplified, rounded and packed as
  `[x, y, pressure × 100, time]`. The whole stroke list is sent to the parent,
  which adds an Undo step and calls autosave.
- **Zoom limits.** Documents and pages 50% to 200%, handwriting areas 50% to 300%.
  Pages are also scaled down to fit narrow windows.

### Why most defects happen

`InkSurface` never records which pointer started an action. Any pointer that
moves, lifts or touches changes the same shared state. K1 to K6 and most of K12
come from this one gap.

There is a second gap at closing time. Records and editors are released **before**
the surface inside them can finish: `InkPageStack` closes its records first,
`DocumentEditor` pushes its content and destroys the editor first, and `closeTab`
closes the document before the view changes. Saving from the surface's own cleanup
alone would be too late.

## 2. Decisions

The drawing engine, stroke format and component structure stay. One small module is
added.

| ID  | Decision                                                                                                                                           | Fixes          | Alternatives considered                                                                                                                                                                                                                                                                                                                                       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | One active gesture per window, for every kind of action, kept in one object                                                                        | K1–K4          | One per surface: cannot stop a palm or pen on the next page                                                                                                                                                                                                                                                                                                   |
| D2  | Its rules are plain functions in `ink/gestures.ts`, together with that object                                                                      | K1–K6, S6      | More conditions in `InkSurface.vue`: hard to test, and this is how the gap appeared. A gesture library: not needed                                                                                                                                                                                                                                            |
| D3  | Each gesture gets a number that is never reused. One ending function takes that gesture out first, so a second or late ending finds nothing to end | K5, K12, FR-35 | Pointer number as identity: a mouse always has the same number, and pens and touches can reuse theirs                                                                                                                                                                                                                                                         |
| D4  | Copy tool, colour, width and pressure setting at pointer down                                                                                      | K10            | Block tool keys during an action: hides the user's key press                                                                                                                                                                                                                                                                                                  |
| D5  | Two fingers pan and zoom around the midpoint                                                                                                       | K7             | Browser scrolling with `touch-action: pan-y`: cannot depend on pen or finger, and could cancel strokes                                                                                                                                                                                                                                                        |
| D6  | Work out screen scale from the canvas's real size                                                                                                  | K8             | Pass document zoom as a property: browsers differ in how they report CSS zoom                                                                                                                                                                                                                                                                                 |
| D7  | Draw a stroke whose points are all in one place as a dot                                                                                           | K9             | Remove repeated points when saving: old dots would stay invisible                                                                                                                                                                                                                                                                                             |
| D8  | Reuse the encoded data of unchanged strokes. Cache decoded strokes only for the strokes a surface shows now                                        | K15            | Fewer Undo steps: takes away a feature. Undo as differences: larger change. `WeakMap` cache: keeps decoded copies alive as long as Undo holds the stroke                                                                                                                                                                                                      |
| D9  | Ignore selection keys in text fields and dialogs, and in surfaces that are not current                                                             | K11            | Clear the selection when focus changes: surprising when using the toolbar                                                                                                                                                                                                                                                                                     |
| D10 | A handled Ctrl + wheel stops at the surface                                                                                                        | K13            | —                                                                                                                                                                                                                                                                                                                                                             |
| D11 | A stylus-only button in the toolbar, with pressed state and label. The popover switch stays                                                        | FR-25          | A small mark on the colour button: easy to miss                                                                                                                                                                                                                                                                                                               |
| D12 | Suspected defects (S1 to S6) get a failing test or a device result before a fix                                                                    | S1–S6          | Fix all in advance: could change behaviour for no reason                                                                                                                                                                                                                                                                                                      |
| D13 | Whoever is about to release something ends the gesture first (§8.1)                                                                                | K12, FR-34     | Save only in the surface's cleanup: too late, see §1                                                                                                                                                                                                                                                                                                          |
| D14 | Interrupted freehand writing is saved. Interrupted erase, shape and move are discarded                                                             | FR-10          | Save everything: applies changes the user did not finish. Discard everything: loses writing                                                                                                                                                                                                                                                                   |
| D15 | Pressure rules in one function (§5.2)                                                                                                              | S4             | Change `widthAt`: would change how stored strokes look                                                                                                                                                                                                                                                                                                        |
| D16 | Document protection records who holds it: the pointer or text composition                                                                          | FR-30          | One flag, as today: the first to end releases both. A plain counter: a repeated start or end would leave it wrong                                                                                                                                                                                                                                             |
| D17 | Unwrap the list and every reused stroke before storing, in one place                                                                               | FR-37          | Unwrap the list only: strokes inside can still be proxies. Copy with JSON: loses sharing and costs time                                                                                                                                                                                                                                                       |
| D18 | Add a finished stroke to the base canvas when everything already painted there is unchanged. Otherwise redraw all                                  | K16            | One more canvas per page as a cache: doubles the canvas memory. Fewer drawing calls per stroke: changes how pressure strokes look                                                                                                                                                                                                                             |
| D19 | During a pinch, let CSS scale the base canvas, and redraw once at the end                                                                          | K17            | Redraw at most every few frames: each redraw still freezes the screen                                                                                                                                                                                                                                                                                         |
| D20 | After an edit, redraw only the changed areas, at most two, and every stroke that touches them (§6.3)                                               | FR-40          | A software canvas: 54 ms of blocked page per redraw and twice the canvas memory. One path per stroke or filled outlines: change how strokes look. A stored picture of the page: one more canvas per page                                                                                                                                                      |
| D21 | Move the lasso selection as one picture with CSS, and draw it into the page at the end                                                             | FR-40          | Draw the selection for every frame: slow when much is selected                                                                                                                                                                                                                                                                                                |
| D24 | Copy stored regions for Undo and Redo, and draw everything else exactly at once (§6.4)                                                             | FR-42, NFR-15  | Moved ink shown as it was carried and drawn exactly after 0.4 s: fast, but not approved. Tiles for the page: slower, because tiles repeat strokes that cross them. Stored paths: not faster. Copying free parts and painting crossings: slower over dense ink. Drawing in main memory: blocks the page and looks different. WebGL: §6.5, waits for a decision |
| D22 | Stretch the picture while zooming with keys or the wheel, and draw it 120 ms after the last step                                                   | FR-39          | Draw at every step, as before: one pause per step                                                                                                                                                                                                                                                                                                             |
| D23 | Cancel the browser's scrolling only while Space can pan the area under the pointer                                                                 | FR-41          | Cancel it always: Space would stop scrolling where nothing can be panned                                                                                                                                                                                                                                                                                      |

### 2.1 The gesture module

It is one file with no Vue or browser dependency, so its rules can be unit tested.
`inkStore` creates one instance and derives `drawing` from it.

```ts
// src/features/ink/gestures.ts
export type Device = 'mouse' | 'pen' | 'touch'
export type ActionKind = 'draw' | 'erase' | 'shape' | 'select' | 'move' | 'pan' | 'pinch'
export type EndReason = 'lifted' | 'cancelled' | 'replaced' | 'interrupted'

export interface ActiveGesture {
  /** Never reused, unlike pointer numbers. */
  readonly id: number
  surfaceId: string
  kind: ActionKind
  device: Device
  /** One pointer, or two while pinching. */
  pointers: readonly number[]
  /** Last known position of each pointer in the window. */
  positions: ReadonlyMap<number, { x: number; y: number }>
  /** Set for actions that can change a document. */
  documentId: string | null
}

export interface GestureHandlers {
  move(event: PointerEvent): void
  /** Applies or restores everything before it returns. */
  end(result: 'save' | 'discard'): void
}

/** The FR-10 table. */
export function resultOf(kind: ActionKind, device: Device, reason: EndReason): 'save' | 'discard'

/** In `pointerInput.ts`. Whether a pointer down can start an action, and with what. */
export function contactOf(event: {
  pointerType: string
  button: number
  buttons: number
}): { device: Device; eraser: boolean } | null

export interface Contact {
  pointerId: number
  x: number
  y: number
  /** True for the first touch when no other touch is active. */
  isPrimary: boolean
  surfaceId: string
  device: Device
  documentId: string | null
  /** Pinching is decided here, so a contact never asks for it. */
  kind: Exclude<ActionKind, 'pinch'>
}

export interface GestureOwner {
  readonly active: ActiveGesture | null
  /** Returns the id of the new gesture, or null if the contact is ignored. */
  down(contact: Contact, begin: (gesture: ActiveGesture) => GestureHandlers): number | null
  move(event: PointerEvent): void
  up(pointerId: number): void
  cancel(pointerId: number): void
  /** Does nothing unless `gestureId` is still the active gesture. */
  captureLost(gestureId: number, pointerId: number): void
  isActive(gestureId: number): boolean
  /** Ends the active gesture, or only the given one if it is still active. */
  interrupt(gestureId?: number): void
  /** Also forgets every ignored touch. */
  reset(): void
}

export function createGestureOwner(
  protect: (documentId: string, active: boolean) => void,
  /** Called when `active` changes, so that the store can follow it. */
  changed?: (active: ActiveGesture | null) => void,
): GestureOwner
```

Unknown pointer types count as a mouse, so an unusual device can still draw.

**Ending a gesture** always runs these steps in one go:

1. Take the active gesture and set it to `null`. If there was none, stop.
2. Mark its remaining fingers as ignored, unless they were lifted.
3. Call `end` with the result from the table. Saving reaches the document store here.
4. Release document protection, also if step 3 throws. This happens exactly once.

**Identity.** Pointer numbers only connect a browser event to the active gesture. Everything that
runs later keeps the gesture's own `id`:

- A surface remembers the id that `down` returned. Its cleanup calls `interrupt(id)`, which does
  nothing if another gesture has started since.
- Frame callbacks, timers and capture events check their id before they do anything.
- Changing from pan to pinch, or from touch to pen, ends one gesture and starts another with a new
  id.
- Callers that release a whole view call `interrupt()` without an id, because any gesture must end
  then.

A new gesture starts only after all four steps, so the old one can never release its protection.

## 3. Pointer event lifecycle

```mermaid
flowchart TD
    A["Pointer event on any surface"] --> B{"Event"}
    B -->|"down"| C{"Can it start an action? (FR-33)"}
    C -->|"no"| H["No effect"]
    C -->|"yes"| D["Forget old data for this pointer number"]
    D --> E{"Overlap rules"}
    E -->|"ignore"| I["Remember as ignored until lifted"]
    E -->|"replace or pinch"| F["End the active gesture"]
    F --> G
    E -->|"start"| G["Become the active gesture, capture pointer, protect document"]
    B -->|"move"| J{"Pointer of the active gesture?"}
    J -->|"no"| H
    J -->|"yes, pressed"| K["Its surface handles the movement"]
    J -->|"yes, nothing pressed"| L["End: lifted"]
    B -->|"up"| M{"Pointer of the active gesture?"}
    M -->|"yes"| L
    M -->|"no"| N["No longer ignored"]
    B -->|"cancel or capture lost"| O{"Pointer of the active gesture?"}
    O -->|"yes"| P["End: cancelled"]
    O -->|"no"| N
```

- **Events reach the right place.** Every surface forwards its events to the one
  gesture object. A finger on page 2 can therefore take part in a pinch that began on
  page 1.
- **Capture lost.** Browsers also send this after a normal lift. It counts only if it
  comes with the id of the active gesture and that canvas no longer has the
  capture (`hasPointerCapture`). A late event from an older gesture fails this check,
  even when a mouse or pen reuses the same number.
- **Capture fails.** If the pointer is already gone, the gesture ends as cancelled.
- **Ignored touches.** Each surface also listens on the window for `pointerup` and
  `pointercancel`, so an ignored touch is forgotten wherever it ends. Forgetting twice is
  harmless.
- **Ends that never arrive.** A touch with `isPrimary` set means that no other touch is
  active, so older touches are forgotten. Hiding the browser tab calls `reset()`. After
  that, a finger that is still down sends only movements, which cannot start anything.
- **Window focus lost.** Space counts as released and a pan with Space ends. Any other gesture
  continues, because the capture still delivers its end.

## 4. Gesture states

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Acting: mouse, pen, or finger with stylus-only off
    Idle --> Panning: finger with stylus-only on
    Acting --> Idle: ended, no fingers left
    Acting --> Waiting: ended, fingers still down
    Acting --> Pinching: second finger during a touch action
    Acting --> Acting: pen or mouse replaces a touch action
    Panning --> Pinching: second finger
    Panning --> Idle: finger lifted
    Panning --> Acting: pen or mouse
    Pinching --> Waiting: one finger lifted
    Pinching --> Acting: pen or mouse
    Waiting --> Acting: pen or mouse
    Waiting --> Idle: last finger lifted or forgotten
```

"Acting" is drawing, erasing, a shape, selecting or moving. "Waiting" is not a stored
state: it means that no gesture is active and some touches are still ignored.

### Overlapping input

The surface of the new contact does not matter. The same order of events always gives
the same result.

| Active gesture         | New contact   | Result                                                            |
| ---------------------- | ------------- | ----------------------------------------------------------------- |
| Pen or mouse, any kind | Touch         | Ignored until lifted                                              |
| Pen or mouse, any kind | Pen or mouse  | Ignored                                                           |
| Touch action           | Pen or mouse  | Touch action discarded, its finger ignored, the new action starts |
| Touch action           | Second finger | Touch action discarded, pinch starts with both fingers            |
| Touch pan              | Second finger | Pinch starts with both fingers                                    |
| Pan or pinch           | Pen or mouse  | Stops where it is, its fingers ignored, the new action starts     |
| Pinch                  | Third finger  | Ignored                                                           |
| None, touches ignored  | Touch         | Ignored                                                           |
| None, touches ignored  | Pen or mouse  | Starts                                                            |

**A pen on another page.** Example: a finger erases on page 1 and the pen lands on
page 2. Within the pen's pointer-down event, page 1 puts its strokes back, its document
protection is released, the finger becomes ignored, and then page 2 starts the stroke.
Page 1 needs no message, because its own `end` handler does the work.

These rules filter input **inside the app**. Palm rejection by the device, driver or
operating system happens earlier: the browser then sends no touch or cancels it. The app
cannot tell a palm from a finger, and it never removes a finished touch stroke.

## 5. Coordinates and pressure

### 5.1 Position

There are three separate scales. Each is used in one place only.

| Scale                                  | Range            | Used for                                                        |
| -------------------------------------- | ---------------- | --------------------------------------------------------------- |
| Screen scale (zoom of parent elements) | 0.5 to 2         | Measured: canvas size on screen ÷ its size in layout pixels     |
| Surface zoom                           | 0.5 to 3         | Known: the `zoom` property. For pages it includes document zoom |
| Pixel ratio                            | Any, capped at 2 | Number of canvas pixels only. Never used for positions          |

```text
layout position = (pointer position - canvas position) ÷ screen scale
stored position = (layout position - pan offset) ÷ surface zoom
```

- Pages have no zoomed parent, so their screen scale is 1 and their zoom is not applied
  twice. Handwriting areas have both scales, up to 6 times together.
- Pan offsets are in layout pixels. Finger and mouse movement is divided by the screen
  scale too. Today it is not, so panning is too fast in a zoomed document.
- Horizontal and vertical scale are measured separately. The same width that the canvas
  drawing uses is used here, so rounding cancels out.
- The canvas position is read once per event, not once per combined position.

**Precision.** Positions are stored in steps of 0.1, so an error of up to 0.05 per
direction is normal. At 6 times zoom that is at most 0.3 CSS px per direction, inside the
1 px limit of AC-9. The first and last points are always kept. Points between them may move
by up to 0.25 (pressure) or 0.4 (even width) units when a stroke is simplified, as today.
That can reach about 2.4 CSS px at 6 times zoom. Tests check both limits separately.

**Strokes already stored are not changed.** Ink written while a typed note was zoomed
stays where it was displayed. It cannot be corrected, because its zoom was not stored.

**Pinch anchor.** The `zoom` event gets an optional second value with the midpoint. The
page stack uses it to adjust scrolling after the zoom. Other zoom controls keep the
current top position, as today. A two-finger drag scrolls the page or document. In a zoomed
handwriting area it moves the area's content.

**Pixel ratio changes (S2).** If a test shows lasting blur, a media query listener redraws
the canvases.

### 5.2 Pressure

`normalizePressure` implements the FR-4 table. Two details need care:

- **Very light pressure.** Pressure is stored in steps of 0.01, and a stored 0 is drawn
  with medium width. A pressure of 0.004 would therefore turn into a blob after saving.
  Values are raised to at least 0.01. This does not change the drawn width, because the
  thinnest line already starts at 0.05.
- **Zero.** While the pen is down, 0 is drawn as the lightest value. When the stroke ends
  and every value was 0, the pen has no pressure, so all points get 0.5. Such a pen is
  unusual: browsers should report 0.5 for a pen without pressure.

`widthAt` and the drawing of stored strokes do not change. No position is added for the
lift event, as today, so its pressure of 0 is never used.

## 6. Rendering and saving

```mermaid
flowchart LR
    A["Positions and pressure"] --> B["Action in progress"]
    B --> C["Live canvas, once per frame"]
    B -->|"save"| D["Encode only new or moved strokes"]
    D --> E["New list with the same objects for all other strokes"]
    E --> F{"Where?"}
    F -->|"page"| G["Page history, 200 steps"]
    F -->|"typed note"| H["Editor history, 300 steps"]
    G --> I["Document store: autosave"]
    H --> I
    I --> J["Checked write in IndexedDB"]
    I -.->|"changed in another tab"| K["Conflict notice"]
    E --> L["Base canvas redrawn"]
    B -->|"discard"| M["Restore the view. Nothing written, no Undo step"]
```

### 6.1 Sharing stroke data safely

Today each save encodes every stroke again, so each Undo step keeps its own copy of the
page. With D8 a step keeps a list plus the strokes that changed.

- **Never changed in place.** `EncodedStroke` gets `readonly` fields and a
  `readonly number[]` for its points. This is a type change only. Tests freeze the data, so
  a change in place fails. Frozen data cannot show proxy problems, because Vue does not wrap
  frozen objects, so storage tests use data that is not frozen.
- **Moving** creates a new `EncodedStroke` for each moved stroke, with the same id. All
  other strokes keep their objects.
- **Undo and Redo** put an earlier list back. They never edit it.
- **Vue proxies (D17).** In typed notes, Tiptap passes node data through a deep Vue proxy. Until
  now this did no harm, because every stroke was encoded again. A reused proxy cannot be
  stored: checks on 2026-12-22 gave `DataCloneError`. They also showed that `toRaw` on a list
  does not unwrap strokes that are already proxies inside it. The surface therefore applies
  `toRaw` to the list **and** to each stroke, once, before anything is reused.
- **One way out.** All new lists come from `replaceStrokes`. It receives plain strokes and returns
  plain strokes, for pages and typed notes. New and moved strokes come from `encodeStroke`, so
  the rounding, field names and left-out default fields stay exactly as they are today.
- **IndexedDB, versions and backups** copy the data when they write it, so sharing exists
  only in memory. The written data is identical.
- **Pages that are loaded again.** A page far from the view, or in a hidden tab, is released and read
  from IndexedDB again later. Its strokes are then new objects. `InkHistory.share` gives it back the
  objects of its last step where the content is equal, so Undo never holds a copy per load.
- **Decoded strokes.** Each mounted surface keeps a map from encoded to decoded strokes
  for its current list only, and drops it on unmount. Undo steps hold no decoded data.

### 6.2 Dots and pencil

- **Dots (D7).** Browsers do not paint a line of zero length. The renderer paints a
  circle when all points are in one place. SVG export gets the same rule if its test shows
  the gap.
- **Pencil (K14).** Overlapping pieces look darker. Deferred until judged on physical
  hardware.

### 6.3 Drawing only what changed

The surface remembers what its base canvas shows: size, zoom, pan offset, theme and the list of
decoded strokes. Unchanged strokes keep their objects (§6.1), so comparing references is enough.

| Situation                                                                  | Base canvas                                                         |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Same view, and the new list is the painted list plus strokes at the end    | Draws only the added strokes, in order                              |
| Same view and the same list                                                | Nothing                                                             |
| Same view, strokes removed, moved, replaced or put back                    | Clears and draws only the changed areas, or copies a picture (§6.4) |
| New size, zoom, theme, pan or canvas, or existing strokes in another order | Complete redraw                                                     |
| A pinch, or steps of key or wheel zoom                                     | Scaled with CSS, no drawing                                         |

- **Same pixels.** A complete redraw paints the strokes one after another on the same canvas. Adding
  the last one later is the same operation, also for the highlighter, which blends with the ink below.
- **Changed areas.** One area surrounds the ink that disappeared and one the ink that appeared. If they
  overlap they become one. The areas use whole pixels and include the full width of the ink. Inside,
  the canvas is clipped and cleared, and every stroke that touches the area is drawn in page order. This
  keeps highlighter and pencil transparency right. An area can be as large as the page, and is then never
  slower than a complete redraw.
- **Why it helps.** The app's own part of a complete redraw is about 13 ms. The rest of about 270 ms is
  the browser painting some 20,000 short curves. One processor thread of its graphics process cuts each
  of them into triangles, which is why the speed depends on the processor. Fewer curves save the time.
- **Reuse.** A change from another tab arrives as new copies. Copies that equal the strokes already shown
  keep the decoded objects, so only the real difference is drawn. The bounds of finished strokes are
  remembered while the strokes exist and are released with them.
- **Moving a selection.** It is drawn once on the live canvas, which then moves in whole pixels. If the
  selection reaches outside the view, it is drawn in every frame, so that no part is missing.
- **One box is enough.** Separate boxes for the old and the new place, or one per stroke, were measured and
  are not faster. Nearly all the ink in the box must be drawn anyway, and a clip made of several boxes costs
  more than it saves.
- **Handover.** The base canvas receives the stroke and the live canvas is cleared before the browser
  produces the next frame. A stroke is therefore never missing or shown twice.
- **Pinch.** On pages the canvas already stretches with its page. In a handwriting area a CSS transform
  moves and scales it. Only the base canvas is transformed, because positions are measured on the live
  canvas. When the gesture ends, each surface whose view changed redraws once. If a pen replaces
  the pinch, the redraw waits for the end of that action, because it could freeze the first strokes.
- **Erasing** redraws at most once per frame.
- Areas more than 600 px outside the view release the pixels of both canvases, as was intended. Before,
  the canvas of finished strokes kept them.
- If the browser reports that it restored a lost canvas, everything is drawn again.

### 6.4 Stored pictures for Undo and Redo

Copying pixels takes a few milliseconds, whatever is on them.

```mermaid
flowchart TD
    A[Part of the page changed] --> F{Few points there?}
    F -- yes --> P
    F -- no --> B{Stored picture with the same strokes?}
    B -- yes --> C[Copy it: Undo, Redo]
    B -- no --> P{Do the new strokes simply go on top?}
    P -- yes --> D[Draw only these strokes]
    P -- no --> E[Draw the area exactly]
```

- **Stored regions** (`regionStore.ts`). Before an area with much ink changes, the parts that will look different
  are copied to an `OffscreenCanvas`. The region keeps the list of strokes that touch it. It is used for a tile of
  32 pixels only if exactly these stroke objects, in this order, must show there. A stale picture therefore cannot
  appear, and nothing has to be invalidated when other ink changes.
- **Memory.** All regions of a window share 2 million pixels, about 8 MB. The oldest go first, and room is made
  before a new region is created, so the limit holds at every moment. Empty tiles, unchanged tiles and tiles that
  another region holds are not stored. A region is released when the canvas shows the same.
- **Release.** A new size, zoom, pan, theme or pixel ratio, a lost canvas, leaving the view and closing the document
  clear the regions of the surface.
- **Going on top.** If nothing disappears and no later stroke comes within a pixel, drawing only the added strokes
  gives the same pixels as drawing the area.
- **The end of a move** draws the changed area exactly in the first frame. The ink must show between the strokes it
  belongs between, and no stored picture has this combination yet. This is the slowest edit (§6.5).
- **Without these pictures**, for example without `OffscreenCanvas` or beyond the limit, §6.3 applies.
- Undo and Redo get back the same decoded objects through weak references, which keep nothing alive.

### 6.5 Experimental WebGL renderer (Q12, off by default)

**Problem.** The exact end of a move needs new curves between existing ones. Canvas 2D paints them on one processor
thread, which misses the limit of 75 ms on some runs. None of the four other ways that were tried is exact, looks the
same and is fast enough. Numbers are in [verification](../../docs/verification.md#exact-ink-after-every-edit).

**Status.** The renderer is part of the app's source, but only as an experiment. Using it in production needs approval.

```mermaid
flowchart LR
    S[Surface draws] --> Q{Renderer ready?}
    Q -- yes --> C[Draw the changed area on one shared hidden canvas]
    C --> D[Copy it to the page canvas]
    Q -- no: off, not supported, no graphics card, context lost --> E[Canvas 2D, as in 6.3 and 6.4]
    E --> D2[Page canvas]
```

**Shared rules.** `strokeShape.ts` is the only place that decides how a stroke looks. `strokeStyle` gives color,
transparency, blending and ends. `traceStroke` walks along a stroke and reports each line, curve and width. Canvas 2D,
WebGL and the SVG export all use both, so a new tool or another thickness is written once.

| Module                  | Responsibility                                                               |
| ----------------------- | ---------------------------------------------------------------------------- |
| `strokeShape.ts`        | Shape and look of a stroke, for every renderer and the export                |
| `renderer.ts`           | Canvas 2D. The default and the fallback                                      |
| `areaPainter.ts`        | What a renderer must offer to replace Canvas 2D, and drawing ink in progress |
| `inkRenderer.ts`        | The switch, loading, sharing, fallback and release of the renderer           |
| `basePainter.ts`        | What must be drawn again. Uses either renderer, never both on one page       |
| `webgl/webglPainter.ts` | The graphics context and everything on the graphics card                     |
| `webgl/strokePieces.ts` | Turns the shape into numbers for the graphics card, in fixed memory          |
| `webgl/shaders.ts`      | Calculates which share of a pixel the ink covers                             |

**Contract of a renderer** (`AreaPainter.paint`). It replaces all ink in an area, in order. A pixel may depend on the
strokes and the view, but never on the area, so a small repair is equal to a complete redraw. If it returns false, the
caller draws the whole page with Canvas 2D.

**The switch.** `connectInkRenderer` works only in development and in builds made with
`VITE_EXPERIMENTAL_INK=webgl`. Other builds do not contain the WebGL code at all. There it is still off until
`localStorage.setItem('paperleaf.experimental.inkRenderer', 'webgl')` is set and the page is loaded again.

**Start.** Every surface draws with Canvas 2D first. One second after the first surface has opened, and when the browser is idle and nobody is
writing, the WebGL code loads and compiles, and each surface draws once more when it is ready. The delay is needed because asking for a WebGL context
stops the page until the graphics process has finished its work. Right after a full page opened, that took about 0.3 seconds, and
after the delay 6 ms. Nothing is prepared for each page.

**Fallback**

| What happens                                           | Result                                                                    |
| ------------------------------------------------------ | ------------------------------------------------------------------------- |
| No WebGL 2, or only a slow one without a graphics card | Canvas 2D, no second attempt until the page is loaded again               |
| Shaders do not compile, or the code cannot load        | The same                                                                  |
| The context is lost, also during an action             | The page canvas keeps its ink. In the next frame Canvas 2D draws the page |
| The context comes back                                 | The resources are made again, and each surface draws with WebGL           |
| The context is lost three times                        | Canvas 2D until the page is loaded again                                  |

Strokes are never stored in the renderer, so a failure cannot lose data.

**Resources.** One surface of 1024 by 1024 pixels serves the whole window. Larger areas are drawn in several tiles at
fixed places. Next to it there are one texture of the same size with one byte per pixel, one buffer of at most 0.25 MB,
two shader programs and a canvas of one pixel for reading colors. `webglPainter.ts` owns all of them. They are released 10 seconds after the last handwriting surface
has closed. The stored pictures of §6.4 are not used and are released, so the two never add up.

**Ink in progress** uses the same renderer as finished ink. Dragged strokes therefore do not change when they are put
down.

**Differences.** WebGL output is not identical to Canvas 2D. Soft edges differ, which is measured for each tool in
[verification](../../docs/verification.md#webgl-as-an-experiment). Within one renderer every edit is exact.

**Testing without a graphics card.** Unit tests cover shape, pieces, selection and fallback without a browser.
`webgl-renderer.spec.ts` allows the slow software version, so it also runs in CI-like conditions. That checks the
result, not the speed. A run with `--headed` uses the graphics card. `INK_RENDERER=webgl` runs the other ink specs with this
renderer, and a test fails if WebGL has not drawn. `PLAYWRIGHT_BROWSER=firefox` or `webkit` runs `webgl-browsers.spec.ts`
in another browser. Playwright's WebKit is not Safari on a real device.

**Costs.** About 680 lines, most of them for the graphics card. Shaders need some knowledge of graphics programming.
Pixel tests must also run headed on a computer with graphics hardware, which CI does not have.

## 7. Canvas lifecycle and memory

```mermaid
stateDiagram-v2
    [*] --> NoCanvas
    NoCanvas --> BaseOnly: page within one screen of the view
    BaseOnly --> BaseAndLive: page becomes active
    BaseAndLive --> BaseOnly: another page becomes active
    BaseAndLive --> Finishing: page removed during an action
    Finishing --> NoCanvas: result applied, sizes set to 0
    BaseOnly --> NoCanvas: page leaves the range, size set to 0
```

- Limits stay: 8 million pixels per canvas (about 32 MB) and a pixel ratio of at most 2.
- A page becomes active when a gesture starts on it. An ignored touch does not change the
  active page, so it cannot remove the live canvas (K4).
- Observers, listeners, timers and frame requests are removed as today. New listeners are
  removed in the same place.

## 8. Data integrity and other tabs

No change to the schema, stroke format, backups, transactions or dependencies.

### 8.1 Ending an action before a release

| Before this happens                 | Who ends the action                                                | Then                                                      |
| ----------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------- |
| Browser tab hidden or page unloaded | `WorkspaceShell.onPageHide`, before it journals                    | Pending work, now with the stroke, is journaled and saved |
| Document tab closed                 | `workspaceStore.closeTab`, before `documents.close`                | `close` journals, saves, then releases the record         |
| Document tab switched               | `InkPageStack` and `DocumentEditor`, first line of `onDeactivated` | The editor pushes its content                             |
| Page stack removed                  | `InkPageStack`, before `records.closeAll()`                        | Records are closed                                        |
| Editor removed                      | `DocumentEditor`, before `pushContent()` and `destroy()`           | The editor pushes its content                             |
| Page leaves the view                | `InkSurface.onBeforeUnmount`. The stack is still there             | The page record is kept until it is saved                 |
| Handwriting mode turned off         | `InkSurface`, when `active` becomes false                          | Autosave continues                                        |

All of them call `interrupt()`, which does nothing when no gesture is active. Calling it
twice is safe.

### 8.2 Order of saving and protection

```mermaid
sequenceDiagram
    participant G as Gesture
    participant S as Ink surface
    participant D as Document store
    participant O as Other tab
    G->>D: Start action, protect document
    O-->>D: Document changed
    D->>D: Postpone the change
    G->>S: End with save
    S->>D: New strokes are pending
    G->>D: Release protection
    D->>D: Journal the strokes, then compare revisions
    D-->>S: Conflict notice, both versions kept
```

- For a page, `end` calls `documents.update` directly. For a typed note it changes the
  editor, and `interact(id, false)` first asks the editor to push its content, as it does
  today. In both cases the store has the change before it looks at other tabs' updates.
- On discard, nothing is pending. The postponed change is then loaded as a normal refresh.
- "Saved" means pending in the store. The recovery journal and autosave cover the time
  until IndexedDB has it. The F001 limits for a sudden browser crash still apply.
- Panning and pinching never protect a document, because they change nothing.

### 8.3 Handwriting and text composition at the same time

Today `documents.interact` keeps one flag per document. If a pen stroke ends while text is being
composed with an input method (IME) in the same note, the flag is cleared for both, and another
tab's change could replace the text in progress. The same can happen the other way round.

```ts
// documentStore.ts
type InteractionSource = 'pointer' | 'composition'
function interact(id: string, active: boolean, source: InteractionSource = 'pointer'): void
```

- The store keeps a set of sources per document. `busy` contains the document while the set is not
  empty, so all code that reads `busy` stays the same.
- When one source ends, the editor still pushes its content, so a finished stroke is in the store.
- Postponed changes, revision checks and saving continue only when the last source has ended.
- Starting or ending the same source twice has no further effect. `DocumentEditor` passes
  `'composition'`; the gesture module passes `'pointer'`.
- Closing an editor during composition ends that source too, after the content is pushed. Otherwise
  the document could stay protected for good.

This is a small change to F001 code. The revision checks, conflict rules and journal do not change.

## 9. Compatibility strategy

| Browser               | F003 status                                                          |
| --------------------- | -------------------------------------------------------------------- |
| Chrome                | Primary. One Chromium-based browser is enough for each mandatory row |
| Edge                  | Optional extended coverage                                           |
| Chrome on Android     | One way to cover HW-2 and HW-3                                       |
| Firefox               | Optional. Listed as tested only after a physical test                |
| Safari on iPad or Mac | Optional. Playwright's WebKit is not Safari and does not count       |

| Capability                  | Kind      | If it is missing                                                    |
| --------------------------- | --------- | ------------------------------------------------------------------- |
| Position, contact, lift     | Mandatory | Fail                                                                |
| Pressure, for HW-3 and HW-4 | Mandatory | The device cannot satisfy the row. The app still draws an even line |
| Pressure, for other rows    | Optional  | Unsupported. Even line width                                        |
| Eraser end                  | Optional  | Unsupported. Use the eraser tool or E                               |
| Tilt, twist, hover          | Optional  | Not used by the app on any device                                   |
| Barrel button               | Optional  | No action. Contact with it pressed does not draw                    |
| System palm rejection       | Optional  | Use stylus-only mode                                                |
| Combined pointer events     | Optional  | Fewer points, so fast curves may look less smooth                   |

### Hardware matrix

Results are recorded here during verification. **Nothing has been tested yet.**

| Row | Category           | Needed for | Device model                                                                       | System     | Browser   | Driver    | Input | Pressure  | Procedure               | Expected                 | Actual     | Status  | Evidence and limits                               |
| --- | ------------------ | ---------- | ---------------------------------------------------------------------------------- | ---------- | --------- | --------- | ----- | --------- | ----------------------- | ------------------------ | ---------- | ------- | ------------------------------------------------- |
| R1  | HW-1 Mouse         | Path A     | To record                                                                          | Windows 11 | Chrome    | None      | Mouse | No        | M1, M3–M7, M11–M18      | Each scenario's criteria | Not tested | Pending | None                                              |
| R2  | HW-1 Mouse         | Optional   | To record                                                                          | Windows 11 | Edge      | None      | Mouse | No        | M1, M4, M11, M15        | Each scenario's criteria | Not tested | Pending | Second Chromium browser                           |
| R3  | HW-2 Phone, tablet | Path A     | None available                                                                     | To record  | To record | None      | Touch | To record | M1, M3–M7, M10–M15, M17 | Each scenario's criteria | Not tested | Pending | None                                              |
| R4  | HW-3 Stylus        | Path A     | None confirmed                                                                     | To record  | To record | To record | Pen   | Required  | M1–M18                  | Each scenario's criteria | Not tested | Pending | Needs pressure and a touchscreen                  |
| R5  | HW-4 Wacom tablet  | Path A     | None available                                                                     | To record  | To record | To record | Pen   | Required  | M1–M7, M11–M18          | Each scenario's criteria | Not tested | Pending | No Wacom device found                             |
| R6  | HW-5 Wacom display | Optional   | None available                                                                     | To record  | To record | To record | Pen   | To record | M1–M18                  | Each scenario's criteria | Not tested | Pending | None                                              |
| R7  | HW-8 Other tablet  | Optional   | Connected. Windows says "Huion Tablet", Gaomon software is running. Read the label | Windows 11 | Chrome    | To record | Pen   | To record | M1–M7, M11–M18          | Each scenario's criteria | Not tested | Pending | Never counts as Wacom                             |
| R8  | HW-9 Laptop screen | Optional   | ASUS Zenbook UX3402ZA, if its screen is touch                                      | Windows 11 | Chrome    | None      | Touch | No        | M1, M3, M10–M14         | Each scenario's criteria | Not tested | Pending | No built-in touchscreen identified. Confirm first |
| R9  | HW-6 Firefox       | Optional   | To record                                                                          | To record  | Firefox   | To record | Any   | To record | M1–M4, M8–M12           | Each scenario's criteria | Not tested | Pending | Not installed                                     |
| R10 | HW-7 Safari        | Optional   | None available                                                                     | To record  | Safari    | None      | Any   | To record | M1–M4, M8–M14           | Each scenario's criteria | Not tested | Pending | None                                              |

- **Pass:** all scenarios pass. **Fail:** a mandatory capability or a scenario fails.
  **Unsupported:** the device lacks an optional capability; say which. **Pending:** not
  tested.
- For R4 and R5, no pressure means that the row cannot pass and stays Pending for a
  suitable device.
- Record exact version numbers. For R7, record both the name on the device and the driver
  program with its version.

## 10. Manual test procedures

### Preparation

1. Build and start the app: `npm run build`, then `npm run preview`. Use Chrome where
   possible. Open the
   address in a new browser profile, so no personal notes are used.
2. For an Android device, connect USB and use port forwarding in
   `chrome://inspect`, then open `localhost` on the device. This gives it the same
   secure setting as the computer. For an iPad, use an HTTPS address.
3. Create a handwritten note named "Ink test" with three ruled pages. Keep the
   default width and turn Pressure sensitivity on.
4. Write down the device, system, browser and driver versions.

For each scenario record Pass, Fail, Unsupported or Not tested, and save the
evidence named. Write only invented text. For a failure add what happened, how
often out of 5 tries, and a video.

"Any" means mouse, touch, stylus and tablet. "Same start" means the "Ink test"
note is open on page 1 with the Pen tool.

| ID  | Scenario                          | Preconditions                               | Applies to              | Evidence                                  |
| --- | --------------------------------- | ------------------------------------------- | ----------------------- | ----------------------------------------- |
| M1  | Slow and fast writing             | Same start. Touch: stylus-only off          | Any                     | Screenshot                                |
| M2  | Light and heavy pressure          | Same start                                  | Stylus, tablets         | Screenshot with pressure on and off       |
| M3  | Lines, short strokes and dots     | Same start                                  | Any                     | Screenshot                                |
| M4  | Pen, pencil, highlighter, shapes  | Same start                                  | Any                     | Screenshot in light and dark theme        |
| M5  | Erase, undo, redo                 | Five separate strokes on page 1             | Any                     | Screenshots before and after              |
| M6  | Lasso                             | Two words on page 1                         | Any                     | Video or screenshots                      |
| M7  | Leaving the canvas and the window | Same start                                  | Any                     | Notes, video if it fails                  |
| M8  | Pen and touch together            | Same start. Do once per stylus-only setting | Stylus on a touchscreen | Video of hand and screen                  |
| M9  | Resting hand                      | Stylus-only on                              | Stylus on a touchscreen | Video, screenshot of the page             |
| M10 | Pinch and pan                     | Some writing on page 1. Do once per setting | Touchscreens            | Video                                     |
| M11 | Writing after zoom and pan        | Same start                                  | Any                     | Screenshot at each zoom                   |
| M12 | Resize, rotate, second screen     | Some writing on page 1                      | Any                     | Screenshots                               |
| M13 | Moving between pages              | Same start. Three pages                     | Any                     | Screenshot of each page                   |
| M14 | Zoomed typed note                 | A typed note with a handwriting area        | Any                     | Screenshot at each zoom                   |
| M15 | Save and reopen                   | Some writing on two pages                   | Any                     | Screenshots before and after              |
| M16 | Update from another tab           | "Ink test" open in two windows side by side | Mouse, stylus, tablets  | Video                                     |
| M17 | Toolbar at different sizes        | Same start                                  | Any                     | Screenshot of each size and dock position |
| M18 | Hover and buttons                 | Same start                                  | Mouse, stylus, tablets  | Screenshot, driver settings               |

**M1. Slow and fast writing**

1. Write "minimum" slowly, then as fast as you can.
2. Draw five fast loops without lifting.
3. Make 20 short strokes as fast as you can. Then undo them one by one.

Expected: smooth lines that follow the pointer. Letters written separately stay
separate. All 20 strokes appear, and each Undo removes one. **Pass:** nothing is missing, joined or left behind, and the delay does
not disturb you. **Fail:** gaps, extra lines, or a stroke that continues after
lifting. Describe the delay in your own words.

**M2. Light and heavy pressure**

1. Draw a line that starts light and ends heavy. Then draw one light and one heavy
   line.
2. Touch the page as lightly as you can, five times.
3. Turn Pressure sensitivity off and repeat step 1.

Expected: width follows pressure without blobs at the start. With the setting off,
width is even. **Pass:** heavy lines are clearly thicker, and off gives one width.
**Unsupported:** the
pen has no pressure and lines are even. Such a device cannot pass rows R4 or R5.

**M3. Lines, short strokes and dots**

1. Write one sentence across three ruled lines.
2. Write ten "i" letters. Make each dot by pressing without moving.
3. Draw ten very short strokes.

Expected: every dot and stroke is visible and sits on the right line.
**Pass:** ten dots and ten strokes are visible. **Fail:** one is missing or joined
to another.

**M4. Pen, pencil, highlighter and shapes**

1. Write a word with the pen and one with the pencil. Highlight both.
2. Draw a line, an arrow, a rectangle and an ellipse.
3. Change theme and look again.

Expected: each tool looks different and text stays readable under the highlight.
**Pass:** all tools draw in both themes. Note whether the pencil looks uneven.

**M5. Erase, undo and redo**

1. Erase one stroke slowly, then cross two others in one fast movement.
2. If the pen has an eraser end, use it with the Pen tool selected.
3. Undo everything, then redo everything.

Expected: only strokes you touch disappear, and the paper lines stay. **Pass:** Undo
and Redo restore each step in order. **Unsupported:** step 2, if there is no eraser
end or the driver does not report it.

**M6. Lasso**

1. Circle one word with the lasso and drag it two lines down.
2. Undo. Circle it again, then rename a note in the library and use Backspace.
3. Open Settings, press Delete and Escape, then look at the page.

Expected: only the circled word moves. The keys change only the name or the dialog. **Pass:** the
other word never changes and no stroke is deleted.

**M7. Leaving the canvas and the window**

1. Draw from the page to outside it, then back, without lifting.
2. Draw outside and lift there. Move back over the page without pressing.
3. While drawing, switch to another program with the keyboard. Lift, return and draw.

Expected: moving without pressing never draws. The next stroke is normal. **Pass:** no
stuck drawing in five tries.

**M8. Pen and touch together**

1. While drawing a long line with the pen, touch the page with a finger, then lift it.
2. Repeat with two fingers, and with a finger on the next page.
3. Hold a finger on page 1 first, then draw with the pen on page 1, then on page 2.
4. With stylus-only off, start a finger stroke on page 1 and keep the finger down. Draw
   with the pen on page 2.
5. With stylus-only off, draw a short finger stroke and lift. Then draw with the pen.

Expected: the pen line is complete and the page does not move while the pen is down. In
step 4 the unfinished finger stroke disappears. In step 5 the finished one stays.
**Pass:** five of five lines are complete, with no other mark. Note if the system
already blocks touch while the pen is near.

**M9. Resting hand**

1. Rest your hand on the screen and write three lines of text.
2. Turn stylus-only off and write one line in the same way.

Expected: with stylus-only on, the hand leaves no mark. **Pass:** step 1 has no mark,
gap or page movement during a stroke. Step 2 is recorded but does not decide the
result, because it depends on the device.

**M10. Pinch and pan**

1. Pinch out and in around a word, five times.
2. Drag two fingers up and down. Add a third finger once.
3. Pinch with one finger on page 1 and one on page 2.
4. With stylus-only on, scroll with one finger. With it off, draw with one finger. Then draw with the pen, if you
   have one.

Expected: the word stays near your fingers and the page follows. **Pass:** no mark
after any two-finger gesture, and the page scrolls and zooms.

**M11. Writing after zoom and pan**

1. Set zoom to 50%, 100%, 150% and 200%. At each, scroll and draw a small cross on
   the start of a ruled line.
2. Return to 100%.

Expected: each cross appears where the pointer was. **Pass:** no visible offset at any
zoom, and all crosses stay on their lines.

**M12. Resize, rotate and second screen**

1. Make the window narrow, then wide. Draw after each change.
2. Rotate the device, if possible, and draw. Move the window to another screen, if
   you have one, and draw.
3. Change paper size and line spacing.

Expected: ink stays in place on the page, is sharp and appears under the pointer.
**Pass:** no offset and no lasting blur.

**M13. Moving between pages**

1. Write a different number on each of the three pages.
2. Scroll quickly to the end and back five times. Use the wheel during a stroke once,
   if you have a mouse.

Expected: each page keeps its own writing. **Pass:** all numbers are on the right page
and nothing drawn was lost.

**M14. Zoomed typed note**

1. Draw a cross in the handwriting area at 100%, 150% and 70% document zoom.
2. Zoom only the handwriting area and draw again.
3. Set the document to 200% and the area to 300%. Move the area with Space or two
   fingers, then draw.

Expected: ink appears under the pointer. **Pass:** no visible offset at any zoom.

**M15. Save and reopen**

1. Wait for "Saved on this device". Reload the page, then close and reopen the
   browser.
2. Erase one old stroke and move another.

Expected: the writing looks the same and can still be edited. **Pass:** no difference
between the screenshots before and after step 1.

**M16. Update from another tab**

1. In window A, hold a long stroke on page 1. In window B, draw on page 1 using the
   mouse or with someone's help.
2. Lift in window A.

Expected: A's stroke is not interrupted. Then A shows the message about a change in
another tab. **Pass:** both strokes can be kept or found in the version history.

**M17. Toolbar at different sizes**

1. Set the window to about 320, 768 and 1280 px wide.
2. At each size, dock the toolbar top, bottom, left and right, and pick every tool.
   Draw while the toolbar is visible.

Expected: every tool can be reached, and the active tool and stylus-only mode are
clear. **Pass:** the toolbar never moves while you draw.

**M18. Hover and buttons**

1. Move the pen just above the page without touching, or move the mouse without
   pressing.
2. Click once with the main mouse button, or tap once with the pen.
3. Mouse: click and drag with the right and middle buttons. Pen: touch the page while
   holding the button on the side of the pen, then press that button during a stroke.

Expected: step 1 leaves nothing. Step 2 leaves one dot. In step 3, no new mark appears,
and pressing the button during a stroke does not break the stroke. **Pass:** exactly one
dot and the strokes you intended. **Unsupported:** the pen has no side button, or its
driver uses it for something else. Record the driver setting.

## 11. What simulated input can show

| Automated tests can verify                       | Only a physical device can verify                    |
| ------------------------------------------------ | ---------------------------------------------------- |
| Which pointer owns an action, and each ending    | Whether a browser and driver report the pen as a pen |
| Finger filtering for an exact order of events    | Real palm contacts and system palm rejection         |
| Position at each zoom and pixel ratio            | Offset between the pen tip and the screen            |
| Width for a given pressure value                 | Real pressure range, first contact and noise         |
| Saving, Undo, other tabs                         | Eraser end, barrel buttons, driver shortcuts         |
| Script time and frames on the reference computer | The full delay a person sees, and how writing feels  |

Simulated pen and touch input uses Chromium's debugging protocol, as the audit did. It
goes through the browser's real event handling, unlike events created by a page script.
Playwright's Firefox and WebKit are not used for it. Late or reused pointer events cannot
be produced reliably this way, so unit tests of the gesture module cover them.

## 12. Measurement procedures

### 12.1 Conditions

The baseline and the final measurement use the same steps, so that they can be compared:

- Production builds: `npm run build`, then
  `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort`. Playwright reuses
  whatever answers on that port, so the performance spec first checks that it is Paperleaf. Set
  `PLAYWRIGHT_PORT` if another program uses the port.
- Keep a copy of the baseline build outside the repository. For the final measurement, run
  old and new builds alternately, three times each, one run at a time, on the reference
  computer.
- Same browser version, window of 1280 × 900, pixel ratio 1, headed mode, power connected,
  other programs closed. Record CPU load, free memory and screen refresh rate.
- Same test data: a page of 500 strokes with 40 points, made from fixed numbers. Same input
  path and speed (one movement about every 8 ms).
- Playwright's own trace is off, because it runs on the page's thread.
- Report median, p95, maximum and sample count for every run. A target is met only if every
  final run meets it. If runs differ widely, report that instead of choosing the best one.

### 12.2 What is measured

| Value                   | Requirement  | Method                                                                                                                                                                               | Limits                                                                                                         |
| ----------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| Script time per frame   | NFR-1, NFR-4 | Chromium performance trace (`Tracing` protocol). Add the time of pointer event handlers and animation frame callbacks in each frame, over 10 seconds of writing, panning or pinching | Does not include painting or the graphics card. Tracing adds a little time, equally in both builds             |
| Rendered frames         | NFR-13       | Frame events in the same trace. As a check, time between `requestAnimationFrame` calls                                                                                               | Shows when the browser produced a frame, not when light left the screen. Limited by the refresh rate           |
| Pointer up to drawn     | NFR-2        | In the trace, from the `pointerup` event to the first page frame committed after it, followed by its frame number until it is drawn. At least 50 strokes                             | The graphics card may still be busy with that frame                                                            |
| Pointer up to presented | NFR-2        | The same page frame, followed by its animation frame number to the presentation event. Strokes without a match are counted and reported                                              | Reported by the browser. Not the physical delay of the display                                                 |
| Long tasks              | NFR-3        | `PerformanceObserver` with `longtask` for 60 seconds. The trace shows which task it was, so saving can be listed separately                                                          | Reports only tasks over 50 ms. Chromium only                                                                   |
| JavaScript memory       | NFR-6, NFR-7 | `HeapProfiler.collectGarbage` twice, then `Runtime.getHeapUsage`, before and after. Includes encoded and decoded strokes and Undo                                                    | Does not include canvas pixels. Small changes are noise, so three runs are needed                              |
| Undo sharing            | NFR-6, FR-37 | Unit test: an unchanged stroke is the same object in every step. Heap snapshot count of point lists as a check                                                                       | —                                                                                                              |
| Canvas memory           | NFR-5        | Add width × height × 4 bytes for all canvases. `Runtime.queryObjects` also finds canvases that left the page                                                                         | A calculation. The browser may keep extra copies on the graphics card                                          |
| Other resources         | NFR-7        | `Memory.getDOMCounters`: documents, nodes and event listeners after 5 and after 55 rounds                                                                                            | Counts only                                                                                                    |
| Pen to screen           | None         | A person's judgement in M1. A 240 fps phone video if available                                                                                                                       | A video is accurate to about 4 ms per frame, plus the screen's own delay. Never compared with the values above |

Not used: the Event Timing API, because it does not report pointer movement, and
`performance.measureUserAgentSpecificMemory`, because it needs special server headers.

NFR-6 is measured on pages and in a typed note. Each memory test stays near one minute.
The 60 second writing test needs its full length to be reliable.

## 13. Known limits

- The app cannot tell a palm from a finger. With stylus-only off, a palm that touches and
  lifts before the pen lands leaves a mark that must be undone.
- A long finger stroke is discarded when a second finger touches, as today.
- The eraser removes whole strokes only.
- In typed notes, one Undo can remove several strokes that were drawn quickly.
- Zoom, a new size, another theme and another pixel ratio still draw the whole page once. While
  zooming with keys or the wheel, the picture is soft until the pause.
- Without graphics acceleration, a few soft edge pixels can differ from a complete redraw at the
  border of a changed area. They do not add up.
- The end of a move is drawn exactly at once and can take longer than 75 ms on a full page (§6.5). A stroke that
  begins in that moment appears after this drawing.
- The limit for stored pictures holds about 20 moves of 50 strokes, and fewer at pixel ratio 2 or a high zoom. Older
  Undo steps are painted again and can take longer than the limit.
- PDF and EPUB export draws each stroke with its average pressure width.
- Ink at a pixel ratio above 2, or on a very large zoomed page, is slightly soft because
  canvas memory is limited. Handwriting areas in zoomed typed notes are soft too, because
  their canvas does not follow the document zoom.

## 14. Diagrams to update during implementation

| Archify diagram                   | Change                                                                                                                                        |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `handwriting-flow`                | One gesture per window, pen before touch, save or discard, two-finger pan                                                                     |
| `performance-memory-architecture` | Edits draw only the changed areas. Undo steps share unchanged strokes. The live canvas follows the active gesture. Pictures for Undo and Redo |
| `document-editing-flow`           | Check only. Update if it shows what happens when an editor closes                                                                             |
| `component-architecture`          | Check only. Update if it lists the ink modules                                                                                                |

`multi-tab-coordination-flow` and the database diagrams do not change.

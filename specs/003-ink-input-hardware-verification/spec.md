# F003: Ink Input and Hardware Verification — Specification

Status: **Revision 8. Complete since 2026-12-29, based on automated verification and acceptance by the project
owner. No physical device was tested.**
Backlog entry: [docs/tasks.md](../../docs/tasks.md) (F003, formerly F011).
Companion documents: [design.md](design.md) (how it works, the hardware matrix
and the manual test procedures) and
[implementation-plan.md](implementation-plan.md) (tasks and traceability).

Identifiers (FR, NFR, HW, E, AC, K, S, Q) belong to F003. References to other
specifications are written as "F001 FR-15".

### Changes in revision 8

- The project owner accepted F003 as complete on 2026-12-29 without the three physical checks. This closes the
  hardware gate (§9, path C). It is not a test result: every device in the matrix stays "Not tested".
- HW-1 to HW-3 and AC-18 are waived for completion. The assisted check stays available and is optional.

### Changes in revision 7

- The mandatory devices no longer depend on a brand: a mouse, a touchscreen, and a pen tablet with
  pressure of any brand. Wacom devices, a stylus on a touchscreen and other browsers or graphics
  cards are optional (§6).
- A physical result now needs the short [assisted check](../../docs/hardware-check.md) instead of every manual
  scenario. The scenarios M1 to M18 stay as optional extended checks.
- The time limit for moving a selection (NFR-15) belongs to F020 alone. Its value does not change, it is
  still not met reliably, and F020 stays open. It no longer decides whether F003 is complete.

### Changes in revision 6

- Erasing, moving, Undo, Redo and changes from another tab draw only the part of the page that
  changed (FR-38, FR-40, AC-29). This was backlog feature F020.
- Zooming with keys or the wheel stretches the picture first and draws it sharply after a short
  pause (FR-39).
- Undo and Redo copy stored pictures of the ink, so that the user does not wait for curves (FR-42,
  AC-32). Up to 8 MB more canvas memory is approved for this. Drawing moved ink exactly only after a
  pause of 0.4 seconds was **not approved** and is removed (Q11).
- Holding Space no longer scrolls the page while it pans a handwriting area (FR-41, AC-30). This was
  backlog feature F021.
- NFR-14 sets a required time limit for erasing and its Undo and Redo. NFR-15 sets one for
  moving a selection, for the exact picture. The end of a move does not meet it reliably with
  Canvas 2D. A WebGL renderer meets it and is approved as an experiment only, off by default (Q12).
  No other target changes.

### Changes in revision 5

- Path B no longer needs a test with a physical mouse, because no one can do it now. It needs
  successful software verification and CI. HW-1 moves to Path A and stays pending. No target or
  other criterion changes.

### Changes in revision 4

- The baseline showed that a full page freezes the screen after every stroke and while pinching
  (K16, K17). Finished strokes are added to the picture, and pinching reuses it (FR-38, FR-39).
- The finishing time also has a target for the frame the browser reports as presented (NFR-2). All
  other targets are unchanged.

### Changes in revision 3

- The four behaviour changes in §4.1 are approved (Q7).
- Each action has its own identity, separate from the pointer number (FR-35).
- Handwriting and text composition protect a document separately (FR-30, E23).
- Reused strokes are plain data before they are stored, and tests check this with data that is
  not frozen (FR-37, AC-24).

### Changes in revision 2

- One action at a time in the whole window, including panning and pinching, with rules for
  ignored touches, late events and reused pointer numbers (FR-6, FR-33 to FR-36).
- Endings defined for each kind of action. Discard restores the original state (FR-10, FR-28).
- Actions end before a page, editor or tab is released, and before F001 protection ends (FR-34).
- Contradictions removed: one-finger drawing in AC-8, finished and unfinished touch strokes in
  AC-4, and what may follow an ended action in FR-11.
- Rules for unchanging stroke data, and the real Undo limits: 200 steps for pages, 300 for typed
  notes (FR-29, FR-37).
- Position at combined zoom up to 200% × 300%, pressure rules for every kind of value (FR-4, FR-19).
- Measurement procedures, and rendered frames recorded separately (NFR-13).
- Software completion separated from hardware completion (§9). One Chromium browser is enough.
- Corrected hardware information: no built-in touchscreen or pen was identified (§6).

## 1. Purpose and scope

The handwriting tools are built, but nobody has recorded using them with a real
pen, tablet or touchscreen. F003 finds out what works on real devices, fixes
the input defects that are found, and records exactly what was tested.

In scope:

- Verify mouse, touch, active stylus and Wacom input on physical devices.
- Fix defects in input, interaction and stroke display.
- Add automated tests for the rules that can be tested without hardware.

Dependencies: none. F006 (Smart Pen) needs the software part of F003, but not its
hardware results (§9).

F003 keeps the existing drawing engine, stroke format, database schema (v5) and
backup format. It adds no dependency.

## 2. Current implementation status

Audited on `main` at `6e16ffd`, after the codebase cleanup.

How to read the status:

- **Automated**: a committed test covers it.
- **Probed**: seen working or failing on 2026-12-22 in a temporary script that sent simulated
  mouse, pen and touch input to Chromium 161. It is not a committed test and not
  proof for real hardware.
- **Code only**: the code exists, but nothing has exercised it.

**No behaviour has been verified on physical pen or touch hardware.**

### 2.1 Capabilities

| Area                          | Status                  | Evidence and limits                                                                                                                                                         |
| ----------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mouse drawing                 | Built, automated        | `handwriting.spec.ts`, `notebooks.spec.ts`                                                                                                                                  |
| Pen drawing                   | Built, probed           | A simulated pen stroke is stored at the right place                                                                                                                         |
| Pressure                      | Built, probed           | Values from 0.1 to 1 are stored. A value under 0.005 is stored as 0 and then drawn with medium width (code only, see S4)                                                    |
| Touch drawing                 | Built, partly probed    | Finger input reaches the canvas. Cancelled touches leave marks (K5)                                                                                                         |
| Stylus-only mode              | Partly built            | One finger scrolls (probed). Fails when pen and touch overlap (K1 to K4). Its state shows only inside a popover                                                             |
| Pinch to zoom                 | Partly built, code only | Zooms, but not around the fingers. A third finger draws (K6)                                                                                                                |
| Two-finger pan                | **Not built**           | K7. With finger drawing on, a page cannot be scrolled by touching it                                                                                                        |
| Pointer capture and release   | Partly built            | Any pointer that lifts ends the stroke, not only the one that started it                                                                                                    |
| Interrupted strokes           | Partly built            | Hiding the tab saves the stroke (code only). Removing the page loses it (K12). Closing or switching a document tab releases records before the surface can save (code only) |
| Position on handwritten pages | Built, probed           | Correct at 100%. Other zoom levels, scrolling and rotation are code only                                                                                                    |
| Position in typed notes       | **Defective**           | Wrong at any document zoom except 100% (K8)                                                                                                                                 |
| High-DPI display              | Built, code only        | Pixel ratio capped at 2 and each canvas at 8 million pixels                                                                                                                 |
| Highlighter, shapes           | Built, code only        | No browser test covers them                                                                                                                                                 |
| Pencil                        | Built, probed           | Pressure strokes show darker overlaps (K14)                                                                                                                                 |
| Eraser                        | Built, automated        | Removes whole strokes. The pen's eraser end is code only                                                                                                                    |
| Lasso                         | Built, probed (select)  | Moving is code only. K11 can delete the selection by accident                                                                                                               |
| Undo and redo                 | Built, automated        | Pages: 200 steps per open view. Typed notes: 300 editor steps, shared with text. Memory grows quickly on full pages (K15)                                                   |
| Page virtualization           | Built, automated        | At most 4 pages with canvases in the test; one canvas for the stroke in progress                                                                                            |
| Canvas release                | Built, code only        | Canvases are set to zero size when removed                                                                                                                                  |
| Saving and reopening          | Built, automated        | `notebooks.spec.ts`                                                                                                                                                         |
| Updates from other tabs       | Built, automated        | `multi-tab.spec.ts` holds a mouse stroke during an update. A palm that lifts can end the protection early (code only)                                                       |
| Tilt, twist, barrel buttons   | Not supported           | The code does not read tilt or twist. A barrel button press draws                                                                                                           |
| Pen hover                     | Not supported           | Hovering is ignored                                                                                                                                                         |
| Palm rejection                | Not built in the app    | Only finger filtering (stylus-only mode). Real palm rejection comes from the device                                                                                         |

### 2.2 Defects confirmed in simulation

Found while auditing the code, then reproduced with simulated input. An
operating system may hide some of them, for example by blocking touch while a
pen is near, so their effect on real devices is still to be recorded.

| ID  | Severity | Defect                                                                                  | Observed                                                                                                                                             |
| --- | -------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| K1  | Blocking | Stylus-only off: a palm that touches during a pen stroke replaces the stroke            | The stored stroke started at the palm and joined pen points to it. The real start was lost                                                           |
| K2  | Blocking | Stylus-only on: a palm that touches first or during a stroke cuts it and moves the page | Only the first half of the stroke was kept, or only its first point when the palm came first. Paper and ink moved by 200 and 300 px and stayed there |
| K3  | Blocking | Two palm contacts during a pen stroke                                                   | The stroke was lost                                                                                                                                  |
| K4  | Blocking | A palm on the next page while writing                                                   | The stroke disappeared while writing and was not saved                                                                                               |
| K5  | Blocking | A touch cancelled by the system, as in palm rejection, still leaves a mark              | 1 stroke instead of 0                                                                                                                                |
| K6  | Major    | A third finger during a pinch draws                                                     | 1 stroke instead of 0                                                                                                                                |
| K7  | Major    | Two fingers cannot scroll a page                                                        | A 320 px drag scrolled 0 px                                                                                                                          |
| K8  | Blocking | Handwriting in a typed note is misplaced when the document is zoomed                    | At 150%, a pen at (200, 100) drew at (300, 150). From the code, panning is also too fast there                                                       |
| K9  | Major    | A dot made without moving the pen is saved but invisible                                | 0 pixels painted, with pressure on or off                                                                                                            |
| K10 | Major    | Pressing a tool key during a stroke changes the tool halfway                            | The stroke was lost, and another stroke was erased                                                                                                   |
| K11 | Blocking | With strokes selected, Backspace in a text field deletes the strokes                    | The text stayed "abc" and the stroke was deleted                                                                                                     |
| K12 | Blocking | A page removed from view during a stroke                                                | The stroke was lost. With the eraser, Undo stopped working and hovering hid ink                                                                      |
| K13 | Minor    | Ctrl + wheel over a page zooms twice                                                    | 120% after one step instead of 110%                                                                                                                  |
| K14 | Minor    | Pencil strokes with pressure look uneven                                                | About half of the painted pixels were darker overlaps, at 12 px width                                                                                |
| K15 | Major    | Undo keeps a full copy of the page for each stroke                                      | 100 short strokes on a page with 500 strokes: memory in use went from 22 to 110 MB                                                                   |

Found by the baseline measurement, see [verification.md](../../docs/verification.md):

| ID  | Severity | Defect                                              | Observed                                                                                                         |
| --- | -------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| K16 | Major    | The screen freezes after each stroke on a full page | All strokes are redrawn. The new stroke was presented after 343 to 819 ms (p95), and no frame appeared meanwhile |
| K17 | Major    | Pinching redraws the full page for every step       | One to three frames a second                                                                                     |

### 2.3 Suspected from the code, not reproduced

| ID  | Suspicion                                                                                       |
| --- | ----------------------------------------------------------------------------------------------- |
| S1  | Holding Space while the window loses focus leaves panning on, so the next stroke pans           |
| S2  | Moving the window to a screen with another pixel ratio leaves ink blurred until the next redraw |
| S3  | A fast eraser can jump over thin strokes, because only the sampled points are tested            |
| S4  | Pressure of 0, or below 0.005 after saving, is drawn with medium width, which may leave a blob  |
| S5  | If a browser returns an empty list of combined pointer events, movement is lost                 |
| S6  | A touch that never reports its end is remembered, so the next single touch may count as a pinch |

## 3. User stories

- **US-1** I write with my pen while my hand rests on the screen, and only the
  pen writes.
- **US-2** I scroll and zoom with my fingers, then continue writing exactly
  where the pen touches.
- **US-3** I press harder for a thicker line. If my device has no pressure, I
  still get an even line.
- **US-4** I am interrupted while writing, and I neither lose my writing nor find
  the tool stuck.
- **US-5** I return to my notes and find every stroke, still editable.
- **US-6** I can see which devices were really tested before I rely on mine.

## 4. Functional requirements

MUST is required. SHOULD can be left out only with a recorded decision.

Terms:

- An **action** is one of: freehand drawing (pen, pencil, highlighter), erasing,
  drawing a shape, lasso selecting, moving a selection, panning, pinching.
- A **surface** is one handwritten page or one handwriting area.
- **Save** applies the result. **Discard** puts everything back as it was.

### A. Input devices

- **FR-1 (MUST)** Mouse, pen and touch each work with every tool. Touch uses the
  tools only when stylus-only mode is off.
- **FR-2 (MUST)** The user can switch device between strokes without changing a
  setting. Each stroke uses only the device that started it.
- **FR-3 (MUST)** In stylus-only mode, touch never draws, erases, selects or
  moves strokes. Mouse and pen still work.
- **FR-4 (MUST)** Pressure changes the width of pen and pencil strokes when the
  device reports it and the setting is on:

  | Input                                    | Pressure used                                                            |
  | ---------------------------------------- | ------------------------------------------------------------------------ |
  | Mouse or touch                           | Always medium (0.5), so width is even                                    |
  | Pen, value above 0 and up to 1           | The value. Very light values stay light and are never replaced by medium |
  | Pen, value above 1                       | 1                                                                        |
  | Pen, 0 in a stroke that has other values | The lightest value, 0.01                                                 |
  | Pen, only 0 for the whole stroke         | Medium for the whole stroke, because the pen reports no pressure         |
  | Pen, value missing or not a number       | The previous value in the stroke, or medium if there is none             |
  | The event that lifts the pen (reports 0) | Not used                                                                 |

  Strokes that are already stored keep their look. The app does not claim to
  detect pressure support.

- **FR-5 (MUST)** Missing tilt, hover, eraser end or barrel buttons never prevent
  writing. The eraser end erases when the browser reports it.
- **FR-33 (MUST)** Only these start an action: the main mouse button, a finger, a pen
  tip in contact without the barrel button, and the pen's eraser end. The middle
  button, and Space with any of these, pan a handwriting area as today. Hovering, other
  mouse buttons and contact with the barrel button pressed start nothing. Pressing
  the barrel button during a stroke does not end or change it.

### B. Actions and how they end

- **FR-6 (MUST)** Only one action runs at a time in the whole window, across all
  pages and handwriting areas. It belongs to the pointer that started it, or to two
  fingers when pinching. Other pointers cannot change, end or hide it, or move the page
  under it.
- **FR-7 (MUST)** A freehand stroke uses every movement position the browser
  reports, in order. An empty list of combined positions means the event itself is
  used.
- **FR-8 (MUST)** A tap or a still press leaves one visible dot.
- **FR-9 (MUST)** Tool, colour, width and pressure setting are fixed when an action
  starts. Changes apply to the next one.
- **FR-10 (MUST)** Each ending has one result for each kind of action:

  | What ends it                                                                              | Freehand, pen or mouse | Freehand, touch | Erasing | Shape   | Lasso selecting | Moving a selection |
  | ----------------------------------------------------------------------------------------- | ---------------------- | --------------- | ------- | ------- | --------------- | ------------------ |
  | Lifted, or a mouse or pen reports movement with nothing pressed                           | Save                   | Save            | Save    | Save    | Save            | Save               |
  | Cancelled by the system, or capture lost                                                  | Save                   | Discard         | Discard | Discard | Discard         | Discard            |
  | A pen or mouse starts during a touch action, or a second finger touches                   | Not applicable         | Discard         | Discard | Discard | Discard         | Discard            |
  | Interrupted: browser tab hidden, document or mode changed, or the surface leaves the view | Save                   | Save            | Discard | Discard | Discard         | Discard            |

  Reason: unfinished handwriting is still content. An unfinished erase, shape or
  move is not something the user confirmed. Panning and pinching simply stop.

- **FR-28 (MUST)** Discard restores the original state: a stroke or shape
  disappears, erased strokes return, moved strokes return to their place, and the
  previous selection returns. It writes nothing, changes no saved status and adds no
  Undo step. The same is true for a finished action that changed nothing.
- **FR-11 (MUST)** When an action ends, nothing of **that action** remains. The window
  may then be idle, start the pan or pinch that replaced it, or wait for ignored
  fingers to lift. In all three, Undo works, hovering changes nothing and a pen can start.
- **FR-12 (MUST)** A pointer that leaves the canvas while pressed continues its
  action. Lifting it outside ends the action.
- **FR-34 (MUST)** Before a surface, page record, editor or browser tab is released or
  hidden, its action is ended in this order: apply or discard the result, pass a saved
  result to the document store, then release the F001 protection. Work that has not
  reached IndexedDB is then covered by the existing autosave and recovery journal.
- **FR-35 (MUST)** Every action has its own identity, which is never used again. An action ends
  once. Late events, timers, drawing callbacks and cleanup of an older action cannot end or change
  a newer one or release its protection, even if both use the same pointer number and surface.

### C. Touch and stylus together

- **FR-13 (MUST)** While a pen or mouse action runs, every new touch on any surface
  is ignored, in both modes.
- **FR-14 (MUST)** If touch is active when a pen or mouse starts, on the same or
  another surface, the touch action ends as in FR-10 and the new action starts at once.
- **FR-36 (MUST)** An ignored touch stays ignored until it ends, even after the pen has
  lifted. While one remains, new touches are ignored too, but a pen or mouse can
  start. If the end is never reported, the touch is forgotten when the browser starts a
  new first touch, reuses its number, or hides the tab.
- **FR-15 (MUST)** Two fingers pan and zoom in both modes, also when they touch different
  pages. One finger pans in stylus-only mode.
- **FR-16 (MUST)** A pan or pinch leaves no mark. A third finger is ignored. When one
  finger of a pinch lifts, the other is ignored until it lifts.
- **FR-17 (SHOULD)** While pinching, the paper between the fingers stays between
  them, as far as scroll and zoom limits allow.
- **FR-18 (MUST)** The interface and documents call this finger filtering. They
  never promise palm rejection, which the device, driver and browser provide.

**What happens to a palm mark made before the pen, with stylus-only off:** if the
palm is still down when the pen lands, its unfinished stroke is discarded. If it
already lifted, it is a finished touch stroke, stays on the page and can be undone.
The app cannot know it was a palm. Stylus-only mode avoids both cases.

### D. Coordinate accuracy

- **FR-19 (MUST)** Ink appears under the pointer at every supported combination of
  document zoom (50% to 200%), handwriting-area zoom (50% to 300%) and pan offset,
  after scrolling, resizing or rotating, and at any pixel ratio. Each zoom is applied
  once. Pixel ratio affects sharpness only, never position.
- **FR-20 (MUST)** Existing strokes keep their place on the paper when zoom, page
  size or line spacing changes. Stored coordinates are not rewritten.
- **FR-21 (MUST)** Pages that leave and re-enter view show the same strokes in the
  same place.

### E. Existing tools

- **FR-22 (MUST)** Pen, pencil, highlighter, eraser, lasso, shapes, toolbar docking,
  Undo and Redo keep their current behaviour, apart from the listed defects and the
  changes in §4.1.
- **FR-23 (MUST)** The eraser removes whole strokes it touches, also when moved
  fast, and never changes the paper.
- **FR-24 (MUST)** Keys act on selected strokes only when focus is not in a text
  field or dialog.
- **FR-25 (MUST)** The toolbar shows the active tool and has a stylus-only button with
  a visible and accessible state. It keeps the current style, docking and responsive
  behaviour and never moves during an action.
- **FR-26 (MUST)** One Ctrl + wheel step zooms once.

- **FR-38 (MUST)** A finished stroke is added to the picture of the page without redrawing the
  other strokes. The result is the same as a complete redraw, for every tool and theme, and the
  stroke never disappears, flickers or shows twice when it is finished. A complete redraw still
  happens after a change of size, zoom, theme or pixel ratio, when the order of existing strokes
  changes, and when a canvas is created again.
- **FR-39 (MUST)** While two fingers zoom, the existing picture is scaled, and is redrawn sharply
  when the gesture ends. It may look soft meanwhile. A pen that interrupts the gesture draws at the
  exact position at once. The sharp redraw may then wait until the pen action ends. Zooming with
  keys or the wheel works the same way, and is redrawn sharply after a short pause.
- **FR-40 (MUST)** Erasing, moving, Undo, Redo and changes from another tab redraw only the changed
  part of the page. Every stroke that touches this part is drawn again in its order, so overlap and
  transparency look as after a complete redraw.
- **FR-42 (MUST)** Pictures of ink may replace drawing it, under these rules. The strokes stay the only
  source. Undo and Redo use a stored picture only where exactly the same strokes must show, in the same
  order. Anything else is drawn exactly at once, also ink that was just moved. No temporary picture
  is shown in its place. Stored pictures have one fixed limit for the window and are released when the
  view changes or the page leaves the view.
- **FR-41 (MUST)** While Space pans a handwriting area, the page does not scroll and a focused button
  is not pressed. Releasing Space, or losing the window focus, brings back the previous tool. In text
  fields, dialogs and on controls, and outside a handwriting area, Space works as usual.

### F. Persistence and safety

- **FR-27 (MUST)** Finished strokes are saved by the existing autosave and stay
  editable after reload. The stroke format, schema v5 and backups do not change.
- **FR-29 (MUST)** Undo limits stay as they are:

  | Where                       | History                                    | Limit                                                                               |
  | --------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------- |
  | Handwritten pages           | One per open view, shared by all its pages | 200 steps. Every action is its own step, and the page it changes is shown           |
  | Handwriting in a typed note | The editor's history, shared with the text | 300 steps. Changes less than 500 ms apart can be one step, also for several strokes |

- **FR-37 (MUST)** Encoded strokes and their point lists never change after they are
  created. A moved stroke is new data. Undo and Redo put earlier data back without
  changing it. Strokes passed to a document or history are plain data that IndexedDB can store,
  with the same stored form as today.
- **FR-30 (MUST)** F001 revision checks, conflict handling and recovery are
  unchanged. A document stays protected from other tabs' updates from the start of
  an action that can change it until its result is in the document store. If text is being
  composed with an input method (IME) in the same document, protection lasts until both have ended,
  in either order.

### G. Verification

- **FR-31 (MUST)** Every mandatory device in the hardware matrix has a recorded
  result with device, system, browser, driver, evidence and limits.
- **FR-32 (MUST)** Product text claims only tested support. This includes the
  Pressure setting, which mentions Wacom devices today.

### 4.1 Changes to current behaviour

These go beyond the listed defects. All four are approved (Q7):

| Change                                                      | Today                                | Why                                                             |
| ----------------------------------------------------------- | ------------------------------------ | --------------------------------------------------------------- |
| An interrupted erase, shape or move is discarded            | Saved when the browser tab is hidden | Never applies a change that the user did not finish             |
| Freehand writing is saved when the mode or document changes | Discarded                            | Losing writing is worse than an unfinished stroke               |
| Contact with the barrel button pressed does not draw        | It draws                             | You asked for unsupported barrel input to be kept apart         |
| Touch always has even width                                 | Uses the value from the browser      | Fingers are not pressure devices, and the values are unreliable |

## 5. Non-functional requirements

The targets are **accepted provisionally and are not results**. The baseline
measures the current code first. A target that is missed comes back for a decision.
It is never quietly changed. Methods are in [design.md](design.md#12-measurement-procedures).

Reference computer: ASUS Zenbook UX3402ZA, Core i7-1260P, 16 GB RAM, Windows 11,
production build, idle. "Full page" means 500 strokes of 40 points.

| ID     | Area            | Requirement                                                                                                                                                                                                                                        |
| ------ | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-1  | Writing         | Full page: script time for input and drawing in one frame is at most 8 ms (median) and 16 ms (p95)                                                                                                                                                 |
| NFR-2  | Finishing       | Full page, from pointer up to the frame that shows the finished stroke: at most 50 ms (p95) until it is drawn, and, provisionally, at most 50 ms (p95) until the browser reports it as presented                                                   |
| NFR-3  | Main thread     | No task over 50 ms while writing for 60 seconds on a full page, other than saving, which is reported separately                                                                                                                                    |
| NFR-4  | Pan and zoom    | Script time per frame at most 16 ms (p95) while panning and 33 ms (p95) while pinching                                                                                                                                                             |
| NFR-5  | Canvas memory   | At most 8 million pixels per canvas. Canvases only on pages within one screen of the view, and one live canvas per window for pages. Pictures for Undo and Redo: at most 2 million pixels per window (approved, Q11)                               |
| NFR-6  | Undo memory     | 100 short strokes on a full page add at most 10 MB after garbage collection, including decoded strokes (88 MB in the audit probe)                                                                                                                  |
| NFR-7  | Leaks           | After 5 warm-up rounds, 50 more rounds of draw, erase, change page and change document add at most 5 MB after garbage collection                                                                                                                   |
| NFR-8  | Stability       | No layout shift, flicker or toolbar movement caused by drawing, gestures or a mode change                                                                                                                                                          |
| NFR-9  | Layout          | Every tool can be reached from 320 to 1920 px wide, in every dock position, in light and dark themes, with 44 px targets on touch devices                                                                                                          |
| NFR-10 | Accessibility   | Keyboard access, labels and visible focus are kept. New controls meet WCAG 2.2 AA                                                                                                                                                                  |
| NFR-11 | Privacy         | Evidence uses invented test writing. No strokes or documents leave the device through the app                                                                                                                                                      |
| NFR-12 | Size            | No new dependency. The entry chunk grows by at most 1 kB gzip                                                                                                                                                                                      |
| NFR-13 | Rendered frames | The time between frames shown while writing is recorded beside NFR-1. It has no limit yet, because it depends on the screen and graphics driver                                                                                                    |
| NFR-14 | Erasing         | **Required.** Page of 500 strokes, from the action to the presented frame: at most 50 ms (p95) for erasing, and for Undo and Redo of an erase                                                                                                      |
| NFR-15 | Moving          | **Required for F020.** Page of 500 strokes, about 50 selected, under the conditions of the controlled runs in docs/verification.md: at most 75 ms (p95) until the end of a move, its Undo or Redo is presented exactly. Larger pages have no limit |

A frame counts as **drawn** when the browser has produced it, and as **presented** when the browser
reports that the system showed it. Neither is the physical delay of the display. If the frame that
belongs to a stroke cannot be identified, the value is reported as not measured, never as passed.

Script time, rendered frames and the full delay from pen to screen are three
different things. The last one cannot be measured by the app. F003 records a person's
judgement of it, or a 240 fps phone video if available.

Approved exceptions stay as they are: the 1 MB save delay (F001, D13), and the
position index repair and equal-position rebalancing (F002). F003 adds none.

## 6. Hardware compatibility requirements

| ID   | Category                                               | Needed for     |
| ---- | ------------------------------------------------------ | -------------- |
| HW-1 | Mouse                                                  | Path A, waived |
| HW-2 | Touchscreen: phone, tablet or laptop, any brand        | Path A, waived |
| HW-3 | Pen tablet or pen display with pressure, any brand     | Path A, waived |
| HW-4 | Pressure-sensitive active stylus on a touchscreen      | Optional       |
| HW-5 | Wacom pen tablet or pen display                        | Optional       |
| HW-6 | Firefox, Edge or another graphics card with any device | Optional       |
| HW-7 | Safari on an iPad, iPhone or Mac                       | Optional       |

- **One Chromium-based browser is enough** for each mandatory row, Chrome where
  possible. A second one, such as Edge, is extended coverage.
- One device may cover several rows if it meets each of them.
- HW-3 requires working pressure. A device without pressure cannot pass
  it. If the device has pressure but the app does not receive it, the result is
  Fail until the cause is known.
- Missing tilt, hover, eraser end or barrel button is "Unsupported" and does not
  fail a row.
- Another brand never counts as Wacom. A pen tablet never counts as a touchscreen, even if Windows
  lists a touch screen for it. A trackpad never counts as a mouse.
- Without HW-4, nobody has checked a real hand that rests on a touchscreen while a pen writes. The product must
  not claim it.
- Nobody has to buy a device. Borrowed devices count. Missing devices stay
  "Not tested".
- Automated tests never count as hardware results.
- "Supported" is used only for tested combinations. Others are "not tested".

**Correction to revision 1.** It said that Windows reports a built-in touchscreen
and pen digitizer. A closer look on 2026-12-22 does not support that. The only touch
screen and pen that Windows lists belong to the external tablet, and the other
digitizers carry the name of a tablet driver. So:

- **Laptop touchscreen:** none identified.
- **External tablet:** a GAOMON GM116HD V2. The device itself reports this name over USB, although Windows shows
  "Huion Tablet". It is a pen display and is also connected as a second screen.
- **Wacom:** none found. Chrome 159 and Edge 159 are installed. Firefox is not.

## 7. Edge cases

| ID  | Case                                                                            | Expected                                                                                             |
| --- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| E1  | The palm lands before the pen and stays down                                    | Its unfinished action is discarded. The pen draws a full stroke. The page may have scrolled a little |
| E2  | The palm lifts before or after the pen                                          | No change to the stroke                                                                              |
| E3  | The palm touches another page                                                   | No change to the stroke or the current page                                                          |
| E4  | The palm touched and lifted before the pen, stylus-only off                     | The finished mark stays and can be undone. Not preventable                                           |
| E5  | A second pen or a mouse starts during a pen or mouse action                     | Ignored                                                                                              |
| E6  | The tab is hidden during an action                                              | Ends as in FR-10. Input after returning starts a new action                                          |
| E7  | Another window takes focus during a stroke                                      | The stroke continues until lifted. Space is treated as released                                      |
| E8  | The wheel scrolls the page out of view during a stroke                          | What was drawn is saved                                                                              |
| E9  | Another tab changes or deletes the page during an action                        | As in F001. The action ends first, then the conflict or notice appears                               |
| E10 | Storage is full after a stroke                                                  | The existing recovery and message appear                                                             |
| E11 | The screen rotates during a gesture                                             | The gesture continues or ends as in FR-10. The next stroke is aligned                                |
| E12 | The pen reports light, zero, missing or invalid pressure                        | As in FR-4. The line stays visible and has no blob                                                   |
| E13 | Undo is pressed during an action                                                | Ignored for drawing actions, as today. It works while panning, pinching or waiting                   |
| E14 | Zoom is at its limit during a pinch                                             | Zoom stops and panning continues                                                                     |
| E15 | The pen lands on page 2 while a finger draws, erases or pinches on page 1       | Page 1 returns to its state before the touch. The pen draws on page 2                                |
| E16 | A pointer number is reused                                                      | The new contact is judged as new                                                                     |
| E17 | "Capture lost" for an old action arrives after a new one started                | Ignored                                                                                              |
| E18 | An end event never arrives                                                      | Mouse or pen: the next movement without a button ends the action. Touch: see FR-36                   |
| E19 | An editor closes or its tab is switched during an action                        | Ends as in FR-10. Saved writing is in the store before the editor is released                        |
| E20 | Another tab changes the page and then the action is discarded                   | No local change exists, so the page simply shows the other tab's version                             |
| E21 | Many strokes are drawn without a pause                                          | All are saved, in order                                                                              |
| E22 | A selected stroke is moved, undone, redone and moved again                      | Each step restores exactly the earlier coordinates                                                   |
| E23 | A pen stroke starts or ends while text is being composed (IME) in the same note | Neither ends the other's protection. Another tab's change waits until both have ended                |

## 8. Acceptance criteria

"M" refers to the manual scenarios in [design.md](design.md#10-manual-test-procedures).

### 8.1 Software

- **AC-1** Simulated mouse, pen and touch each draw one stroke whose start and end are
  within 1 CSS px of the input. (FR-1, FR-2, FR-7)
- **AC-2** In stylus-only mode, touch creates and changes no strokes. One and two
  fingers scroll. (FR-3, FR-15)
- **AC-3** Every row of the FR-4 table gives its value. Stored strokes look the same
  as before. (FR-4, FR-5)
- **AC-4** With one or two palm contacts that are down before, during or after a pen
  stroke, in both modes, on the same or next page: one complete pen stroke, no mark from
  contacts that were still down, and no page movement after the pen lands. A touch
  stroke that ended before the pen landed stays and can be undone. (FR-6, FR-13, FR-14)
- **AC-5** Still dots and taps are visible with pen, pencil and highlighter, with
  pressure on and off, on screen and in SVG export. (FR-8)
- **AC-6** A tool key during an action affects only the next one. (FR-9)
- **AC-7** Every cell of the FR-10 table gives its result. After every discard, the
  strokes, selection, saved status, stored revision and Undo steps are as before. After
  every ending, Undo works, hovering changes nothing and a pen can start.
  (FR-10, FR-11, FR-12, FR-28)
- **AC-8** A two-finger drag scrolls and a pinch zooms, also across two pages. Neither
  leaves a mark, with or without a third finger. The point between the fingers moves by
  at most 8 px during a pinch away from the limits. With stylus-only off, one finger
  draws. (FR-1, FR-15, FR-16, FR-17)
- **AC-9** The start and end of a stroke land within 1 CSS px of the pointer at document
  zoom 50%, 100%, 150% and 200%, area zoom 50%, 100% and 300%, their combinations up to
  200% × 300%, with and without a pan offset, after scrolling, resizing and rotating, at
  pixel ratios 1, 2 and 3, and after the ratio changes. (FR-19)
- **AC-10** Strokes keep their stored coordinates after zoom and paper changes, and
  after a page leaves and re-enters view. (FR-20, FR-21)
- **AC-11** Every tool, Undo, Redo and dock position works in its regression test. A
  fast eraser removes every stroke it crosses. (FR-22, FR-23, FR-29)
- **AC-12** Backspace, Delete and Escape in a text field or dialog do not affect
  selected strokes, and still work in that field or dialog. (FR-24)
- **AC-13** The toolbar shows the active tool and stylus-only state at 320, 768 and
  1280 px, in every dock position and both themes, with correct accessible states. Its
  position does not change during an action. (FR-25, NFR-8 to NFR-10)
- **AC-14** One Ctrl + wheel step changes page zoom by one step, or only the area
  zoom over a handwriting area. (FR-26)
- **AC-15** Strokes reopen unchanged. Existing documents and backups still load, and
  the schema version stays 5. (FR-27)
- **AC-16** The existing multi-tab handwriting tests pass, and a palm that lifts
  mid-stroke does not end protection. (FR-30)
- **AC-17** NFR-1 to NFR-7 and NFR-12 are measured and met. NFR-13 is recorded.
- **AC-27** For each tool, pressure setting and theme, a page after several finished strokes has the same
  pixels as after a complete redraw. In every frame from the last movement to the finished stroke, the
  stroke is visible once. (FR-38)
- **AC-28** During a pinch the page follows the fingers without a complete redraw per step, and is
  sharp after it. A pen that lands during a pinch draws within 1 CSS px. No extra canvas is created.
  (FR-39, NFR-5)
- **AC-29** After erasing, moving, Undo, Redo or a change from another tab, the page has the same pixels
  as after a complete redraw, with graphics acceleration on. This holds in the first frame that shows
  the change. (FR-40, FR-42)
- **AC-30** Space pans a handwriting area without scrolling the page, ends when it is released or the
  window loses focus, and still types in text fields and works in dialogs. (FR-41)
- **AC-31** The performance test fails if erasing, or its Undo or Redo, takes more than 50 ms
  (p95), or if a move, its Undo or Redo takes more than 75 ms (p95). The part about moving decides F020 only.
  (NFR-14, NFR-15)
- **AC-32** Undo and Redo of a move draw no curves where a picture is stored, and give the same pixels.
  Stored pictures never exceed their limit, are not used after other ink, the size, zoom, theme or pixel
  ratio has changed, and are released on pages out of view and in closed documents. (FR-42)
- **AC-19** README, settings text and documents claim only what was tested. (FR-18,
  FR-32)
- **AC-20** `npm run check`, `npm run build` and the relevant browser specs pass. CI
  passes on the pushed commit, and again on `main` after the merge.
- **AC-21** A pen that lands on another page or area during a touch draw, erase, move, pan
  or pinch leaves the first surface unchanged and draws a complete stroke. Each document's
  protection is released exactly once. (FR-6, FR-14, FR-35)
- **AC-22** Late end, cancel and capture events, late timers and cleanup do not affect a newer
  action, also when it has the same pointer number and surface. An ignored touch never starts an
  action. (FR-35, FR-36)
- **AC-23** When an action is interrupted because its page leaves the view, its tab is
  switched, closed or hidden, or its editor closes, saved writing is in the document store
  before protection is released, and in IndexedDB or the recovery journal afterwards. If
  another tab changed the document meanwhile, the usual conflict appears and both versions
  are kept. When a stroke and text composition overlap, another tab's change is handled only after
  both have ended, in either order. (FR-30, FR-34)
- **AC-24** With stroke data frozen in tests, 200 steps of drawing, erasing, moving, Undo
  and Redo raise no error and restore exactly equal data. Unchanged strokes are shared
  between steps. With data that is **not** frozen, strokes from pages and typed notes contain no
  Vue proxy, can be stored in IndexedDB, backed up and restored, and have the same stored form as
  before. (FR-29, FR-37)
- **AC-25** Hover, right and middle buttons on pages, and barrel contact leave no mark and
  start no action. A click with the main button and pen contact draw a dot. (FR-5, FR-33)
- **AC-26** 20 strokes drawn without a pause are all stored in order. On a handwritten page,
  each Undo removes one. (FR-7, FR-29)

### 8.2 Physical hardware

- **AC-18** For each of HW-1 to HW-3, one person passed every step of the
  [assisted check](../../docs/hardware-check.md) on a physical device with the production build, the result is recorded
  in the hardware matrix, and no blocking defect remains. Failed attempts are recorded too. Automated
  input, also through Windows, never counts. (FR-31) **Not met. Waived by the project owner on 2026-12-29.**

A **blocking** defect loses or changes the user's writing, leaves unintended marks
that the app could prevent, misplaces ink or leaves input stuck. Other defects may
remain only if the user accepts them.

## 9. Completion

| Path                         | Conditions                                                                                                | Result                                                                                                                   |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **A. Complete**              | All of §8.1 except moving in AC-31, all of §8.2                                                           | F003 is checked in `docs/tasks.md`                                                                                       |
| **B. Software complete**     | All of §8.1, with CI green on the exact commit. No known blocking defect. HW-1 to HW-3 may all be pending | May be committed, pushed and merged with your explicit approval. F003 **stays unchecked**, with the pending tests listed |
| **C. Accepted by the owner** | All of §8.1 except moving in AC-31, and explicit acceptance by the project owner without §8.2             | F003 is checked in `docs/tasks.md`, which lists the devices that were not tested                                         |

- **Path C applies since 2026-12-29.**
- Path B can become Path A later by running the pending tests. A defect found then gets
  its own fix and pull request.
- Pending hardware does not block other features. F004, F005 and later features can start.
- **F006 (Smart Pen)** needs the software part of F003 and F005. It does not need physical
  results to start or merge. F006 may claim only devices that F003 has tested.

## 10. Out of scope

- Handwriting recognition and the Smart Pen engine (F005, F006).
- New tools, tilt shading, barrel button actions, partial stroke erasing.
- Changes to how the pencil looks (K14), until it is judged on physical hardware.
- Drawing before the browser reports a position (predicted input).
- WebGL as the default renderer (Q12), another drawing engine, or drawing in a worker.
- Binary stroke encoding (F009) and app-wide performance budgets (F016).
- Cloud services, new dependencies and database migrations.

## 11. Decisions and open questions

Decided by you:

| Topic                                                           | Decision                                                                                   |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Q1 Wacom missing                                                | Optional since revision 7. Another brand never counts as Wacom                             |
| Q3 Two-finger scrolling and pinch                               | Included                                                                                   |
| Q4 Stylus-only button in the toolbar                            | Included                                                                                   |
| Q5 Uneven pencil                                                | Deferred until judged on physical hardware                                                 |
| Q6 Performance targets                                          | Accepted provisionally                                                                     |
| Sharing encoded strokes between Undo steps                      | Accepted, with the immutability rules in FR-37                                             |
| Q7 Four behaviour changes in §4.1                               | Approved                                                                                   |
| Q8 Adding strokes without a full redraw, scaling during a pinch | Approved with the rules in FR-38 and FR-39                                                 |
| Q10 Limit for moves on a computer of changing speed             | 75 ms (p95) stays. The share of a complete redraw is only a diagnostic                     |
| Q11 Memory for pictures and a delay before moved ink is exact   | Up to 8 MB per window is approved, with strict accounting. The delay of 0.4 seconds is not |
| Q9 Target for presented frames                                  | 50 ms (p95), provisional                                                                   |

Still open. It does not block the software work:

| ID  | Question                                                                                                                                                                                                                                                                                                   | Recommendation     | Blocks          |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | --------------- |
| Q12 | Canvas 2D does not draw the exact end of a move within 75 ms reliably. An experimental WebGL renderer does on a quiet computer, and its look and memory are accepted on condition. May it be used by default, with Canvas 2D as the fallback, once Safari, other graphics cards and a real pen are tested? | See design.md §6.5 | Completing F020 |

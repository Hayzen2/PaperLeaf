# Check with a real device

An optional, short check of handwriting with a physical mouse, touchscreen or pen tablet. It takes about five
minutes for each device. A panel at the edge of the window explains every step, chooses the tool, zoom
and page, checks the result and saves it.

It uses the production build and an empty library at an address of its own, so your notes are never opened.
Nothing leaves your computer or your local network.

## Start

Build once with `npm run build`. Then:

| Device                           | Command                           | Then                                                              |
| -------------------------------- | --------------------------------- | ----------------------------------------------------------------- |
| Mouse                            | `npm run hardware-check -- mouse` | Chrome opens by itself. Do not use the trackpad                   |
| Pen tablet or pen display        | `npm run hardware-check -- pen`   | Chrome opens. On a pen display, move the window to its screen     |
| Touchscreen of a phone or tablet | `npm run hardware-check -- touch` | Open the printed address on the device, in the same Wi-Fi network |

- **Pen:** turn on Windows Ink in the tablet program first. Otherwise the browser sees a mouse, and the
  check says so.
- **Phone:** the browser warns about the certificate, because it was made for this check only. Choose
  "Advanced" and continue. The address works only while the command runs. If the page does not open, the
  network may keep devices apart. A hotspot of the phone usually helps.

## What a person does

| Step                                                           | Mouse | Pen | Touch |
| -------------------------------------------------------------- | ----- | --- | ----- |
| Write a word, loops and dots                                   | Yes   | Yes | Yes   |
| Draw three light and three firm lines                          | -     | Yes | -     |
| Leave the page while drawing, hover, use the other button      | Yes   | Yes | -     |
| Draw four lines while the tool changes                         | Yes   | Yes | Yes   |
| Circle some writing and drag it                                | Yes   | Yes | Yes   |
| Rub out a few strokes                                          | Yes   | Yes | Yes   |
| Draw crosses at 200% and at 50%                                | Yes   | Yes | Yes   |
| Scroll with one finger, zoom and drag with two                 | -     | -   | Yes   |
| Turn the device and draw                                       | -     | -   | Yes   |
| Look at the ink after reopening, and draw one line             | Yes   | Yes | Yes   |
| Say what you saw: position, delay, flicker, name of the device | Yes   | Yes | Yes   |

## What is checked by itself

- The browser reports the right kind of device, and changing pressure for a pen.
- Every press left exactly one saved stroke, at most 1.5 px beside the pointer.
- Hovering, other buttons and gestures left no mark.
- Undo and Redo restore exactly the same strokes, and so does loading the app again.

## Results

They are saved in `hardware-results/`, which Git ignores: `result.json` with every attempt, also failed ones,
and a picture of the page after each step. Red circles show where the device reported the ends of the strokes.

A result is a pass only when every step passed, the person saw nothing wrong and confirms having used the
device by hand. If a program controls the browser, the result says "simulated" and never counts. Copy passed
and failed results into the hardware matrix in the
[design of ink input](../specs/003-ink-input-hardware-verification/design.md).

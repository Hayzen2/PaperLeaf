import {
  judgeErasing,
  judgeGesture,
  judgeMoving,
  judgePressure,
  judgeStrayInput,
  judgeTools,
  judgeTurning,
  judgeWriting,
  type DeviceKind,
  type StepRecord,
  type Verdict,
} from './judge'

export interface Step {
  id: string
  title: string
  /** What the person must do. Everything else is done by the panel. */
  instruction: string
  devices: readonly DeviceKind[]
  tool: string
  page: number
  zoom: number
  stylusOnly?: boolean
  /** Undo and Redo are pressed by the panel after the step, and compared. */
  undo?: boolean
  /** The panel changes the tool after every stroke. */
  nextTools?: readonly string[]
  /** The app is loaded again before the step, and the ink compared. */
  reopen?: boolean
  judge: (step: StepRecord) => Verdict
}

const ALL = ['mouse', 'pen', 'touch'] as const

const steps: Step[] = [
  {
    id: 'writing',
    title: 'Writing',
    instruction:
      'Write "minimum" as separate letters, fast. Then draw 3 fast loops, and 3 dots by pressing without moving.',
    devices: ALL,
    tool: 'Pen',
    page: 1,
    zoom: 100,
    judge: (step) => {
      const verdict = judgeWriting(step, 8)
      if (!verdict.measured.dots) {
        verdict.status = 'fail'
        verdict.reasons.push('No dot was found. Press without moving.')
      }
      return verdict
    },
  },
  {
    id: 'pressure',
    title: 'Pressure',
    instruction: 'Draw 3 lines as lightly as you can. Then draw 3 lines pressing firmly.',
    devices: ['pen'],
    tool: 'Pen',
    page: 1,
    zoom: 100,
    judge: judgePressure,
  },
  {
    id: 'stray-mouse',
    title: 'Edges and other buttons',
    instruction:
      'Draw one line that leaves the page and comes back. Move over the page for 2 seconds without pressing. Then drag once with the right button.',
    devices: ['mouse'],
    tool: 'Pen',
    page: 1,
    zoom: 100,
    judge: judgeStrayInput,
  },
  {
    id: 'stray-pen',
    title: 'Edges, hovering and side button',
    instruction:
      'Draw one line that leaves the page and comes back. Hover just above the page for 2 seconds. Then draw while holding the button on the pen, if it has one.',
    devices: ['pen'],
    tool: 'Pen',
    page: 1,
    zoom: 100,
    judge: judgeStrayInput,
  },
  {
    id: 'tools',
    title: 'Drawing tools',
    instruction: 'Draw 4 separate lines. The tool changes by itself after each one.',
    devices: ALL,
    tool: 'Pen',
    nextTools: ['Pencil', 'Highlighter', 'Shape tool'],
    page: 1,
    zoom: 100,
    judge: judgeTools,
  },
  {
    id: 'moving',
    title: 'Moving ink',
    instruction: 'Draw a circle around some of your writing. Then drag it to an empty place.',
    devices: ALL,
    tool: 'Lasso select',
    page: 1,
    zoom: 100,
    undo: true,
    judge: judgeMoving,
  },
  {
    id: 'erasing',
    title: 'Erasing',
    instruction: 'Rub out two or three strokes, one of them with a fast movement.',
    devices: ALL,
    tool: 'Eraser',
    page: 1,
    zoom: 100,
    undo: true,
    judge: judgeErasing,
  },
  {
    id: 'zoomed-in',
    title: 'Writing at 200%',
    instruction: 'Draw 3 small crosses. Watch that the ink appears exactly under the tip.',
    devices: ALL,
    tool: 'Pen',
    page: 1,
    zoom: 200,
    judge: (step) => judgeWriting(step, 6),
  },
  {
    id: 'zoomed-out',
    title: 'Writing at 50%, on page 2',
    instruction:
      'Draw 3 small crosses on page 2. Watch that the ink appears exactly under the tip.',
    devices: ALL,
    tool: 'Pen',
    page: 2,
    zoom: 50,
    judge: (step) => judgeWriting(step, 6),
  },
  {
    id: 'one-finger',
    title: 'Scrolling with one finger',
    instruction: 'Stylus only is on now. Scroll the page up and down with one finger.',
    devices: ['touch'],
    tool: 'Pen',
    page: 1,
    zoom: 100,
    stylusOnly: true,
    judge: (step) => judgeGesture(step, 'scroll'),
  },
  {
    id: 'two-fingers',
    title: 'Two fingers',
    instruction:
      'Zoom in and out with two fingers. Then drag the page up and down with two fingers. Put both down together.',
    devices: ['touch'],
    tool: 'Pen',
    page: 1,
    zoom: 100,
    judge: (step) => judgeGesture(step, 'pinch'),
  },
  {
    id: 'turning',
    title: 'Turning the device',
    instruction: 'Turn the device sideways. Then draw 3 lines.',
    devices: ['touch'],
    tool: 'Pen',
    page: 1,
    zoom: 100,
    judge: judgeTurning,
  },
  {
    id: 'reopened',
    title: 'After reopening',
    instruction:
      'The app was loaded again. Look if all your ink is there. Then draw one more line.',
    devices: ALL,
    tool: 'Pen',
    page: 1,
    zoom: 100,
    reopen: true,
    judge: (step) => judgeWriting(step, 1),
  },
]

export const stepsFor = (device: DeviceKind) =>
  steps.filter((step) => step.devices.includes(device))

import { allStrokes, type DeviceKind, type StoredPages, type Verdict } from './judge'
import {
  chooseTool,
  createRecorder,
  picture,
  storedPages,
  surfaceOf,
  toolbarButton,
  zoomPercent,
} from './recorder'
import { stepsFor, type Step } from './steps'

interface Progress {
  device: DeviceKind
  token: string
  step: number
  results: { id: string; status: Verdict['status'] | 'skipped' }[]
  /** The ink before the app was loaded again, and the step that asked for it. */
  reopening?: { step: number; pages: StoredPages }
}

const KEY = 'hardware-check'
const orientation = () => `${screen.orientation?.angle} ${innerWidth > innerHeight}`
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const style = `
  :host { all: initial }
  section { position: fixed; inset: auto 0 0; z-index: 2147483647; padding: 10px 16px;
    font: 15px/1.4 system-ui, sans-serif; color: #fff; background: #1d2733; user-select: none }
  @media (max-height: 520px) and (orientation: landscape) {
    section { inset: 0 0 0 auto; width: 210px; overflow: auto } }
  h2 { margin: 0; font-size: 15px } p { margin: 4px 0 8px }
  .problem { color: #ffd27a }
  button { min-height: 44px; margin-right: 8px; padding: 0 18px; border: 0; border-radius: 6px;
    font: inherit; background: #44566b; color: #fff } button.main { background: #2f7de1 }
  button:disabled { opacity: .5 }
  label { display: block; margin: 6px 0 } input[type=text] { width: min(420px, 90%); font: inherit;
    padding: 8px; user-select: text }`

function begin(progress: Progress) {
  const host = document.createElement('div')
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML = `<style>${style}</style><section aria-live="polite"></section>`
  const box = root.querySelector('section')!
  document.body.append(host)
  // Typing in the panel must not reach the shortcuts of the app.
  for (const type of ['keydown', 'keyup']) host.addEventListener(type, (e) => e.stopPropagation())

  const steps = stepsFor(progress.device)
  let attempt = 0
  let strokes = 0
  let current: Step | undefined
  const recorder = createRecorder(() => {
    const tool = current?.nextTools?.[strokes++]
    if (tool) void chooseTool(tool)
  })

  const remember = () => sessionStorage.setItem(KEY, JSON.stringify(progress))
  const post = async (body: object) => {
    const response = await fetch('/check-result', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-check-token': progress.token },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error('The computer did not store the result.')
  }

  function show(title: string, text: string, problem = '') {
    box.innerHTML = '<h2></h2><p></p><p class="problem"></p>'
    box.querySelector('h2')!.textContent = title
    box.querySelectorAll('p')[0]!.textContent = text
    box.querySelectorAll('p')[1]!.textContent = problem
  }
  function button(label: string, action: () => void, main = false) {
    const element = document.createElement('button')
    element.textContent = label
    element.className = main ? 'main' : ''
    element.onclick = () => {
      box.querySelectorAll('button').forEach((other) => (other.disabled = true))
      action()
    }
    box.append(element)
  }

  async function prepare(step: Step) {
    for (let tries = 0; !toolbarButton('Pen') && tries < 100; tries++) await wait(100)
    if (!toolbarButton('Pen')) throw new Error('The app did not show the note.')
    if ((toolbarButton('Stylus only')?.ariaPressed === 'true') !== !!step.stylusOnly)
      toolbarButton('Stylus only')?.click()
    toolbarButton('Reset zoom')?.click()
    await wait(100)
    for (let tries = 0; zoomPercent() !== step.zoom && tries < 20; tries++) {
      toolbarButton(zoomPercent() < step.zoom ? 'Zoom in' : 'Zoom out')?.click()
      await wait(30)
    }
    for (let tries = 0; !surfaceOf(step.page) && tries < 20; tries++) {
      document.querySelector('[data-scroll-root]')?.scrollBy(0, 300)
      await wait(100)
    }
    surfaceOf(step.page)?.scrollIntoView({ block: 'start' })
    document.querySelector<HTMLElement>('[aria-label="Clear selection"]')?.click()
    await chooseTool(step.tool)
    await wait(300)
  }

  /** Waits until the saved ink no longer changes. */
  async function settledPages() {
    await wait(900)
    let pages = await storedPages()
    for (let tries = 0; tries < 10; tries++) {
      await wait(500)
      const next = await storedPages()
      if (same(next, pages)) break
      pages = next
    }
    return pages
  }

  async function pressUntil(label: string, wanted: StoredPages, most: number) {
    for (let presses = 0; presses <= most; presses++) {
      if (same(await settledPages(), wanted)) return true
      toolbarButton(label)?.click()
    }
    return false
  }

  async function run() {
    const step = steps[progress.step]
    if (!step) return finish()
    if (step.reopen && progress.reopening?.step !== progress.step) {
      progress.reopening = { step: progress.step, pages: await settledPages() }
      remember()
      location.reload()
      return
    }
    show(`Step ${progress.step + 1} of ${steps.length}: ${step.title}`, 'One moment.')
    attempt = 0
    await ask(step)
  }

  async function ask(step: Step, problem = '') {
    attempt++
    strokes = 0
    current = undefined
    await prepare(step)
    const before = await settledPages()
    const lost = step.reopen && !same(before, progress.reopening!.pages)
    recorder.clear()
    current = step
    const held = orientation()
    show(`Step ${progress.step + 1} of ${steps.length}: ${step.title}`, step.instruction, problem)
    button('Done', () => void check(step, before, held, !!lost).catch(failed), true)
    button('Skip', () => {
      progress.results.push({ id: step.id, status: 'skipped' })
      void post({ step: step.id, attempt, status: 'skipped' }).then(next, failed)
    })
  }

  async function check(step: Step, before: StoredPages, held: string, lost: boolean) {
    current = undefined
    show(step.title, 'Checking.')
    const input = recorder.read()
    const image = picture(step.page, input.contacts)
    const after = await settledPages()
    const verdict = step.judge({
      device: progress.device,
      before,
      after,
      ...input,
      turned: held !== orientation(),
    })
    if (lost) verdict.reasons.push('Some ink changed when the app was loaded again.')
    if (step.undo && verdict.status === 'pass') {
      const most = input.contacts.length + 1
      if (!(await pressUntil('Undo', before, most)))
        verdict.reasons.push('Undo did not bring everything back.')
      else if (!(await pressUntil('Redo', after, most)))
        verdict.reasons.push('Redo did not repeat the change.')
    }
    if (verdict.reasons.length) verdict.status = 'fail'
    verdict.measured.longestFrameMs = input.longestFrame
    verdict.measured.savedStrokes = allStrokes(after).length
    await post({ step: step.id, attempt, ...verdict, contacts: input.contacts, image })
    if (verdict.status !== 'fail') {
      progress.results.push({ id: step.id, status: verdict.status })
      return next()
    }
    show(`${step.title}: not passed`, verdict.reasons.join(' '))
    button('Try again', () => void ask(step, verdict.reasons.join(' ')).catch(failed), true)
    button('Continue anyway', () => {
      progress.results.push({ id: step.id, status: 'fail' })
      next()
    })
  }

  function next() {
    progress.step++
    remember()
    void run().catch(failed)
  }

  function failed(error: Error) {
    show('The check stopped', `${error.message} Reload this page to continue with this step.`)
  }

  function finish() {
    show('Last questions', 'Answer from what you saw. "No" is a useful answer.')
    box.insertAdjacentHTML(
      'beforeend',
      `<label>Name on the device <input type="text" name="model"></label>
       <label><input type="checkbox" name="aligned"> The ink always appeared exactly under the tip</label>
       <label><input type="checkbox" name="delay"> The delay did not disturb me</label>
       <label><input type="checkbox" name="appearance"> Nothing flickered, jumped or disappeared</label>
       <label>Anything wrong or uneven <input type="text" name="remarks"></label>
       <label><input type="checkbox" name="physical"> I did every step by hand with this device</label>`,
    )
    const field = (name: string) => box.querySelector<HTMLInputElement>(`[name=${name}]`)!
    button(
      'Send',
      () => {
        const answers = {
          model: field('model').value.trim(),
          aligned: field('aligned').checked,
          delay: field('delay').checked,
          appearance: field('appearance').checked,
          remarks: field('remarks').value.trim(),
          physical: field('physical').checked,
        }
        const summary = {
          finished: true,
          answers,
          results: progress.results,
          // Set by browsers that a program controls. Such a run is never a hardware result.
          automated: navigator.webdriver,
          browser: navigator.userAgent,
          screen: { width: screen.width, height: screen.height, pixelRatio: devicePixelRatio },
          touchPoints: navigator.maxTouchPoints,
        }
        post(summary).then(() => {
          sessionStorage.removeItem(KEY)
          show('Finished', 'Thank you. You can close this window.')
        }, failed)
      },
      true,
    )
  }

  run().catch(failed)
}

const stored = sessionStorage.getItem(KEY)
if (stored) begin(JSON.parse(stored))

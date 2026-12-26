import { describe, expect, it } from 'vitest'
import { decodeStroke, replaceStrokes, translateStroke } from '@/features/ink/drawing/geometry'
import type { EncodedStroke, InkStroke } from '@/features/ink/types'
import { InkHistory } from '@/features/notebooks/pageStack/inkHistory'
import type { InkPageData } from '@/features/notebooks/pageStack/inkPageContent'

const line = (id: string, y: number): InkStroke => ({
  id,
  color: 'ink',
  width: 2.4,
  tool: 'pen',
  pressure: true,
  points: [0, 1, 2].map((n) => ({ x: n * 10.04, y, pressure: 0.5, timestamp: n * 8 })),
})

/** A page that freezes everything it is given, so a change in place throws. */
function editedPage() {
  const history = new InkHistory()
  let page: InkPageData = { strokes: [], conversions: [] }
  function commit(strokes: EncodedStroke[]) {
    for (const stroke of strokes) Object.freeze(Object.freeze(stroke).p)
    const after = { ...page, strokes: Object.freeze(strokes) as EncodedStroke[] }
    history.push({ pageId: 'p', before: page, after })
    page = after
  }
  return {
    get page() {
      return page
    },
    history,
    draw: (n: number) => commit(replaceStrokes(page.strokes, new Map(), [line(`s${n}`, n)])),
    erase: (id: string) => commit(replaceStrokes(page.strokes, new Map([[id, null]]))),
    move(id: string) {
      const stroke = decodeStroke(page.strokes.find((s) => s.i === id)!)
      commit(replaceStrokes(page.strokes, new Map([[id, translateStroke(stroke, 3, 4)]])))
    },
    undo() {
      const entry = history.undo()
      if (entry) page = entry.before
      return Boolean(entry)
    },
    redo() {
      const entry = history.redo()
      if (entry) page = entry.after
      return Boolean(entry)
    },
  }
}

function work(edited: ReturnType<typeof editedPage>, steps: number) {
  const states: { copy: EncodedStroke[]; list: EncodedStroke[] }[] = []
  const remember = () =>
    states.push({ copy: structuredClone(edited.page.strokes), list: edited.page.strokes })
  remember()
  for (let n = 0; n < steps; n++) {
    const oldest = edited.page.strokes[0]?.i
    if (n % 5 === 3 && oldest) edited.move(oldest)
    else if (n % 5 === 4 && oldest) edited.erase(oldest)
    else edited.draw(n)
    remember()
  }
  return states
}

it('undoes and redoes 200 steps to exactly the earlier states', () => {
  const edited = editedPage()
  const states = work(edited, 200)
  for (let n = 199; n >= 0; n--) {
    expect(edited.undo()).toBe(true)
    expect(edited.page.strokes).toEqual(states[n]!.copy)
  }
  expect(edited.undo()).toBe(false)
  for (let n = 1; n <= 200; n++) {
    expect(edited.redo()).toBe(true)
    expect(edited.page.strokes).toEqual(states[n]!.copy)
  }
  // A stroke has one object for each place it was at, in all steps together.
  const objects = new Set(states.flatMap((state) => state.list))
  const versions = new Set([...objects].map((stroke) => `${stroke.i} ${stroke.p.join()}`))
  expect(objects.size).toBe(versions.size)
})

it('continues with new edits after a partial undo', () => {
  const edited = editedPage()
  const states = work(edited, 20)
  for (let n = 0; n < 5; n++) edited.undo()
  edited.draw(99)
  expect(edited.redo()).toBe(false)
  expect(edited.page.strokes.at(-1)!.i).toBe('s99')
  edited.undo()
  expect(edited.page.strokes).toEqual(states[15]!.copy)
})

it('forgets the oldest step after 200', () => {
  const edited = editedPage()
  const states = work(edited, 201)
  let steps = 0
  while (edited.undo()) steps++
  expect(steps).toBe(200)
  expect(edited.page.strokes).toEqual(states[1]!.copy)
})

describe('a page that was released and loaded again', () => {
  const loadedAgain = (page: InkPageData) => structuredClone(page)

  it('shares its unchanged strokes with the history', () => {
    const edited = editedPage()
    work(edited, 10)
    const strokes = edited.page.strokes
    const shared = edited.history.share('p', loadedAgain(edited.page))
    expect(shared.strokes).toEqual(strokes)
    expect(shared.strokes.every((stroke, n) => stroke === strokes[n])).toBe(true)
  })

  it('shares after Undo has taken back every step', () => {
    const edited = editedPage()
    edited.draw(1)
    edited.draw(2)
    const [first] = edited.page.strokes
    edited.undo()
    expect(edited.history.share('p', loadedAgain(edited.page)).strokes[0]).toBe(first)
    edited.redo()
    edited.erase('s1')
    edited.undo()
    expect(edited.history.share('p', loadedAgain(edited.page)).strokes[0]).toBe(first)
  })

  it('keeps what was stored when a stroke differs', () => {
    const edited = editedPage()
    edited.draw(1)
    edited.draw(2)
    const loaded = loadedAgain(edited.page)
    const other = { ...loaded.strokes[0]!, c: '#123456' }
    const longer = { ...loaded.strokes[1]!, p: [...loaded.strokes[1]!.p, 1, 2, 50, 30] }
    const page = { ...loaded, strokes: [other, longer] }
    expect(edited.history.share('p', page).strokes).toEqual([other, longer])
  })

  it('is returned as it is when the history knows nothing about it', () => {
    const page: InkPageData = { strokes: [], conversions: [] }
    expect(new InkHistory().share('p', page)).toBe(page)
  })
})

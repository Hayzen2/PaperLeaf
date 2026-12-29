import type { Contact, StoredPages } from './judge'

const canvasAt = (target: EventTarget | null) =>
  target instanceof Element ? target.closest<HTMLCanvasElement>('canvas.ink-live') : null

export const surfaceOf = (page: number) =>
  document.querySelector<HTMLCanvasElement>(`canvas.ink-live[aria-label^="Page ${page} with"]`)

export const toolbarButton = (label: string) =>
  document.querySelector<HTMLButtonElement>(
    `[aria-label="Handwriting tools"] button[aria-label="${label}"]`,
  )

export async function chooseTool(label: string) {
  toolbarButton(label)?.click()
  // The shape button also opens a menu, which would block the page and the panel.
  await new Promise((resolve) => setTimeout(resolve, 60))
  document
    .querySelector('[role="menu"]')
    ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
}

export const zoomPercent = () => parseInt(toolbarButton('Reset zoom')?.textContent ?? '100') || 100

/** The width of the A4 pages of this check at their own size, in CSS pixels. */
const PAGE_WIDTH = (210 / 25.4) * 96

const scroller = () => document.querySelector<HTMLElement>('[data-scroll-root]')

/** Only listens. Input always comes from the device, and goes to the app unchanged. */
export function createRecorder(onLift: () => void) {
  let contacts: Contact[] = []
  let open = new Map<number, Contact & { since: number }>()
  let hoverMoves = 0
  let mostFingers = 0
  let scroll = { least: 0, most: 0 }
  let zoom = { least: 100, most: 100 }
  let longestFrame = 0
  let lastFrame = 0

  /** Runs only while something is pressed, to notice frames that were left out. */
  function watchFrames(now: number) {
    if (!open.size) {
      lastFrame = 0
      return
    }
    if (lastFrame) longestFrame = Math.max(longestFrame, now - lastFrame)
    lastFrame = now
    requestAnimationFrame(watchFrames)
  }

  function watchView() {
    const top = scroller()?.scrollTop ?? 0
    scroll = { least: Math.min(scroll.least, top), most: Math.max(scroll.most, top) }
    const percent = zoomPercent()
    zoom = { least: Math.min(zoom.least, percent), most: Math.max(zoom.most, percent) }
  }

  function onDown(event: PointerEvent) {
    const canvas = canvasAt(event.target)
    if (!canvas) return
    const box = canvas.parentElement!.getBoundingClientRect()
    const at: [number, number] = [event.clientX, event.clientY]
    const contact = {
      pointerType: event.pointerType,
      button: event.button,
      buttons: event.buttons,
      page: 'p' + canvas.getAttribute('aria-label')!.match(/\d+/)![0],
      left: box.left,
      top: box.top,
      // Small screens shrink the page to fit, which the zoom shown in the app leaves out.
      zoom: box.width / PAGE_WIDTH,
      start: at,
      lastMove: at,
      end: at,
      pressures: [event.pressure],
      travel: 0,
      cancelled: false,
      durationMs: 0,
      positions: 1,
      since: event.timeStamp,
    }
    contacts.push(contact)
    if (!open.size) requestAnimationFrame(watchFrames)
    open.set(event.pointerId, contact)
    mostFingers = Math.max(mostFingers, open.size)
  }

  function onMove(event: PointerEvent) {
    const contact = open.get(event.pointerId)
    if (!contact) {
      if (canvasAt(event.target) && !event.buttons) hoverMoves++
      return
    }
    const all = event.getCoalescedEvents?.() ?? []
    for (const { clientX, clientY, pressure } of all.length ? all : [event]) {
      contact.lastMove = [clientX, clientY]
      contact.pressures.push(pressure)
      contact.positions++
      contact.travel = Math.max(
        contact.travel,
        Math.hypot(clientX - contact.start[0], clientY - contact.start[1]),
      )
    }
    watchView()
  }

  function onEnd(event: PointerEvent) {
    const contact = open.get(event.pointerId)
    if (!contact) return
    open.delete(event.pointerId)
    contact.end = event.type === 'pointerup' ? [event.clientX, event.clientY] : contact.lastMove
    contact.cancelled = event.type !== 'pointerup'
    contact.durationMs = event.timeStamp - contact.since
    watchView()
    if (!open.size) setTimeout(onLift, 0)
  }

  // Before the app, which may stop an event.
  window.addEventListener('pointerdown', onDown, true)
  window.addEventListener('pointermove', onMove, true)
  window.addEventListener('pointerup', onEnd, true)
  window.addEventListener('pointercancel', onEnd, true)

  return {
    clear() {
      contacts = []
      open = new Map()
      hoverMoves = mostFingers = longestFrame = 0
      const top = scroller()?.scrollTop ?? 0
      scroll = { least: top, most: top }
      const percent = zoomPercent()
      zoom = { least: percent, most: percent }
    },
    read: () => ({
      contacts: contacts.map((contact) => ({ ...contact })),
      hoverMoves,
      mostFingers,
      scrolled: scroll.most - scroll.least,
      zoomChange: zoom.most - zoom.least,
      longestFrame,
    }),
  }
}

export async function storedPages(): Promise<StoredPages> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('paperleaf')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    const rows = await new Promise<{ id: string; content: { content?: InkNode[] } }[]>(
      (resolve, reject) => {
        const read = db.transaction('documents').objectStore('documents').getAll()
        read.onsuccess = () => resolve(read.result)
        read.onerror = () => reject(read.error)
      },
    )
    const pages: StoredPages = {}
    for (const { id, content } of rows) {
      const ink = content.content?.find((node) => node.type === 'inkBlock')
      if (ink) pages[id] = ink.attrs!.strokes
    }
    return pages
  } finally {
    db.close()
  }
}
interface InkNode {
  type: string
  attrs?: { strokes: StoredPages[string] }
}

/** The ink of a page as the app painted it. Red shows the ends that the device reported. */
export function picture(page: number, contacts: Contact[]): string | null {
  const live = surfaceOf(page)
  const base = live?.parentElement?.querySelector<HTMLCanvasElement>('canvas.ink-base')
  if (!base?.width) return null
  const box = live!.parentElement!.getBoundingClientRect()
  const image = document.createElement('canvas')
  const scale = Math.min(1, 1400 / base.width)
  image.width = base.width * scale
  image.height = base.height * scale
  const ctx = image.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, image.width, image.height)
  ctx.drawImage(base, 0, 0, image.width, image.height)
  ctx.strokeStyle = '#d00'
  const pixels = image.width / box.width
  for (const contact of contacts.filter((contact) => contact.page === `p${page}`))
    for (const [x, y] of [contact.start, contact.lastMove]) {
      ctx.beginPath()
      ctx.arc((x - contact.left) * pixels, (y - contact.top) * pixels, 5, 0, 7)
      ctx.stroke()
    }
  const url = image.toDataURL('image/png')
  image.width = image.height = 0
  return url
}

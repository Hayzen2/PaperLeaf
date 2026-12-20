/**
 * Document fonts. System stacks cost nothing; bundled faces are self-hosted
 * (SIL Open Font License) and loaded only when a document or the user selects
 * them, so no font request ever leaves the device.
 */
export type FontId = 'literata' | 'system-serif' | 'system-sans' | 'atkinson' | 'caveat' | 'mono'

export interface FontOption {
  id: FontId
  label: string
  stack: string
  /** Lazy loader for self-hosted faces. */
  load?: () => Promise<unknown>
  note?: string
}

export const fontOptions: readonly FontOption[] = [
  {
    id: 'literata',
    label: 'Literata',
    stack: "'Literata Variable', 'Literata Fallback', Georgia, serif",
    note: 'Book face, default',
  },
  {
    id: 'system-serif',
    label: 'Georgia',
    stack: "Georgia, 'Times New Roman', serif",
  },
  {
    id: 'system-sans',
    label: 'System sans',
    stack: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  },
  {
    id: 'atkinson',
    label: 'Atkinson Hyperlegible',
    stack: "'Atkinson Hyperlegible', system-ui, sans-serif",
    load: () =>
      Promise.all([
        import('@fontsource/atkinson-hyperlegible/400.css'),
        import('@fontsource/atkinson-hyperlegible/700.css'),
        import('@fontsource/atkinson-hyperlegible/400-italic.css'),
      ]),
    note: 'High legibility',
  },
  {
    id: 'caveat',
    label: 'Caveat',
    stack: "'Caveat Variable', 'Segoe Print', cursive",
    load: () => import('@fontsource-variable/caveat/wght.css'),
    note: 'Handwritten',
  },
  {
    id: 'mono',
    label: 'Monospace',
    stack: "ui-monospace, 'Cascadia Code', Menlo, Consolas, monospace",
  },
]

const loaded = new Map<FontId, Promise<void>>()

export function fontById(id: string | null | undefined): FontOption {
  return fontOptions.find((font) => font.id === id) ?? fontOptions[0]!
}

export function fontByStack(stack: string | null | undefined): FontOption | undefined {
  if (!stack) return undefined
  return fontOptions.find((font) => font.stack === stack)
}

/** Ensures a bundled face is loaded; resolves immediately for system stacks. */
export function ensureFont(id: FontId): Promise<void> {
  const font = fontById(id)
  if (!font.load) return Promise.resolve()
  let pending = loaded.get(id)
  if (!pending) {
    pending = font
      .load()
      .then(() => undefined)
      .catch(() => {
        loaded.delete(id)
      })
    loaded.set(id, pending)
  }
  return pending
}

export const fontSizes = [12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 28, 32, 40] as const
export const lineHeights = [1.15, 1.3, 1.5, 1.7, 2] as const

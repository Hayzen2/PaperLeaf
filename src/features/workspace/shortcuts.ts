import { isModKey } from '../../lib/platform'

export interface ShortcutItem {
  label: string
  keys: string[]
}

export const shortcutGroups: { title: string; items: ShortcutItem[] }[] = [
  {
    title: 'Workspace',
    items: [
      { label: 'Command palette', keys: ['Mod+K'] },
      { label: 'Show or hide library', keys: ['Mod+\\'] },
      { label: 'Show or hide outline panel', keys: ['Mod+Alt+O'] },
      { label: 'Distraction-free writing', keys: ['Mod+Shift+F'] },
      { label: 'Full screen', keys: ['F11'] },
      { label: 'New note', keys: ['Mod+Alt+N'] },
      { label: 'Close tab', keys: ['Mod+W'] },
      { label: 'Next / previous tab', keys: ['Ctrl+Tab', 'Ctrl+Shift+Tab'] },
      { label: 'Switch Write / Handwriting', keys: ['Mod+Alt+H'] },
      { label: 'Settings', keys: ['Mod+,'] },
      { label: 'Keyboard shortcuts', keys: ['Mod+/'] },
    ],
  },
  {
    title: 'Editing',
    items: [
      { label: 'Bold / italic / underline', keys: ['Mod+B', 'Mod+I', 'Mod+U'] },
      { label: 'Undo', keys: ['Mod+Z'] },
      { label: 'Redo', keys: ['Mod+Y', 'Mod+Shift+Z'] },
      { label: 'Find / replace', keys: ['Mod+F', 'Mod+H'] },
      { label: 'Heading 1 to 3', keys: ['Mod+Alt+1', 'Mod+Alt+3'] },
      { label: 'Indent / outdent block', keys: ['Mod+]', 'Mod+['] },
      { label: 'Code block', keys: ['Mod+Alt+C'] },
      { label: 'Spelling suggestions', keys: ['Mod+.'] },
      { label: 'Accept / dismiss suggestion', keys: ['Tab', 'Esc'] },
      { label: 'Zoom in / out / reset', keys: ['Mod+=', 'Mod+-', 'Mod+0'] },
    ],
  },
  {
    title: 'Handwriting (when the writing area is focused)',
    items: [
      { label: 'Pen / pencil / highlighter', keys: ['P', 'N', 'H'] },
      { label: 'Eraser / lasso / Smart Pen', keys: ['E', 'L', 'S'] },
      { label: 'Pan', keys: ['Space'] },
    ],
  },
  {
    title: 'Library',
    items: [
      { label: 'Move through items', keys: ['↑', '↓'] },
      { label: 'Expand / collapse', keys: ['→', '←'] },
      { label: 'Open item', keys: ['Enter'] },
      { label: 'Select or deselect item', keys: ['Space'] },
      { label: 'Select a range', keys: ['Shift+Space', 'Shift+↑', 'Shift+↓'] },
      { label: 'Select all shown items', keys: ['Mod+A'] },
      { label: 'Clear selection', keys: ['Esc'] },
      { label: 'Rename', keys: ['F2'] },
      { label: 'Move selected items to Trash', keys: ['Delete'] },
    ],
  },
]

export interface ShortcutHandlers {
  palette(): void
  toggleLibrary(): void
  toggleOutline(): void
  toggleZen(): void
  toggleFullscreen(): void
  newNote(): void
  closeTab(): void
  cycleTab(direction: 1 | -1): void
  toggleMode(): void
  settings(): void
  shortcuts(): void
  zoom(direction: 1 | -1 | 0): void
  escape(): boolean
}

/** Maps a keydown to a workspace command. Returns true when handled. */
export function handleShortcut(event: KeyboardEvent, h: ShortcutHandlers): boolean {
  if (event.key === 'F11') return run(event, h.toggleFullscreen)
  if (event.key === 'Escape') {
    if (h.escape()) {
      event.preventDefault()
      return true
    }
    return false
  }
  if (event.ctrlKey && event.key === 'Tab')
    return run(event, () => h.cycleTab(event.shiftKey ? -1 : 1))
  if (!isModKey(event)) return false
  const key = event.key.toLowerCase()
  const code = event.code
  if (event.altKey) {
    if (code === 'KeyO') return run(event, h.toggleOutline)
    if (code === 'KeyN') return run(event, h.newNote)
    if (code === 'KeyH') return run(event, h.toggleMode)
    return false
  }
  if (event.shiftKey && code === 'KeyF') return run(event, h.toggleZen)
  if (event.shiftKey) return false
  if (key === 'k') return run(event, h.palette)
  if (key === '\\' || code === 'Backslash') return run(event, h.toggleLibrary)
  if (key === 'w') return run(event, h.closeTab)
  if (key === ',') return run(event, h.settings)
  if (key === '/') return run(event, h.shortcuts)
  if (key === '=' || key === '+') return run(event, () => h.zoom(1))
  if (key === '-') return run(event, () => h.zoom(-1))
  if (key === '0') return run(event, () => h.zoom(0))
  return false
}

function run(event: KeyboardEvent, action: () => void): true {
  event.preventDefault()
  event.stopPropagation()
  action()
  return true
}

/**
 * Undo or redo for Mod+Z, Mod+Y and Mod+Shift+Z. Used when focus is outside
 * the text (for example after drawing), where the editor's own keymap
 * does not see the key.
 */
export function undoRedoAction(event: KeyboardEvent): 'undo' | 'redo' | null {
  if (!isModKey(event) || event.altKey) return null
  const key = event.key.toLowerCase()
  if (key === 'z' || event.code === 'KeyZ') return event.shiftKey ? 'redo' : 'undo'
  if ((key === 'y' || event.code === 'KeyY') && !event.shiftKey) return 'redo'
  return null
}

export const isMac =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

/** Human label for a shortcut written with "Mod" for Ctrl/⌘. */
export function shortcutLabel(keys: string): string {
  return keys
    .split('+')
    .map((key) => {
      if (key === 'Mod') return isMac ? '⌘' : 'Ctrl'
      if (key === 'Alt') return isMac ? '⌥' : 'Alt'
      if (key === 'Shift') return isMac ? '⇧' : 'Shift'
      return key.length === 1 ? key.toUpperCase() : key
    })
    .join(isMac ? '' : '+')
}

export function isModKey(event: KeyboardEvent | MouseEvent): boolean {
  return isMac ? event.metaKey : event.ctrlKey
}

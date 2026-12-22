/**
 * Stores preferences that are needed before the first render, such as the theme. Documents
 * never go here.
 */
export function readJson<T extends object>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object'
      ? { ...fallback, ...(parsed as Partial<T>) }
      : fallback
  } catch {
    return fallback
  }
}

export function writeJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

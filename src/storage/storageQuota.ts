/** Best-effort storage estimate; unavailable in some browsers. */
export async function estimateStorage(): Promise<{
  usage: number
  quota: number
  persisted: boolean
} | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null
  try {
    const [estimate, persisted] = await Promise.all([
      navigator.storage.estimate(),
      navigator.storage.persisted?.() ?? Promise.resolve(false),
    ])
    return { usage: estimate.usage ?? 0, quota: estimate.quota ?? 0, persisted }
  } catch {
    return null
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false
  } catch {
    return false
  }
}

import { createId } from '@/lib/id'
export const tabId = createId('tab')

/** Held once other tabs can detect, through Web Locks, that this tab is still open. */
export const tabLock = { held: false }

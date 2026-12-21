import { ref } from 'vue'

/**
 * Database events that need the user's attention, shown by StorageNotice.vue.
 *
 * - `changed-elsewhere`: another tab upgraded or deleted the database. This
 *   tab's code may be older than the data, so it should reload.
 * - `upgrade-blocked`: this tab's upgrade waits for another tab to close its
 *   connection.
 * - `newer-version`: the database was written by a newer Paperleaf than this
 *   tab. Dexie still opens it, but newer fields may be ignored.
 */
export type StorageNotice =
  'reload-needed' | 'older-build-write' | 'changed-elsewhere' | 'upgrade-blocked' | 'newer-version'

export const storageNotice = ref<StorageNotice | null>(null)

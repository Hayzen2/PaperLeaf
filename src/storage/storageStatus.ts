import { ref } from 'vue'

/**
 * `upgrade-blocked` waits for another tab to close its connection. `newer-version` means
 * the data may hold fields this app version ignores.
 */
export type StorageNotice =
  'reload-needed' | 'older-build-write' | 'changed-elsewhere' | 'upgrade-blocked' | 'newer-version'

export const storageNotice = ref<StorageNotice | null>(null)

import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { createId } from '../../lib/id'

export interface Operation {
  id: string
  label: string
  /** 0..1 when measurable, null when indeterminate. */
  progress: number | null
  detail: string
  status: 'running' | 'done' | 'failed' | 'cancelled'
  error?: string
  cancel?: () => void
}

/** Background operations (import, export, backup, restore) with honest progress. */
export const useOperationsStore = defineStore('operations', () => {
  const operations = ref<Operation[]>([])
  const running = computed(() => operations.value.filter((op) => op.status === 'running'))

  function start(label: string, cancel?: () => void): string {
    const id = createId('op')
    operations.value = [
      { id, label, progress: null, detail: '', status: 'running', cancel },
      ...operations.value.filter((op) => op.status === 'running').slice(0, 10),
    ]
    return id
  }

  function update(id: string, changes: Partial<Operation>) {
    operations.value = operations.value.map((op) => (op.id === id ? { ...op, ...changes } : op))
  }

  function finish(id: string, status: Operation['status'], error?: string) {
    update(id, { status, error, progress: status === 'done' ? 1 : null })
    setTimeout(() => {
      operations.value = operations.value.filter((op) => op.id !== id)
    }, 6000)
  }

  function byLabel(prefix: string) {
    return operations.value.find((op) => op.label.startsWith(prefix))
  }

  return { operations, running, start, update, finish, byLabel }
})

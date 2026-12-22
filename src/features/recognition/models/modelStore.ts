import { guardedWrite } from '@/storage/guardedWrite'
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { db } from '@/storage/db'
import { useSettingsStore } from '@/features/settings/settingsStore'
import { isInstallable, modelCatalog, type ModelCandidate } from './modelCatalog'
import { compatibilityOf, deriveModelState, detectCapabilities } from './modelState'
import { recognitionService } from '../recognitionService'
import type { InstalledModelRecord, ModelState } from '../types'

interface DownloadProgress {
  received: number
  /** Null when the server does not report a length: shown as indeterminate. */
  total: number | null
  simulated: boolean
}

const ACTIVE_KEY = 'paperleaf.activeModel'

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const copy = { ...record }
  delete copy[key]
  return copy
}

/**
 * Downloads are refused unless a model is approved with a verified source and hash.
 * Simulation mode, off by default, shows the interface without transferring files.
 */
export const useModelStore = defineStore('models', () => {
  const installed = shallowRef(new Map<string, InstalledModelRecord>())
  const progress = ref<Record<string, DownloadProgress>>({})
  const failures = ref<Record<string, string>>({})
  const loadingId = ref<string | null>(null)
  const activeId = ref<string | null>(readActive())
  const nativeAvailable = ref<boolean | null>(null)
  const nativeEnabled = ref(readActive() === 'native' || readActive() === null)
  const caps = detectCapabilities()
  const controllers = new Map<string, AbortController>()
  const ready = ref(false)

  function readActive(): string | null {
    try {
      return localStorage.getItem(ACTIVE_KEY)
    } catch {
      return null
    }
  }

  function writeActive(id: string | null) {
    try {
      if (id) localStorage.setItem(ACTIVE_KEY, id)
      else localStorage.removeItem(ACTIVE_KEY)
    } catch {
      // Storage may be blocked. The choice then lasts until the page closes.
    }
  }

  async function init() {
    if (ready.value) return
    try {
      const records = await db.models.toArray()
      installed.value = new Map(records.map((record) => [record.id, record]))
    } catch {
      installed.value = new Map()
    }
    if (activeId.value && activeId.value !== 'native' && !installed.value.has(activeId.value)) {
      activeId.value = null
      writeActive(null)
    }
    nativeAvailable.value = await recognitionService.checkNative()
    ready.value = true
  }

  const simulation = computed(() => useSettingsStore().settings.allowSimulation)

  function compatibility(model: ModelCandidate) {
    return compatibilityOf(model, caps)
  }

  function stateOf(model: ModelCandidate): ModelState {
    return deriveModelState(model, {
      installed: installed.value.has(model.id),
      downloading: Boolean(progress.value[model.id]),
      loading: loadingId.value === model.id,
      active: activeId.value === model.id,
      failed: Boolean(failures.value[model.id]),
      compatible: compatibility(model).compatible,
      simulation: simulation.value,
    })
  }

  const storageBytes = computed(() =>
    [...installed.value.values()].reduce((sum, record) => sum + record.bytes, 0),
  )

  async function download(model: ModelCandidate) {
    if (progress.value[model.id]) return
    const simulated = !isInstallable(model)
    if (simulated && !simulation.value) {
      failures.value = { ...failures.value, [model.id]: 'This model is not approved for download.' }
      return
    }
    failures.value = without(failures.value, model.id)
    const controller = new AbortController()
    controllers.set(model.id, controller)
    const total = Math.round(model.sizeMb * 1024 * 1024)
    progress.value = { ...progress.value, [model.id]: { received: 0, total, simulated } }
    try {
      if (!simulated) {
        // Placeholder until a model is approved. A real download must verify the file's
        // SHA-256 before storing it.
        throw new Error('Verified model downloads are not enabled in this build.')
      }
      await simulateTransfer(model.id, total, controller.signal)
      const record: InstalledModelRecord = {
        id: model.id,
        version: 'simulated',
        sha256: 'simulated',
        bytes: 0,
        installedAt: Date.now(),
        simulated: true,
      }
      await guardedWrite([db.models], () => db.models.put(record))
      installed.value = new Map(installed.value).set(model.id, record)
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) {
        failures.value = {
          ...failures.value,
          [model.id]: cause instanceof Error ? cause.message : 'Download failed.',
        }
      }
    } finally {
      controllers.delete(model.id)
      progress.value = without(progress.value, model.id)
    }
  }

  /** Simulated transfer: advances on a timer and is always labelled "Simulated". */
  function simulateTransfer(id: string, total: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const step = Math.max(total / 40, 64 * 1024)
      const timer = setInterval(() => {
        const current = progress.value[id]
        if (!current) return
        const received = Math.min(total, current.received + step)
        progress.value = { ...progress.value, [id]: { ...current, received } }
        if (received >= total) {
          clearInterval(timer)
          resolve()
        }
      }, 120)
      signal.addEventListener(
        'abort',
        () => {
          clearInterval(timer)
          reject(new DOMException('Cancelled', 'AbortError'))
        },
        { once: true },
      )
    })
  }

  function cancel(id: string) {
    controllers.get(id)?.abort()
  }

  function retry(model: ModelCandidate) {
    failures.value = without(failures.value, model.id)
    void download(model)
  }

  async function activate(id: string) {
    if (activeId.value === id) return
    // Release the current session before loading another: one model in memory.
    await recognitionService.release()
    if (id === 'native') {
      activeId.value = 'native'
      nativeEnabled.value = true
      writeActive('native')
      return
    }
    loadingId.value = id
    try {
      await new Promise((resolve) => setTimeout(resolve, 400))
      activeId.value = id
      writeActive(id)
    } finally {
      loadingId.value = null
    }
  }

  async function deactivate() {
    await recognitionService.release()
    activeId.value = null
    nativeEnabled.value = false
    writeActive(null)
  }

  async function remove(id: string) {
    if (activeId.value === id) await deactivate()
    await guardedWrite([db.models], () => db.models.delete(id))
    const next = new Map(installed.value)
    next.delete(id)
    installed.value = next
    failures.value = without(failures.value, id)
  }

  const activeLabel = computed(() => {
    if (activeId.value === 'native') return 'Native recognition'
    return modelCatalog.find((model) => model.id === activeId.value)?.label ?? null
  })

  return {
    installed,
    progress,
    failures,
    loadingId,
    activeId,
    activeLabel,
    nativeAvailable,
    nativeEnabled,
    caps,
    ready,
    simulation,
    storageBytes,
    init,
    compatibility,
    stateOf,
    download,
    cancel,
    retry,
    activate,
    deactivate,
    remove,
  }
})

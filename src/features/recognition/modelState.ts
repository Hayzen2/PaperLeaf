import { isInstallable, type ModelCandidate } from './modelCatalog'
import type { ModelState } from './types'

/** Pure model state derivation used by the model manager; unit tested. */

export interface ModelRuntime {
  installed: boolean
  downloading: boolean
  loading: boolean
  active: boolean
  failed: boolean
  compatible: boolean
  /** Labelled simulation mode lets restricted entries exercise the interface. */
  simulation: boolean
}

export function deriveModelState(model: ModelCandidate, runtime: ModelRuntime): ModelState {
  if (runtime.active) return 'active'
  if (runtime.loading) return 'loading'
  if (runtime.downloading) return 'downloading'
  if (runtime.failed) return 'failed'
  if (runtime.installed) return 'installed'
  if (!runtime.compatible) return 'unavailable'
  if (!isInstallable(model) && !runtime.simulation) return 'license-restricted'
  return 'not-installed'
}

export const modelStateLabels: Record<ModelState, string> = {
  unavailable: 'Not supported on this device',
  'license-restricted': 'Licence restricted',
  'not-installed': 'Not installed',
  downloading: 'Downloading',
  installed: 'Installed',
  loading: 'Loading',
  active: 'Active',
  failed: 'Failed',
}

export interface DeviceCapabilities {
  wasm: boolean
  workers: boolean
  deviceMemoryGb: number | null
}

export function detectCapabilities(): DeviceCapabilities {
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  return {
    wasm: typeof WebAssembly === 'object',
    workers: typeof Worker === 'function',
    deviceMemoryGb: typeof memory === 'number' ? memory : null,
  }
}

export function compatibilityOf(
  model: ModelCandidate,
  caps: DeviceCapabilities,
): { compatible: boolean; note: string } {
  if (!caps.wasm) return { compatible: false, note: 'Requires WebAssembly.' }
  if (!caps.workers) return { compatible: false, note: 'Requires Web Workers.' }
  if (caps.deviceMemoryGb !== null && caps.deviceMemoryGb < model.minDeviceMemoryGb) {
    return {
      compatible: false,
      note: `Suggested for devices reporting ${model.minDeviceMemoryGb} GB memory or more.`,
    }
  }
  return {
    compatible: true,
    note:
      caps.deviceMemoryGb === null
        ? 'Compatible; device memory not reported by this browser.'
        : 'Compatible with this device.',
  }
}

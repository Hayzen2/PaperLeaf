<script setup lang="ts">
import { computed, onMounted } from 'vue'
import {
  AlertTriangle,
  Check,
  CircleSlash,
  Download,
  Loader2,
  Lock,
  Power,
  RotateCw,
  Trash2,
  X,
  Cpu,
} from '@lucide/vue'
import { Progress } from '@/components/ui/progress'
import { Switch } from '@/components/ui/switch'
import { formatBytes, formatMegabytes } from '@/lib/format'
import { useSettingsStore } from '@/features/settings/settingsStore'
import { modelCatalog, type ModelCandidate } from './modelCatalog'
import { modelStateLabels } from './modelState'
import { useModelStore } from './modelStore'
import type { ModelState } from '../types'

const models = useModelStore()
const settings = useSettingsStore()

onMounted(() => void models.init())

const nativeState = computed<ModelState>(() => {
  if (models.nativeAvailable === null) return 'loading'
  if (!models.nativeAvailable) return 'unavailable'
  return models.activeId === 'native' || (models.activeId === null && models.nativeEnabled)
    ? 'active'
    : 'installed'
})

function percent(model: ModelCandidate): number | null {
  const p = models.progress[model.id]
  if (!p || !p.total) return null
  return Math.round((p.received / p.total) * 100)
}

const stateTone: Record<ModelState, string> = {
  unavailable: 'muted',
  'license-restricted': 'warning',
  'not-installed': 'muted',
  downloading: 'primary',
  installed: 'success',
  loading: 'primary',
  active: 'primary',
  failed: 'error',
}
</script>

<template>
  <div class="space-y-4">
    <div class="notice">
      <Lock class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div>
        <p class="font-medium">Recognition runs on this device</p>
        <p class="text-muted-foreground">
          Models are never downloaded automatically. Only models with an approved licence, verified
          source and checksum can be installed, and only one model is loaded into memory at a time.
          None of the current candidates is approved for distribution yet.
        </p>
      </div>
    </div>

    <ul class="model-list" role="list">
      <li class="model-row">
        <div class="model-main">
          <div class="flex flex-wrap items-center gap-2">
            <Cpu class="size-4 text-muted-foreground" aria-hidden="true" />
            <h3 class="text-sm font-semibold">Native recognition</h3>
            <span class="state-chip" :data-tone="stateTone[nativeState]">
              <Loader2
                v-if="nativeState === 'loading'"
                class="size-3 animate-spin"
                aria-hidden="true"
              />
              {{
                nativeState === 'loading'
                  ? 'Checking…'
                  : nativeState === 'installed'
                    ? 'Available'
                    : modelStateLabels[nativeState]
              }}
            </span>
          </div>
          <dl class="model-facts">
            <div>
              <dt>Download</dt>
              <dd>None, built into the platform</dd>
            </div>
            <div>
              <dt>Error rate</dt>
              <dd>Device dependent</dd>
            </div>
            <div>
              <dt>Compatibility</dt>
              <dd>
                {{
                  nativeState === 'unavailable'
                    ? 'Not offered by this browser.'
                    : 'Uses the platform recognizer.'
                }}
              </dd>
            </div>
            <div>
              <dt>Licence</dt>
              <dd>Provided by the browser or OS</dd>
            </div>
            <div>
              <dt>Storage</dt>
              <dd>0 B</dd>
            </div>
          </dl>
          <p v-if="nativeState === 'unavailable'" class="model-note">
            This browser does not offer on-device English handwriting recognition.
          </p>
        </div>
        <div class="model-actions">
          <button
            v-if="nativeState === 'installed'"
            type="button"
            class="btn-quiet h-8 px-3"
            @click="models.activate('native')"
          >
            <Power class="size-3.5" aria-hidden="true" /> Use
          </button>
          <button
            v-else-if="nativeState === 'active'"
            type="button"
            class="btn-quiet h-8 px-3"
            @click="models.deactivate()"
          >
            Turn off
          </button>
        </div>
      </li>

      <li v-for="model in modelCatalog" :key="model.id" class="model-row">
        <div class="model-main">
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="text-sm font-semibold">{{ model.label }}</h3>
            <span class="state-chip" :data-tone="stateTone[models.stateOf(model)]">
              <Lock
                v-if="models.stateOf(model) === 'license-restricted'"
                class="size-3"
                aria-hidden="true"
              />
              <CircleSlash
                v-else-if="models.stateOf(model) === 'unavailable'"
                class="size-3"
                aria-hidden="true"
              />
              <Check
                v-else-if="
                  models.stateOf(model) === 'installed' || models.stateOf(model) === 'active'
                "
                class="size-3"
                aria-hidden="true"
              />
              <AlertTriangle
                v-else-if="models.stateOf(model) === 'failed'"
                class="size-3"
                aria-hidden="true"
              />
              <Loader2
                v-else-if="models.stateOf(model) === 'loading'"
                class="size-3 animate-spin"
                aria-hidden="true"
              />
              {{ modelStateLabels[models.stateOf(model)] }}
            </span>
            <span
              v-if="models.installed.get(model.id)?.simulated"
              class="state-chip"
              data-tone="warning"
              >Simulated</span
            >
          </div>
          <p class="text-2xs text-muted-foreground">{{ model.architecture }}</p>
          <dl class="model-facts">
            <div>
              <dt>Download</dt>
              <dd class="tabular-nums">≈ {{ formatMegabytes(model.sizeMb) }}</dd>
            </div>
            <div>
              <dt>Reported CER</dt>
              <dd class="tabular-nums">
                {{ model.reportedCer.toFixed(2) }}%<span class="text-muted-foreground">
                  ·
                  {{
                    model.benchmark === 'original-model'
                      ? 'original model, not this export'
                      : 'quantized model'
                  }}</span
                >
              </dd>
            </div>
            <div>
              <dt>Compatibility</dt>
              <dd>{{ models.compatibility(model).note }}</dd>
            </div>
            <div>
              <dt>Licence</dt>
              <dd>{{ model.licenseNote }}</dd>
            </div>
            <div>
              <dt>Storage</dt>
              <dd class="tabular-nums">
                {{
                  models.installed.has(model.id)
                    ? formatBytes(models.installed.get(model.id)!.bytes)
                    : 'Not installed'
                }}
              </dd>
            </div>
          </dl>
          <div v-if="models.progress[model.id]" class="mt-2 space-y-1">
            <Progress
              :model-value="percent(model)"
              class="h-1.5"
              :aria-label="`${model.label} download progress`"
            />
            <p class="text-2xs tabular-nums text-muted-foreground">
              <template v-if="models.progress[model.id]!.simulated"
                >Simulated transfer, no file is downloaded ·
              </template>
              {{ formatBytes(models.progress[model.id]!.received) }}
              <template v-if="models.progress[model.id]!.total">
                of {{ formatBytes(models.progress[model.id]!.total!) }} ·
                {{ percent(model) }}%</template
              >
            </p>
          </div>
          <p v-if="models.failures[model.id]" class="model-error">
            <AlertTriangle class="size-3.5 shrink-0" aria-hidden="true" />
            {{ models.failures[model.id] }}
          </p>
        </div>
        <div class="model-actions">
          <template v-if="models.stateOf(model) === 'not-installed'">
            <button type="button" class="btn-quiet h-8 px-3" @click="models.download(model)">
              <Download class="size-3.5" aria-hidden="true" />
              {{ models.simulation ? 'Simulate download' : 'Download' }}
            </button>
          </template>
          <button
            v-else-if="models.stateOf(model) === 'license-restricted'"
            type="button"
            class="btn-quiet h-8 px-3"
            disabled
            :title="model.licenseNote"
          >
            <Lock class="size-3.5" aria-hidden="true" /> Not available
          </button>
          <button
            v-else-if="models.stateOf(model) === 'downloading'"
            type="button"
            class="btn-quiet h-8 px-3"
            @click="models.cancel(model.id)"
          >
            <X class="size-3.5" aria-hidden="true" /> Cancel
          </button>
          <button
            v-else-if="models.stateOf(model) === 'failed'"
            type="button"
            class="btn-quiet h-8 px-3"
            @click="models.retry(model)"
          >
            <RotateCw class="size-3.5" aria-hidden="true" /> Retry
          </button>
          <template v-else-if="models.stateOf(model) === 'installed'">
            <button type="button" class="btn-quiet h-8 px-3" @click="models.activate(model.id)">
              <Power class="size-3.5" aria-hidden="true" />
              {{ models.activeId ? 'Switch to this' : 'Activate' }}
            </button>
            <button
              type="button"
              class="icon-danger"
              :aria-label="`Delete ${model.label}`"
              @click="models.remove(model.id)"
            >
              <Trash2 class="size-3.5" aria-hidden="true" />
            </button>
          </template>
          <template v-else-if="models.stateOf(model) === 'active'">
            <button type="button" class="btn-quiet h-8 px-3" @click="models.deactivate()">
              Unload
            </button>
            <button
              type="button"
              class="icon-danger"
              :aria-label="`Delete ${model.label}`"
              @click="models.remove(model.id)"
            >
              <Trash2 class="size-3.5" aria-hidden="true" />
            </button>
          </template>
        </div>
      </li>
    </ul>

    <p class="text-2xs text-muted-foreground">
      Model storage on this device: {{ formatBytes(models.storageBytes) }}. Sizes are download sizes
      and exclude runtime files; they are not memory use.
    </p>

    <div class="simulation">
      <div class="min-w-0">
        <p class="text-sm font-medium">Interface preview mode</p>
        <p class="text-xs text-muted-foreground">
          For evaluating the interface only. Simulates model states without transferring files, and
          lets Smart Pen return clearly labelled sample text when no real engine exists. It never
          reads your handwriting.
        </p>
      </div>
      <Switch v-model="settings.settings.allowSimulation" aria-label="Interface preview mode" />
    </div>
  </div>
</template>

<style scoped>
.notice {
  display: flex;
  gap: 0.625rem;
  padding: 0.75rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--background);
  font-size: 0.75rem;
}
.model-list {
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
.model-row {
  display: flex;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.875rem;
  border-bottom: 1px solid var(--border);
}
.model-row:last-child {
  border-bottom: 0;
}
.model-main {
  min-width: 0;
  flex: 1;
}
.model-facts {
  /* The same list layout for every model keeps each label next to its value. */
  display: grid;
  grid-template-columns: 7.5rem minmax(0, 1fr);
  gap: 0.25rem 0.75rem;
  margin-top: 0.5rem;
  font-size: 0.75rem;
}
.model-facts > div {
  display: contents;
}
.model-facts dt {
  font-size: 0.75rem;
  color: var(--muted-foreground);
}
.model-note {
  margin-top: 0.5rem;
  font-size: 0.75rem;
  color: var(--muted-foreground);
}
.model-error {
  display: flex;
  gap: 0.375rem;
  margin-top: 0.5rem;
  font-size: 0.75rem;
  color: var(--destructive);
}
.model-actions {
  display: flex;
  flex: none;
  align-items: flex-start;
  gap: 0.25rem;
}
.state-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  height: 1.25rem;
  padding: 0 0.4rem;
  border: 1px solid currentColor;
  border-radius: 3px;
  font-size: 0.6875rem;
  font-weight: 500;
}
.state-chip[data-tone='muted'] {
  color: var(--muted-foreground);
}
.state-chip[data-tone='warning'] {
  color: var(--warning);
}
.state-chip[data-tone='success'] {
  color: var(--success);
}
.state-chip[data-tone='primary'] {
  color: var(--primary);
}
.state-chip[data-tone='error'] {
  color: var(--destructive);
}
.icon-danger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  border-radius: var(--radius);
  color: var(--destructive);
}
.icon-danger:hover {
  background: var(--hover);
}
.simulation {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.75rem;
  border: 1px dashed var(--border-strong);
  border-radius: var(--radius);
}
@media (max-width: 560px) {
  .model-row {
    flex-direction: column;
  }
}
</style>

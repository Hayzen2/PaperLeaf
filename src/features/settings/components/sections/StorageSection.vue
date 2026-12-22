<script setup lang="ts">
import { countCollisions, type CollisionMode } from '@/features/export/backup/mergeBackup'
import { announce, notifySaved } from '@/features/documents/coordination/messages'
import { computed, onMounted, ref, shallowRef } from 'vue'
import { AlertTriangle, Download, HardDrive, RotateCcw, ShieldCheck, Upload, X } from '@lucide/vue'
import { toast } from 'vue-sonner'
import { Progress } from '@/components/ui/progress'
import { formatBytes, formatDateTime } from '@/lib/format'
import { estimateStorage, requestPersistentStorage } from '@/storage/storageQuota'
import { type BackupFile, createBackup, parseBackup } from '@/features/export/backup/backupFile'
import { downloadBlob } from '@/features/export/download'
import { restoreBackup } from '@/features/export/backup/restoreBackup'
import { useOperationsStore } from '@/features/export/operationsStore'
import { useDocumentStore } from '@/features/documents/documentStore'
import RecoveryBanner from '@/features/workspace/components/RecoveryBanner.vue'
import SettingRow from '../SettingRow.vue'

const operations = useOperationsStore()
const documents = useDocumentStore()
const collisions = ref(0)
const choice = ref<CollisionMode>('keep-both')

const estimate = ref<{ usage: number; quota: number; persisted: boolean } | null>(null)
const estimating = ref(true)
const pendingRestore = shallowRef<{ file: string; backup: BackupFile } | null>(null)
const restoreMode = ref<'merge' | 'replace'>('merge')
const fileInput = ref<HTMLInputElement>()
const backupOp = computed(() => operations.operations.find((op) => op.label === 'Backup'))
const restoreOp = computed(() => operations.operations.find((op) => op.label === 'Restore'))
const usagePercent = computed(() =>
  estimate.value && estimate.value.quota
    ? Math.min(100, (estimate.value.usage / estimate.value.quota) * 100)
    : null,
)

async function refresh() {
  estimating.value = true
  estimate.value = await estimateStorage()
  estimating.value = false
}
onMounted(refresh)

async function persist() {
  const granted = await requestPersistentStorage()
  if (granted)
    toast.success('Storage marked as persistent', {
      description: 'The browser will avoid evicting Paperleaf data.',
    })
  else
    toast('The browser did not grant persistent storage', {
      description: 'Keep regular backups instead.',
    })
  await refresh()
}

async function backup() {
  const controller = new AbortController()
  const id = operations.start('Backup', () => controller.abort())
  try {
    await documents.flushAll()
    const blob = await createBackup((done, total, detail) => {
      operations.update(id, { progress: done / total, detail: detail ?? '' })
    }, controller.signal)
    const stamp = new Date().toISOString().slice(0, 10)
    downloadBlob(blob, `paperleaf-backup-${stamp}.json`)
    operations.finish(id, 'done')
    toast.success('Backup downloaded', {
      description: `${formatBytes(blob.size)} · keep it somewhere safe.`,
    })
  } catch (cause) {
    const cancelled = cause instanceof DOMException && cause.name === 'AbortError'
    operations.finish(
      id,
      cancelled ? 'cancelled' : 'failed',
      cancelled ? undefined : 'Backup failed.',
    )
    if (!cancelled)
      toast.error('Backup failed', { description: 'Browser storage could not be read.' })
  }
}

async function chooseRestore(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  ;(event.target as HTMLInputElement).value = ''
  if (!file) return
  try {
    const backup = parseBackup(await file.text())
    collisions.value = await countCollisions(backup)
    choice.value = 'keep-both'
    restoreMode.value = 'merge'
    pendingRestore.value = { file: file.name, backup }
  } catch (cause) {
    toast.error('Cannot restore this file', {
      description: cause instanceof Error ? cause.message : undefined,
    })
  }
}

async function restore() {
  const pending = pendingRestore.value
  if (!pending) return
  if (
    restoreMode.value === 'replace' &&
    !window.confirm(
      'Replace everything in this browser with the backup? Current documents will be deleted.',
    )
  ) {
    return
  }
  const controller = new AbortController()
  const id = operations.start('Restore', () => controller.abort())
  try {
    await documents.flushAll()
    documents.journalPending()
    const result = await restoreBackup(
      pending.backup,
      restoreMode.value,
      (done, total, detail) => {
        operations.update(id, { progress: done / total, detail: detail ?? '' })
      },
      controller.signal,
      choice.value,
    )
    pendingRestore.value = null
    if (result.generation) {
      announce({ type: 'library-replaced' })
      documents.reloadNeeded()
      window.location.reload()
      return
    }
    announce({ type: 'items-changed', ids: result.items })
    for (const doc of result.saved) if (doc.rev) notifySaved(doc.id, doc.rev)
    documents.interactions.revalidate()
    operations.finish(id, 'done')
    toast.success('Backup restored')
  } catch (cause) {
    const cancelled = cause instanceof DOMException && cause.name === 'AbortError'
    operations.finish(id, cancelled ? 'cancelled' : 'failed')
    if (!cancelled) toast.error('Restore failed', { description: 'No changes were made.' })
  }
}
</script>

<template>
  <div>
    <div class="limits">
      <AlertTriangle class="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
      <div class="space-y-1">
        <p class="font-medium">Your documents live only in this browser</p>
        <p class="text-muted-foreground">
          They are not synced anywhere. Clearing browsing data, using private windows, uninstalling
          the browser or running out of disk space can delete them, and other browsers on this
          device cannot see them. Download a backup regularly.
        </p>
      </div>
    </div>

    <SettingRow
      label="Storage used"
      :description="
        estimate
          ? `${formatBytes(estimate.usage)} of about ${formatBytes(estimate.quota)} available to this site`
          : estimating
            ? 'Measuring…'
            : 'This browser does not report storage usage.'
      "
      stacked
    >
      <Progress
        v-if="usagePercent !== null"
        :model-value="usagePercent"
        class="h-1.5"
        aria-label="Storage used"
      />
      <div
        v-else-if="estimating"
        class="h-1.5 w-full animate-pulse rounded-full bg-hover"
        aria-hidden="true"
      />
    </SettingRow>

    <SettingRow
      label="Persistent storage"
      :description="
        estimate?.persisted
          ? 'Granted. The browser should not evict Paperleaf data automatically.'
          : 'Ask the browser to protect Paperleaf data from automatic eviction when space is low.'
      "
    >
      <span
        v-if="estimate?.persisted"
        class="inline-flex items-center gap-1.5 text-xs text-success"
      >
        <ShieldCheck class="size-4" aria-hidden="true" /> Granted
      </span>
      <button v-else type="button" class="btn-quiet h-8 px-3" @click="persist">
        <HardDrive class="size-3.5" aria-hidden="true" /> Request
      </button>
    </SettingRow>

    <SettingRow
      label="Back up library"
      description="Downloads every document, folder, tag and saved version as one file."
      stacked
    >
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="btn-primary h-8 px-3"
          :disabled="backupOp?.status === 'running'"
          @click="backup"
        >
          <Download class="size-3.5" aria-hidden="true" /> Download backup
        </button>
        <template v-if="backupOp?.status === 'running'">
          <Progress
            :model-value="backupOp.progress === null ? null : backupOp.progress * 100"
            class="h-1.5 w-40"
            aria-label="Backup progress"
          />
          <span class="text-2xs tabular-nums text-muted-foreground">
            {{
              backupOp.progress === null
                ? backupOp.detail
                : `${Math.round(backupOp.progress * 100)}%`
            }}
          </span>
          <button type="button" class="btn-quiet h-7 px-2" @click="backupOp.cancel?.()">
            <X class="size-3.5" /> Cancel
          </button>
        </template>
      </div>
    </SettingRow>

    <SettingRow
      label="Restore from backup"
      description="Merge a backup into this library, or replace everything with it."
      stacked
    >
      <div class="space-y-2">
        <button
          type="button"
          class="btn-quiet h-8 px-3"
          :disabled="restoreOp?.status === 'running'"
          @click="fileInput?.click()"
        >
          <Upload class="size-3.5" aria-hidden="true" /> Choose backup file
        </button>
        <input
          ref="fileInput"
          type="file"
          accept="application/json,.json"
          class="hidden"
          tabindex="-1"
          aria-hidden="true"
          @change="chooseRestore"
        />
        <div v-if="pendingRestore" class="restore-box">
          <p class="text-xs">
            <span class="font-medium">{{ pendingRestore.file }}</span> · created
            {{ formatDateTime(pendingRestore.backup.createdAt) }} ·
            {{ pendingRestore.backup.items.length }} items
          </p>
          <div
            class="mt-2 flex flex-wrap gap-3 text-xs"
            role="radiogroup"
            aria-label="Restore mode"
          >
            <label class="inline-flex items-center gap-1.5">
              <input
                v-model="restoreMode"
                type="radio"
                value="merge"
                class="accent-[var(--primary)]"
              />
              Merge (keep current documents)
            </label>
            <label class="inline-flex items-center gap-1.5">
              <input
                v-model="restoreMode"
                type="radio"
                value="replace"
                class="accent-[var(--primary)]"
              />
              Replace everything
            </label>
          </div>
          <fieldset
            v-if="restoreMode === 'merge' && collisions"
            class="flex flex-wrap gap-3 text-xs"
          >
            <legend>
              {{ collisions }} documents in the backup already exist with different content.
            </legend>
            <label
              ><input v-model="choice" type="radio" value="keep-both" /> Keep both (add
              copies)</label
            >
            <label
              ><input v-model="choice" type="radio" value="replace" /> Replace existing documents
              (current versions stay in History)</label
            >
          </fieldset>
          <div class="mt-2 flex items-center gap-2">
            <button
              type="button"
              class="btn-primary h-8 px-3"
              :disabled="restoreOp?.status === 'running'"
              @click="restore"
            >
              <RotateCcw class="size-3.5" aria-hidden="true" /> Restore
            </button>
            <button type="button" class="btn-quiet h-8 px-3" @click="pendingRestore = null">
              Cancel
            </button>
          </div>
        </div>
        <div v-if="restoreOp?.status === 'running'" class="flex items-center gap-2">
          <Progress
            :model-value="restoreOp.progress === null ? null : restoreOp.progress * 100"
            class="h-1.5 w-48"
            aria-label="Restore progress"
          />
          <span class="text-2xs tabular-nums text-muted-foreground">{{ restoreOp.detail }}</span>
        </div>
      </div>
    </SettingRow>

    <SettingRow
      label="Unsaved document recovery"
      :description="
        documents.recoverable.length
          ? 'These edits were not saved before the page closed.'
          : 'If the page closes before a save finishes, the edits can be recovered here.'
      "
      stacked
    >
      <RecoveryBanner v-if="documents.recoverable.length" />
      <p v-else class="text-xs text-muted-foreground">Nothing to recover.</p>
    </SettingRow>
  </div>
</template>

<style scoped>
.limits {
  display: flex;
  gap: 0.625rem;
  margin-bottom: 0.5rem;
  padding: 0.75rem;
  border: 1px solid color-mix(in srgb, var(--warning) 40%, var(--border));
  border-radius: var(--radius);
  font-size: 0.75rem;
}
.restore-box {
  padding: 0.625rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
</style>

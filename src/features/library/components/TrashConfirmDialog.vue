<script setup lang="ts">
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { shallowRef, watch } from 'vue'
import { buttonVariants } from '@/components/ui/button'
import { useBulkStore, type ConfirmRequest } from '../bulk/bulkStore'

const bulk = useBulkStore()
// The last question, kept while the dialog animates closed so its text does not vanish.
const shown = shallowRef<ConfirmRequest | null>(null)
watch(
  () => bulk.confirmRequest,
  (request) => request && (shown.value = request),
)

// Closing the dialog in any way other than the confirm button (Escape,
// Cancel) counts as "no", so the waiting Trash operation always settles.
function onOpen(open: boolean) {
  if (!open) bulk.confirmRequest?.answer(false)
}
// A plain button, not the dialog's own action button: that one closes the
// dialog (answering "no") before its click handler could answer "yes".
function confirm() {
  bulk.confirmRequest?.answer(true)
}
</script>

<template>
  <AlertDialog :open="!!bulk.confirmRequest" @update:open="onOpen">
    <AlertDialogContent v-if="shown">
      <AlertDialogHeader>
        <AlertDialogTitle>{{ shown.title }}</AlertDialogTitle>
        <AlertDialogDescription>{{ shown.description }}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <button type="button" :class="buttonVariants({ variant: 'destructive' })" @click="confirm">
          {{ shown.confirmLabel }}
        </button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>

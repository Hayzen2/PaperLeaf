import { toast } from 'vue-sonner'
import { useDocumentStore } from '@/features/documents/documentStore'
import { useSettingsStore } from '@/features/settings/settingsStore'
import { exportEpub, exportMarkdown, exportPdf } from './exportService'
import type { ExportTarget } from './collectDocuments'
import { useOperationsStore } from './operationsStore'

export type ExportFormat = 'markdown' | 'pdf' | 'epub'

/** Runs an export with determinate progress in the operations store. */
export function useExport() {
  const operations = useOperationsStore()
  const documents = useDocumentStore()
  const settings = useSettingsStore()

  return async function run(format: ExportFormat, itemId: ExportTarget) {
    await documents.flushAll()
    if (format === 'pdf') {
      try {
        await exportPdf(itemId, settings.settings.defaultPage, settings.settings.exportGuidelines)
      } catch (cause) {
        toast.error('Export failed', {
          description: cause instanceof Error ? cause.message : undefined,
        })
      }
      return
    }
    const id = operations.start(`Export ${format}`)
    try {
      const progress = (done: number, total: number, detail?: string) =>
        operations.update(id, { progress: done / total, detail: detail ?? '' })
      const { defaultPage, exportGuidelines } = settings.settings
      if (format === 'markdown') {
        const result = await exportMarkdown(itemId, progress, defaultPage, exportGuidelines)
        operations.finish(id, 'done')
        // Markdown cannot hold handwriting: say where it went instead of dropping it.
        if (result.images) {
          toast.success('Markdown downloaded as a .zip', {
            description: `${result.images} handwriting ${result.images === 1 ? 'image is' : 'images are'} in its handwriting folder, linked from the text.`,
          })
        } else toast.success('Markdown downloaded')
        return
      }
      await exportEpub(itemId, progress, exportGuidelines, defaultPage)
      operations.finish(id, 'done')
      toast.success('EPUB downloaded')
    } catch (cause) {
      operations.finish(id, 'failed')
      toast.error('Export failed', {
        description: cause instanceof Error ? cause.message : undefined,
      })
    }
  }
}

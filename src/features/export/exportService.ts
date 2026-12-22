import { guardedWrite } from '../../storage/guardedWrite'
import { newDatabaseMeta } from '../../storage/db'
import { withFreshRevision } from '../documents/revision'
import { mergeBackup, type CollisionMode } from './mergeBackup'
import type { JSONContent } from '@tiptap/core'
import { db } from '../../storage/db'
import type { DocumentRecord, DocumentVersion } from '../documents/types'
import {
  isDocumentKind,
  isManuscript,
  withoutLocalFields,
  writingOf,
  type LegacyLibraryItem,
  type LibraryItem,
  type ManuscriptOptions,
} from '../library/types'
import { upgradeLegacyItems } from '../library/migrate'
import { indexItems, repairOrders } from '../library/tree'
import { normalizePageSettings, type PageSettings } from '../paper/paper'
import { defaultManuscript, type PaperLayer } from '../notebooks/notebooks'
import { inkBlockSvg } from '../ink/svg'
import { buildEpub, type EpubChapter } from './epub'
import { escapeHtml, toHtml } from './html'
import { buildPrintHtml, inkPageExport } from './print'
import { fromMarkdown, toMarkdown } from './markdown'
import { createZip } from './zip'
import { createId } from '../../lib/id'

export type Progress = (done: number, total: number, detail?: string) => void

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function safeFilename(name: string): string {
  return (
    name
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Untitled'
  ).slice(0, 80)
}

const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

interface ExportDoc {
  item: LibraryItem
  record: DocumentRecord
  /** Paper layers above a handwritten page: notebook, then document defaults. */
  layers: PaperLayer[]
  /** A handwritten note or chapter: pages, no text of its own. */
  handwritten: boolean
}

/** One item id, or several selected in the library (exported in the given order). */
export type ExportTarget = string | readonly string[]

/** The file name for an export of several items: "Chapter 1 and 2 more". */
export function selectionTitle(titles: readonly string[]): string {
  if (titles.length <= 1) return titles[0] ?? 'Untitled'
  return `${titles[0]} and ${titles.length - 1} more`
}

/**
 * Documents to export for one item (a note, chapter, page, folder or whole
 * notebook) or several: each item, then its document descendants in library
 * order. A selected item inside another selected item is exported once.
 */
async function collect(target: ExportTarget): Promise<{
  /** Title and stable id of the export (the item, or the first of a selection). */
  root: { id: string; title: string }
  docs: ExportDoc[]
  /** Front matter when the whole of a manuscript notebook is exported. */
  manuscript: (ManuscriptOptions & { title: string }) | null
}> {
  const items = await db.items.toArray()
  const index = indexItems(items)
  const ids = typeof target === 'string' ? [target] : [...target]
  const picked = ids
    .map((id) => index.byId.get(id))
    .filter((item): item is LibraryItem => Boolean(item && !item.trashedAt))
  if (!picked.length) throw new Error('Item not found.')
  const pickedIds = new Set(picked.map((item) => item.id))
  const insidePicked = (item: LibraryItem) => {
    let parentId = item.parentId
    const seen = new Set<string>()
    while (parentId && !seen.has(parentId)) {
      if (pickedIds.has(parentId)) return true
      seen.add(parentId)
      parentId = index.byId.get(parentId)?.parentId ?? null
    }
    return false
  }
  const tops = picked.filter((item, i) => !insidePicked(item) && picked.indexOf(item) === i)
  const ordered: LibraryItem[] = []
  const visit = (id: string) => {
    for (const child of index.children.get(id) ?? []) {
      if (child.trashedAt) continue
      ordered.push(child)
      visit(child.id)
    }
  }
  for (const top of tops) {
    if (isDocumentKind(top.kind)) ordered.push(top)
    visit(top.id)
  }
  const notebookOf = (item: LibraryItem): LibraryItem | null => {
    let current: LibraryItem | undefined = item
    while (current) {
      if (current.kind === 'notebook') return current
      current = current.parentId ? index.byId.get(current.parentId) : undefined
    }
    return null
  }
  const docs: ExportDoc[] = []
  for (const item of ordered) {
    if (!isDocumentKind(item.kind)) continue
    const record = await db.documents.get(item.id)
    if (!record) continue
    const parent = item.parentId ? index.byId.get(item.parentId) : undefined
    const owner = parent && (parent.kind === 'note' || parent.kind === 'chapter') ? parent : null
    docs.push({
      item,
      record,
      layers: [notebookOf(item)?.pageDefaults, owner?.pageDefaults],
      handwritten:
        (item.kind === 'note' || item.kind === 'chapter') && writingOf(item) === 'handwritten',
    })
  }
  const single = tops.length === 1 ? tops[0]! : null
  const manuscript =
    single && isManuscript(single)
      ? { ...defaultManuscript, ...single.manuscript, title: single.title }
      : null
  const root = { id: tops[0]!.id, title: selectionTitle(tops.map((item) => item.title)) }
  return { root, docs, manuscript }
}

export interface MarkdownResult {
  /** Handwriting written out as SVG images beside the Markdown file. */
  images: number
}

/**
 * Markdown has no handwriting, so pages and handwriting areas become SVG
 * images referenced from the text. With any handwriting the download is a
 * .zip holding the .md file and a handwriting/ folder; otherwise a plain .md.
 */
export async function exportMarkdown(
  itemId: ExportTarget,
  progress?: Progress,
  appDefaults: Partial<PageSettings> = {},
  guidelines = true,
): Promise<MarkdownResult> {
  const { root, docs } = await collect(itemId)
  const images: { name: string; data: string }[] = []
  const addImage = (svg: string, label: string) => {
    const name = `handwriting/${String(images.length + 1).padStart(3, '0')}-${slug(label)}.svg`
    images.push({ name, data: svg })
    return `![Handwriting: ${label.replace(/[[\]]/g, '')}](${name})`
  }
  const parts: string[] = []
  for (const [i, { item, record, layers, handwritten }] of docs.entries()) {
    if (item.surface === 'ink') {
      const { svg } = inkPageExport(item, record, layers, appDefaults, guidelines)
      parts.push(`## ${item.title}\n\n${addImage(svg, item.title)}\n`)
    } else if (handwritten) {
      parts.push(`# ${item.title}\n`)
    } else {
      let area = 0
      parts.push(
        toMarkdown(record.content, item.title, {
          ink: (attrs) => addImage(inkBlockSvg(attrs, { guidelines }), `${item.title} ${++area}`),
        }),
      )
    }
    progress?.(i + 1, docs.length, item.title)
    await yieldToUi()
  }
  const name = safeFilename(root.title)
  const markdown = parts.join('\n\n')
  if (!images.length) {
    downloadBlob(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }), `${name}.md`)
  } else {
    const zip = createZip([{ name: `${name}.md`, data: markdown }, ...images])
    downloadBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), `${name}.zip`)
  }
  return { images: images.length }
}

function slug(text: string): string {
  return (
    text
      .toLocaleLowerCase('en')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'page'
  )
}

/**
 * EPUB with one section per document. Handwritten pages join the section of
 * the note or chapter they belong to; a manuscript gets its cover, author and
 * contents in the reading order.
 */
export async function exportEpub(
  itemId: ExportTarget,
  progress?: Progress,
  guidelines = true,
  appDefaults: Partial<PageSettings> = {},
) {
  const { root, docs, manuscript } = await collect(itemId)
  if (!docs.length) throw new Error('There is nothing to export yet.')
  const chapters: (EpubChapter & { id: string })[] = []
  for (const [i, { item, record, layers, handwritten }] of docs.entries()) {
    if (item.surface === 'ink') {
      const { svg } = inkPageExport(item, record, layers, appDefaults, guidelines)
      const figure = `<figure class="ink-block" aria-label="${escapeHtml(item.title)}">${svg}</figure>`
      const owner = chapters.at(-1)
      if (owner && owner.id === item.parentId) owner.html += figure
      else chapters.push({ id: item.id, title: item.title, html: figure })
    } else {
      chapters.push({
        id: item.id,
        title: item.title,
        html: handwritten ? '' : toHtml(record.content, { guidelines }),
      })
    }
    progress?.(i + 1, docs.length, item.title)
    await yieldToUi()
  }
  const data = buildEpub(
    root.title,
    chapters,
    root.id,
    manuscript
      ? {
          author: manuscript.author,
          subtitle: manuscript.subtitle,
          cover: manuscript.cover,
          contents: manuscript.contents,
        }
      : {},
  )
  downloadBlob(
    new Blob([data as BlobPart], { type: 'application/epub+zip' }),
    `${safeFilename(root.title)}.epub`,
  )
}

/**
 * PDF through the browser's own print dialog ("Save as PDF"): rendered
 * locally in a hidden frame with the document's paper size.
 */
export async function exportPdf(
  itemId: ExportTarget,
  defaultPage: Partial<PageSettings>,
  guidelines = true,
) {
  const { root, docs, manuscript } = await collect(itemId)
  if (!docs.length) throw new Error('There is nothing to export yet.')
  // Typed documents use the first typed document's page setup.
  const firstTyped = docs.find(({ item, handwritten }) => item.surface !== 'ink' && !handwritten)
  const typedPage = normalizePageSettings({ ...defaultPage, ...firstTyped?.record.page })
  const html = buildPrintHtml(root.title, docs, defaultPage, typedPage, { guidelines, manuscript })
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.append(frame)
  const doc = frame.contentDocument!
  doc.open()
  doc.write(html)
  doc.close()
  await new Promise((resolve) => setTimeout(resolve, 150))
  frame.contentWindow?.focus()
  frame.contentWindow?.print()
  setTimeout(() => frame.remove(), 1000)
}

// ---- Backup and restore --------------------------------------------------------

export interface BackupFile {
  format: 'paperleaf-backup'
  version: 1
  createdAt: number
  items: LibraryItem[]
  documents: DocumentRecord[]
  versions: DocumentVersion[]
}

export async function createBackup(progress: Progress, signal?: AbortSignal): Promise<Blob> {
  const items = await db.items.toArray()
  const keys = await db.documents.toCollection().primaryKeys()
  const documents: DocumentRecord[] = []
  const total = keys.length + 1
  for (let i = 0; i < keys.length; i += 20) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const batch = await db.documents.bulkGet(keys.slice(i, i + 20))
    documents.push(...batch.filter((d): d is DocumentRecord => Boolean(d)))
    progress(Math.min(i + 20, keys.length), total, 'Reading documents')
    await yieldToUi()
  }
  const versions = await db.versions.toArray()
  progress(total, total, 'Writing file')
  const backup: BackupFile = {
    format: 'paperleaf-backup',
    version: 1,
    createdAt: Date.now(),
    // Undo stamps and the root index field only mean something in this database.
    items: items.map(withoutLocalFields) as LibraryItem[],
    documents,
    versions,
  }
  return new Blob([JSON.stringify(backup)], { type: 'application/json' })
}

export function parseBackup(text: string): BackupFile {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('This file is not a Paperleaf backup (invalid JSON).')
  }
  const backup = data as Partial<BackupFile>
  if (backup?.format !== 'paperleaf-backup' || backup.version !== 1) {
    throw new Error('This file is not a Paperleaf backup.')
  }
  if (!Array.isArray(backup.items) || !Array.isArray(backup.documents)) {
    throw new Error('The backup is incomplete or damaged.')
  }
  // Backups made before notebooks and books were unified hold `book` items.
  // Restored rows are re-created, so Undo stamps and root index values in the
  // file are dropped; storage sets the latter again.
  const items = upgradeLegacyItems(backup.items as LegacyLibraryItem[]).items.map(
    withoutLocalFields,
  ) as LibraryItem[]
  const repaired = new Map(repairOrders(items).map((item) => [item.id, item]))
  return {
    ...backup,
    items: items.map((item) => repaired.get(item.id) ?? item),
    versions: Array.isArray(backup.versions) ? backup.versions : [],
  } as BackupFile
}

export function restoreBackup(
  backup: BackupFile,
  mode: 'replace' | 'merge',
  progress: Progress,
  signal?: AbortSignal,
  collisions: CollisionMode = 'keep-both',
) {
  return mode === 'replace'
    ? replaceLibrary(backup, progress, signal)
    : mergeBackup(backup, collisions, progress, signal)
}
async function replaceLibrary(backup: BackupFile, progress: Progress, signal?: AbortSignal) {
  const total = backup.items.length + backup.documents.length
  const titles = new Map(backup.items.map((item) => [item.id, item.title]))
  let done = 0
  return guardedWrite([db.items, db.documents, db.versions, db.operations], async () => {
    await Promise.all([
      db.items.clear(),
      db.documents.clear(),
      db.versions.clear(),
      db.operations.clear(),
    ])
    const meta = newDatabaseMeta()
    await db.meta.put(meta)
    for (let i = 0; i < backup.items.length; i += 100) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
      const batch = backup.items.slice(i, i + 100).map(withoutLocalFields) as LibraryItem[]
      await db.items.bulkPut(batch)
      done += batch.length
      progress(done, total, 'Restoring library')
    }
    for (let i = 0; i < backup.documents.length; i += 20) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
      const batch = backup.documents.slice(i, i + 20)
      await db.documents.bulkAdd(
        batch.map((doc) => withFreshRevision({ ...doc, title: titles.get(doc.id) ?? doc.title })),
      )
      done += batch.length
      progress(done, total, 'Restoring documents')
    }
    const versions = backup.versions.map((version) => {
      // Version ids are auto-increment keys; let the database assign new ones.
      const copy: Partial<DocumentVersion> = { ...version }
      delete copy.id
      return copy
    })
    if (versions.length) await db.versions.bulkAdd(versions as DocumentVersion[])
    signal?.throwIfAborted()
    return { generation: meta.generation, items: [] as string[], saved: [] as DocumentRecord[] }
  })
}

// ---- Import ----------------------------------------------------------------------

export async function importFiles(
  files: File[],
  parentId: string | null,
  progress: Progress,
  signal?: AbortSignal,
): Promise<string[]> {
  const created: string[] = []
  let order = Date.now()
  for (const [i, file] of files.entries()) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
    const text = await file.text()
    const name = file.name.replace(/\.(md|markdown|txt|html?)$/i, '')
    let content: JSONContent
    if (/\.html?$/i.test(file.name)) {
      const parsed = new DOMParser().parseFromString(text, 'text/html')
      content = fromMarkdown(parsed.body.innerText)
    } else content = fromMarkdown(text)
    const id = createId('note')
    const now = Date.now()
    await guardedWrite([db.items, db.documents], async () => {
      await db.items.put({
        id,
        kind: 'note',
        parentId,
        title: name || 'Imported note',
        order: order++,
        favorite: false,
        tags: ['imported'],
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: null,
        trashedAt: null,
      })
      await db.documents.add(
        withFreshRevision({ id, title: name || 'Imported note', content, updatedAt: now }),
      )
    })
    created.push(id)
    progress(i + 1, files.length, file.name)
    await yieldToUi()
  }
  return created
}

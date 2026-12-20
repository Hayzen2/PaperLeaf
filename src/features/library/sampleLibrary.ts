import type { JSONContent } from '@tiptap/core'
import type { DocumentRecord } from '../documents/types'
import { countWords, excerptOf, plainText } from '../documents/text'
import type { LibraryItem, ItemKind } from './types'
import { inkPageContent } from '../notebooks/notebooks'

/**
 * Synthetic first-run content. Every item is flagged `sample` and shown with a
 * "Sample" tag so it is never mistaken for the user's own writing.
 */

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const h = (level: number, text: string): JSONContent => ({
  type: 'heading',
  attrs: { level },
  content: [{ type: 'text', text }],
})
const bullets = (items: string[]): JSONContent => ({
  type: 'bulletList',
  content: items.map((text) => ({ type: 'listItem', content: [p(text)] })),
})
const tasks = (items: [string, boolean][]): JSONContent => ({
  type: 'taskList',
  content: items.map(([text, checked]) => ({
    type: 'taskItem',
    attrs: { checked },
    content: [p(text)],
  })),
})
const code = (language: string, text: string): JSONContent => ({
  type: 'codeBlock',
  attrs: { language, lineNumbers: true, wrap: false, collapsed: false },
  content: [{ type: 'text', text }],
})
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content })

interface SampleNode {
  key: string
  kind: ItemKind
  title: string
  parent?: string
  tags?: string[]
  favorite?: boolean
  content?: JSONContent
  page?: DocumentRecord['page']
  /** Notebook structure, writing mode or page surface. */
  extra?: Pick<LibraryItem, 'structure' | 'manuscript' | 'writing' | 'surface'>
}

const nodes: SampleNode[] = [
  {
    key: 'welcome',
    kind: 'note',
    title: 'Welcome to Paperleaf',
    favorite: true,
    tags: ['guide'],
    content: doc(
      p(
        'Everything you write here stays in this browser on this device. There is no account and nothing is sent to a server.',
      ),
      h(2, 'Find your way'),
      bullets([
        'Press Ctrl+K (⌘K on Mac) to search documents and run commands.',
        'Right-click any item in the library to rename, duplicate, move or tag it.',
        'Drag items in the library to reorganise notes, notebooks and folders.',
        'Open the outline with Ctrl+Alt+O to jump between headings.',
      ]),
      h(2, 'Write by hand'),
      p(
        'Switch to Handwriting in the header, then draw with a pen, mouse or finger. Smart Pen turns English handwriting into text when a recognition engine is available on this device.',
      ),
      h(2, 'Keep a copy'),
      tasks([
        ['Open Settings › Storage and backup', false],
        ['Download a backup file and keep it somewhere safe', false],
        ['Delete these sample documents when you no longer need them', false],
      ]),
      {
        type: 'blockquote',
        content: [
          p(
            'Browsers can clear site data when storage runs low or when you clear your history. Regular backups protect your work.',
          ),
        ],
      },
    ),
  },
  {
    // Key kept from when this was a book: it is the stable id `sample_book`.
    key: 'book',
    kind: 'notebook',
    title: 'The Salt Archive',
    tags: ['fiction', 'draft'],
    extra: {
      structure: 'manuscript',
      manuscript: { author: 'A. Writer', cover: true, contents: true, pageNumbers: true },
    },
  },
  {
    key: 'ch1',
    kind: 'chapter',
    parent: 'book',
    title: 'Chapter One: Low Tide',
    tags: ['fiction'],
    page: { layout: 'paginated', template: 'blank' },
    content: doc(
      p(
        'The archive opened at six, when the tide was furthest out and the reading room smelled of wet stone. Ilse kept the ledgers on the lowest shelf because the water had never reached it, and because her grandmother had kept them there before her.',
      ),
      p(
        'Each ledger recorded a single season of salt: the weight drawn from the pans, the names of the rakers, the weather on the days the crystals bloomed. Nobody had asked to read them in eleven years.',
      ),
      h(2, 'The visitor'),
      p(
        'He arrived with sand on his cuffs and a question he would not say aloud. He asked instead for the winter of the great storm, and Ilse, who knew every spine on every shelf, found that it was missing.',
      ),
      p(
        'She checked the catalogue twice. The card was there, in her grandmother’s narrow hand: Winter, storm year, forty-one pages. The shelf beside it held only a rectangle of paler wood.',
      ),
    ),
  },
  {
    key: 'ch2',
    kind: 'chapter',
    parent: 'book',
    title: 'Chapter Two: The Missing Winter',
    tags: ['fiction'],
    page: { layout: 'paginated', template: 'blank' },
    content: doc(
      p(
        'By noon the tide had turned and the visitor had not left. He sat at the long table with his hands flat on the wood, as if waiting for it to tell him something.',
      ),
      p(
        'Ilse brought him the autumn before and the spring after. He read them both without turning back a single page.',
      ),
    ),
  },
  {
    key: 'ch2s1',
    kind: 'section',
    parent: 'ch2',
    title: 'Notes on the storm year',
    tags: ['research'],
    content: doc(
      p('Research notes for the chapter. Keep dates consistent with the ledger catalogue.'),
      bullets([
        'Storm reached the coast in the second week of the cold months.',
        'Pans flooded twice; the second flood carried the sluice gate away.',
        'The visitor’s family name appears in the spring ledger, not the autumn one.',
      ]),
    ),
  },
  {
    key: 'ch3',
    kind: 'chapter',
    parent: 'book',
    title: 'Chapter Three: Crystals',
    tags: ['fiction', 'outline'],
    content: doc(p('Outline only. Ilse finds the ledger’s first page in the drying shed.')),
  },
  { key: 'course', kind: 'notebook', title: 'Course notes', tags: ['study'] },
  { key: 'algo', kind: 'folder', parent: 'course', title: 'Algorithms' },
  {
    key: 'bsearch',
    kind: 'note',
    parent: 'algo',
    title: 'Binary search',
    tags: ['code', 'study'],
    favorite: true,
    content: doc(
      p(
        'Binary search halves the remaining range on every step, so a sorted array of n items needs at most ⌈log₂(n + 1)⌉ comparisons.',
      ),
      code(
        'typescript',
        `export function binarySearch(items: readonly number[], target: number): number {
  let low = 0
  let high = items.length - 1
  while (low <= high) {
    const mid = (low + high) >>> 1
    const value = items[mid]!
    if (value === target) return mid
    if (value < target) low = mid + 1
    else high = mid - 1
  }
  return -1
}`,
      ),
      h(3, 'Edge cases'),
      tasks([
        ['Empty array returns -1', true],
        ['Duplicates return any matching index', true],
        ['Use >>> 1 to avoid overflow in languages with fixed-width integers', false],
      ]),
    ),
  },
  {
    key: 'exercises',
    kind: 'note',
    parent: 'course',
    title: 'Exercises',
    tags: ['study'],
    extra: { writing: 'handwritten' },
    content: doc(),
  },
  {
    key: 'exercises-p1',
    kind: 'page',
    parent: 'exercises',
    title: 'Page 1',
    tags: ['study'],
    extra: { surface: 'ink' },
    content: inkPageContent([], [], { width: 794, height: 1123 }),
  },
  {
    key: 'lecture',
    kind: 'page',
    parent: 'course',
    title: 'Lecture 4: Graph traversal',
    tags: ['study'],
    page: { template: 'ruled', layout: 'continuous' },
    content: doc(
      h(2, 'Breadth-first search'),
      p('Visits vertices in order of distance from the source. Uses a queue.'),
      code(
        'python',
        `from collections import deque

def bfs(graph, start):
    seen = {start}
    queue = deque([start])
    while queue:
        node = queue.popleft()
        for nxt in graph[node]:
            if nxt not in seen:
                seen.add(nxt)
                queue.append(nxt)
    return seen`,
      ),
      h(2, 'Summary'),
      p('BFS finds shortest paths in unweighted graphs; DFS is better for detecting cycles.'),
    ),
  },
  {
    key: 'journal',
    kind: 'notebook',
    title: 'Journal',
    tags: ['personal'],
  },
  {
    key: 'j1',
    kind: 'page',
    parent: 'journal',
    title: 'Morning pages',
    tags: ['personal'],
    page: { template: 'ruled', layout: 'continuous' },
    content: doc(p('Write three pages by hand before breakfast. Ruled paper suits a stylus.')),
  },
]

export function buildSampleLibrary(now = Date.now()): {
  items: LibraryItem[]
  documents: DocumentRecord[]
} {
  const ids = new Map(nodes.map((node) => [node.key, `sample_${node.key}`]))
  const orderByParent = new Map<string | null, number>()
  const items: LibraryItem[] = []
  const documents: DocumentRecord[] = []
  nodes.forEach((node, i) => {
    const parentId = node.parent ? ids.get(node.parent)! : null
    const order = (orderByParent.get(parentId) ?? 0) + 1024
    orderByParent.set(parentId, order)
    const id = ids.get(node.key)!
    const updatedAt = now - (nodes.length - i) * 3_600_000
    items.push({
      id,
      kind: node.kind,
      parentId,
      title: node.title,
      order,
      favorite: node.favorite ?? false,
      tags: ['sample', ...(node.tags ?? [])],
      createdAt: updatedAt,
      updatedAt,
      lastOpenedAt: node.key === 'welcome' ? now : node.key === 'ch1' ? now - 60_000 : null,
      trashedAt: null,
      sample: true,
      ...node.extra,
      ...(node.content
        ? { words: countWords(plainText(node.content)), excerpt: excerptOf(node.content) }
        : {}),
    })
    if (node.content) {
      documents.push({ id, title: node.title, content: node.content, updatedAt, page: node.page })
    }
  })
  return { items, documents }
}

import { createLowlight } from 'lowlight'
import type { LanguageFn } from 'highlight.js'

/**
 * Lowlight registry with on-demand language definitions. Only languages a
 * document actually uses are fetched; nothing loads at startup.
 */
export const lowlight = createLowlight()

export interface LanguageOption {
  id: string
  label: string
  aliases?: string[]
}

type Loader = () => Promise<{ default: LanguageFn }>

const loaders: Record<string, Loader> = {
  plaintext: () => import('highlight.js/lib/languages/plaintext'),
  javascript: () => import('highlight.js/lib/languages/javascript'),
  typescript: () => import('highlight.js/lib/languages/typescript'),
  python: () => import('highlight.js/lib/languages/python'),
  java: () => import('highlight.js/lib/languages/java'),
  c: () => import('highlight.js/lib/languages/c'),
  cpp: () => import('highlight.js/lib/languages/cpp'),
  csharp: () => import('highlight.js/lib/languages/csharp'),
  go: () => import('highlight.js/lib/languages/go'),
  rust: () => import('highlight.js/lib/languages/rust'),
  kotlin: () => import('highlight.js/lib/languages/kotlin'),
  swift: () => import('highlight.js/lib/languages/swift'),
  php: () => import('highlight.js/lib/languages/php'),
  ruby: () => import('highlight.js/lib/languages/ruby'),
  sql: () => import('highlight.js/lib/languages/sql'),
  bash: () => import('highlight.js/lib/languages/bash'),
  shell: () => import('highlight.js/lib/languages/shell'),
  xml: () => import('highlight.js/lib/languages/xml'),
  css: () => import('highlight.js/lib/languages/css'),
  scss: () => import('highlight.js/lib/languages/scss'),
  json: () => import('highlight.js/lib/languages/json'),
  yaml: () => import('highlight.js/lib/languages/yaml'),
  markdown: () => import('highlight.js/lib/languages/markdown'),
  diff: () => import('highlight.js/lib/languages/diff'),
  dockerfile: () => import('highlight.js/lib/languages/dockerfile'),
  latex: () => import('highlight.js/lib/languages/latex'),
}

export const languageOptions: readonly LanguageOption[] = [
  { id: 'plaintext', label: 'Plain text', aliases: ['text', 'txt'] },
  { id: 'bash', label: 'Bash', aliases: ['sh', 'zsh'] },
  { id: 'c', label: 'C', aliases: ['h'] },
  { id: 'cpp', label: 'C++', aliases: ['c++', 'hpp'] },
  { id: 'csharp', label: 'C#', aliases: ['cs'] },
  { id: 'css', label: 'CSS' },
  { id: 'diff', label: 'Diff', aliases: ['patch'] },
  { id: 'dockerfile', label: 'Dockerfile', aliases: ['docker'] },
  { id: 'go', label: 'Go', aliases: ['golang'] },
  { id: 'xml', label: 'HTML / XML', aliases: ['html', 'svg', 'vue'] },
  { id: 'java', label: 'Java' },
  { id: 'javascript', label: 'JavaScript', aliases: ['js', 'jsx', 'mjs'] },
  { id: 'json', label: 'JSON' },
  { id: 'kotlin', label: 'Kotlin', aliases: ['kt'] },
  { id: 'latex', label: 'LaTeX', aliases: ['tex'] },
  { id: 'markdown', label: 'Markdown', aliases: ['md'] },
  { id: 'php', label: 'PHP' },
  { id: 'python', label: 'Python', aliases: ['py'] },
  { id: 'ruby', label: 'Ruby', aliases: ['rb'] },
  { id: 'rust', label: 'Rust', aliases: ['rs'] },
  { id: 'scss', label: 'SCSS' },
  { id: 'shell', label: 'Shell session', aliases: ['console'] },
  { id: 'sql', label: 'SQL' },
  { id: 'swift', label: 'Swift' },
  { id: 'typescript', label: 'TypeScript', aliases: ['ts', 'tsx'] },
  { id: 'yaml', label: 'YAML', aliases: ['yml'] },
]

export function resolveLanguage(id: string | null | undefined): string {
  if (!id) return 'plaintext'
  const lower = id.toLowerCase()
  const match = languageOptions.find((lang) => lang.id === lower || lang.aliases?.includes(lower))
  return match?.id ?? 'plaintext'
}

export function languageLabel(id: string | null | undefined): string {
  const resolved = resolveLanguage(id)
  return languageOptions.find((lang) => lang.id === resolved)?.label ?? 'Plain text'
}

const inflight = new Map<string, Promise<boolean>>()

/** Registers a language with lowlight on first use. Resolves true when available. */
export function ensureLanguage(id: string | null | undefined): Promise<boolean> {
  const name = resolveLanguage(id)
  if (lowlight.registered(name)) return Promise.resolve(true)
  const loader = loaders[name]
  if (!loader) return Promise.resolve(false)
  let pending = inflight.get(name)
  if (!pending) {
    pending = loader()
      .then((module) => {
        lowlight.register(name, module.default)
        const option = languageOptions.find((lang) => lang.id === name)
        if (option?.aliases) lowlight.registerAlias(name, option.aliases)
        return true
      })
      .catch(() => {
        inflight.delete(name)
        return false
      })
    inflight.set(name, pending)
  }
  return pending
}

/** Collects languages used by code blocks in a Tiptap JSON document. */
export function languagesIn(node: {
  type?: string
  attrs?: Record<string, unknown>
  content?: unknown[]
}): string[] {
  const found = new Set<string>()
  const visit = (current: typeof node) => {
    if (current.type === 'codeBlock') found.add(resolveLanguage(current.attrs?.language as string))
    for (const child of (current.content ?? []) as (typeof node)[]) visit(child)
  }
  visit(node)
  return [...found]
}

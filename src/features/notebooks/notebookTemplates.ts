import type {
  LibraryItem,
  ManuscriptOptions,
  NotebookStructure,
  WritingMode,
} from '@/features/library/types'

export interface WritingOption {
  id: WritingMode
  label: string
  description: string
}

/** Choices in the New Note dialog. */
export const noteModes: WritingOption[] = [
  {
    id: 'typed',
    label: 'Typed note',
    description: 'Rich text, code and tables, with optional handwriting areas.',
  },
  {
    id: 'handwritten',
    label: 'Handwritten note',
    description: 'Full pages of notebook paper. Write anywhere with a stylus or mouse.',
  },
  {
    id: 'mixed',
    label: 'Mixed note',
    description: 'Typed text with full handwritten pages wherever you want them.',
  },
]

/** Writing choices for a manuscript's chapters. */
export const chapterModes: WritingOption[] = [
  { id: 'typed', label: 'Typed', description: 'Chapters of typed text.' },
  { id: 'handwritten', label: 'Handwritten', description: 'Chapters of full handwritten pages.' },
  { id: 'mixed', label: 'Mixed', description: 'Typed chapters with handwritten pages.' },
]

export type NotebookTemplate = 'standard' | 'handwritten' | 'manuscript' | 'mixed'

export interface TemplateOption {
  id: NotebookTemplate
  label: string
  description: string
  structure: NotebookStructure
  writing: WritingMode
}

/** Templates only set starting values; every setting can be changed later. */
export const notebookTemplates: TemplateOption[] = [
  {
    id: 'standard',
    label: 'Standard notebook',
    description: 'General notes in any order, grouped in folders.',
    structure: 'collection',
    writing: 'typed',
  },
  {
    id: 'handwritten',
    label: 'Handwritten notebook',
    description: 'New notes start as full pages of notebook paper.',
    structure: 'collection',
    writing: 'handwritten',
  },
  {
    id: 'manuscript',
    label: 'Manuscript',
    description: 'Ordered chapters with a cover, contents and page numbers.',
    structure: 'manuscript',
    writing: 'typed',
  },
  {
    id: 'mixed',
    label: 'Mixed notebook',
    description: 'Typed notes with handwritten pages wherever you want them.',
    structure: 'collection',
    writing: 'mixed',
  },
]

/** The template a notebook's current settings correspond to. */
export function templateOf(
  notebook: Pick<LibraryItem, 'structure' | 'writing'> | null | undefined,
): NotebookTemplate {
  if (notebook?.structure === 'manuscript') return 'manuscript'
  if (notebook?.writing === 'handwritten') return 'handwritten'
  if (notebook?.writing === 'mixed') return 'mixed'
  return 'standard'
}

export const defaultManuscript: ManuscriptOptions = {
  cover: true,
  contents: true,
  pageNumbers: true,
}

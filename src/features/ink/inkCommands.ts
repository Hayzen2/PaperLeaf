import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PmNode } from '@tiptap/pm/model'
import { createId } from '../../lib/id'
import { defaultInkPaper, normalizeInkPaper, type InkPaper } from '../paper/guidelines'
import type { EncodedStroke, InkConversion } from './types'

export function findInkBlock(
  editor: Editor,
  blockId: string,
): { node: PmNode; pos: number } | null {
  let found: { node: PmNode; pos: number } | null = null
  editor.state.doc.descendants((node, pos) => {
    if (found) return false
    if (node.type.name === 'inkBlock' && node.attrs.id === blockId) {
      found = { node, pos }
      return false
    }
    return true
  })
  return found
}

/**
 * Converts recognised strokes into a paragraph after the ink block, in one
 * undoable transaction. The original strokes are kept in the block's
 * `conversions` attribute so the handwriting can be restored later.
 */
export function convertInkToText(
  editor: Editor,
  blockId: string,
  strokeIds: readonly string[],
  text: string,
  fontFamily: string | null,
): string | null {
  const target = findInkBlock(editor, blockId)
  const clean = text.trim()
  if (!target || !clean) return null
  const ids = new Set(strokeIds)
  const strokes = (target.node.attrs.strokes as EncodedStroke[]) ?? []
  const removed = strokes.filter((stroke) => ids.has(stroke.i))
  if (!removed.length || removed.length !== ids.size) return null
  const kept = strokes.filter((stroke) => !ids.has(stroke.i))
  const conversion: InkConversion = {
    id: createId('conv'),
    text: clean,
    strokes: removed,
    at: Date.now(),
  }
  const conversions = [...((target.node.attrs.conversions as InkConversion[]) ?? []), conversion]
  const { schema } = editor.state
  const marks = fontFamily ? [schema.marks.textStyle!.create({ fontFamily })] : []
  const paragraph = schema.nodes.paragraph!.create(
    { conversionId: conversion.id },
    schema.text(clean, marks),
  )
  const tr = editor.state.tr
  tr.setNodeMarkup(target.pos, undefined, { ...target.node.attrs, strokes: kept, conversions })
  tr.insert(target.pos + target.node.nodeSize, paragraph)
  editor.view.dispatch(tr)
  return conversion.id
}

/** Restores the original handwriting of a conversion and removes its text. */
export function restoreConversion(editor: Editor, conversionId: string): boolean {
  let block: { node: PmNode; pos: number } | null = null
  const paragraphs: { node: PmNode; pos: number }[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'inkBlock') {
      const list = (node.attrs.conversions as InkConversion[]) ?? []
      if (list.some((item) => item.id === conversionId)) block = { node, pos }
    }
    if (node.type.name === 'paragraph' && node.attrs.conversionId === conversionId) {
      paragraphs.push({ node, pos })
    }
    return true
  })
  if (!block) return false
  const found = block as { node: PmNode; pos: number }
  const list = (found.node.attrs.conversions as InkConversion[]) ?? []
  const conversion = list.find((item) => item.id === conversionId)!
  const tr = editor.state.tr
  // Delete converted paragraphs from the end so positions stay valid.
  for (const paragraph of paragraphs.reverse()) {
    tr.delete(paragraph.pos, paragraph.pos + paragraph.node.nodeSize)
  }
  const mappedPos = tr.mapping.map(found.pos)
  tr.setNodeMarkup(mappedPos, undefined, {
    ...found.node.attrs,
    strokes: [...((found.node.attrs.strokes as EncodedStroke[]) ?? []), ...conversion.strokes],
    conversions: list.filter((item) => item.id !== conversionId),
  })
  editor.view.dispatch(tr)
  return true
}

/** Inserts a handwriting area. New areas start on ruled notebook paper. */
export function insertInkBlock(
  editor: Editor,
  height = 360,
  paper: InkPaper = defaultInkPaper,
): string {
  const id = createId('ink')
  editor
    .chain()
    .focus()
    .insertContent([
      {
        type: 'inkBlock',
        attrs: { id, height, strokes: [], conversions: [], paper: { ...paper } },
      },
      { type: 'paragraph' },
    ])
    .run()
  return id
}

/**
 * Changes the paper of one handwriting area as a single undoable step. Only
 * the paper attribute changes, so the strokes are untouched.
 */
export function setInkPaper(editor: Editor, blockId: string, patch: Partial<InkPaper>): boolean {
  const found = findInkBlock(editor, blockId)
  if (!found) return false
  const paper = normalizeInkPaper({ ...normalizeInkPaper(found.node.attrs.paper), ...patch })
  const tr = editor.state.tr.setNodeMarkup(found.pos, undefined, { ...found.node.attrs, paper })
  // A template switch is its own undo step; slider drags still group together.
  editor.view.dispatch(patch.template ? closeHistory(tr) : tr)
  return true
}

/** Current paper of a handwriting area, with defaults applied. */
export function inkPaperOf(editor: Editor, blockId: string | null): InkPaper | null {
  const found = blockId ? findInkBlock(editor, blockId) : null
  return found ? normalizeInkPaper(found.node.attrs.paper) : null
}

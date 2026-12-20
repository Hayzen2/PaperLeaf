import { describe, expect, it } from 'vitest'
import { undoRedoAction } from '../../src/features/workspace/shortcuts'

function key(init: Partial<KeyboardEvent>): KeyboardEvent {
  return {
    key: '',
    code: '',
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...init,
  } as KeyboardEvent
}

describe('undo and redo keys', () => {
  it('maps Ctrl+Z to undo and Ctrl+Y or Ctrl+Shift+Z to redo', () => {
    expect(undoRedoAction(key({ key: 'z', code: 'KeyZ', ctrlKey: true }))).toBe('undo')
    expect(undoRedoAction(key({ key: 'y', code: 'KeyY', ctrlKey: true }))).toBe('redo')
    expect(undoRedoAction(key({ key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true }))).toBe(
      'redo',
    )
  })

  it('ignores plain letters and Alt combinations', () => {
    expect(undoRedoAction(key({ key: 'z', code: 'KeyZ' }))).toBeNull()
    expect(undoRedoAction(key({ key: 'z', code: 'KeyZ', ctrlKey: true, altKey: true }))).toBeNull()
  })
})

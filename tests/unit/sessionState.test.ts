import { it, expect } from 'vitest'
import { transition, type Phase } from '../../src/features/documents/sessionState'
it('tracks writes, withdrawals, edits and deferred removal', () => {
  const clean = transition({ phase: 'loading' }, 'adopt')
  const dirty = transition(clean, 'edit')
  const writing = transition(dirty, 'flush')
  expect(writing.phase).toBe('writing')
  for (const event of ['commit', 'withdraw'] as const) {
    expect(transition(writing, event, true)).toEqual(dirty)
    expect(transition(writing, event)).toEqual(clean)
  }
  const conflict = transition(writing, 'changed')
  const resolving = transition(conflict, 'resolve')
  expect(transition(resolving, 'fail')).toEqual(conflict)
  expect(transition(resolving, 'commit', true)).toEqual(dirty)
  expect(transition(writing, 'fail').phase).toBe('error')
  expect(transition(writing, 'missing').phase).toBe('deleted')
  const deferred = transition(clean, 'defer', false, 'deleted')
  expect(transition(deferred, 'finish', true).phase).toBe('deleted')
  expect(transition(deferred, 'finish').phase).toBe('closed')
  expect(transition(transition(deferred, 'reload'), 'finish').phase).toBe('reload-needed')
  for (const phase of [
    'loading',
    'clean',
    'dirty',
    'writing',
    'resolving',
    'deleted',
    'refreshing',
    'conflict',
    'error',
  ] as Phase[])
    expect(transition({ phase }, 'reload').phase).toBe('reload-needed')
})

import type { SaveStatus } from './types'

export type Phase =
  | 'loading'
  | 'clean'
  | 'dirty'
  | 'writing'
  | 'refreshing'
  | 'deferred'
  | 'resolving'
  | 'conflict'
  | 'deleted'
  | 'reload-needed'
  | 'error'
  | 'closed'

export type Removal = 'trashed' | 'deleted' | 'replaced'

export interface State {
  phase: Phase
  removal?: Removal
}

type Action =
  | 'edit'
  | 'commit'
  | 'adopt'
  | 'withdraw'
  | 'flush'
  | 'resolve'
  | 'changed'
  | 'missing'
  | 'reload'
  | 'fail'
  | 'close'
  | 'defer'
  | 'finish'
  | 'refresh'

/** The save state of an open document after an event. */
export function transition(state: State, event: Action, dirty = false, removal?: Removal): State {
  switch (event) {
    case 'reload':
      return state.phase === 'deferred'
        ? { phase: 'deferred', removal: 'replaced' }
        : { phase: 'reload-needed' }
    case 'defer':
      return { phase: 'deferred', removal: removal ?? state.removal }
    case 'finish':
      if (state.removal === 'replaced') return { phase: 'reload-needed' }
      if (state.removal === 'deleted') return { phase: dirty ? 'deleted' : 'closed' }
      return { phase: dirty ? 'conflict' : 'refreshing' }
    case 'edit':
      return ['deferred', 'resolving', 'conflict', 'deleted', 'reload-needed'].includes(state.phase)
        ? state
        : { phase: 'dirty' }
    case 'withdraw':
    case 'commit':
      return { phase: dirty ? 'dirty' : 'clean' }
    case 'fail':
      return { phase: state.phase === 'resolving' ? 'conflict' : 'error' }
    default:
      return {
        phase: (
          {
            adopt: 'clean',
            flush: 'writing',
            resolve: 'resolving',
            changed: 'conflict',
            missing: 'deleted',
            close: 'closed',
            refresh: 'refreshing',
          } as const
        )[event],
      }
  }
}

export function saveStatusOf(state: State): SaveStatus {
  switch (state.phase) {
    case 'clean':
    case 'refreshing':
      return 'saved'
    case 'dirty':
    case 'writing':
    case 'resolving':
    case 'deferred':
      return 'saving'
    case 'closed':
      return 'idle'
    default:
      return state.phase
  }
}

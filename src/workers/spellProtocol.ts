export type SpellRequest =
  | { type: 'init'; requestId: number; customWords: string[] }
  | { type: 'check'; requestId: number; words: string[] }
  | { type: 'suggest'; requestId: number; word: string }
  | { type: 'complete'; requestId: number; prefix: string; vocabulary: [string, number][] }
  | { type: 'add'; requestId: number; words: string[] }
  | { type: 'remove'; requestId: number; words: string[] }

export type SpellResponse =
  | { type: 'ready'; requestId: number }
  | { type: 'checked'; requestId: number; misspelled: string[] }
  | { type: 'suggestions'; requestId: number; word: string; suggestions: string[] }
  | { type: 'completions'; requestId: number; prefix: string; completions: string[] }
  | { type: 'ok'; requestId: number }
  | { type: 'error'; requestId: number; message: string }

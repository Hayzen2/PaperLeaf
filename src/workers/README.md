# Web Workers

- `spell.worker.ts` checks spelling and completes words with a local dictionary.
- `recognition.worker.ts` prepares handwriting for recognition.

Each worker has a `*Protocol.ts` file with its message types. Workers start only when
their feature is first used. Do not load more than one recognition model at a time.

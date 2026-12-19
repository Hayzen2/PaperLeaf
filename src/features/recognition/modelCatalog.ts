export type ModelAccess = 'research-only' | 'needs-license-review'

export interface ModelCandidate {
  id: string
  label: string
  sizeMb: number
  reportedCer: number
  access: ModelAccess
  benchmark: 'quantized-model' | 'original-model'
}

// Candidates only: no automatic network fetch and no redistribution of weights.
export const modelCatalog: readonly ModelCandidate[] = [
  {
    id: 'crnn-lite-int8',
    label: 'CRNN Lite INT8',
    sizeMb: 0.72,
    reportedCer: 11.23,
    access: 'research-only',
    benchmark: 'quantized-model',
  },
  {
    id: 'bilstm-int8',
    label: 'BiLSTM INT8',
    sizeMb: 4.2,
    reportedCer: 6.51,
    access: 'research-only',
    benchmark: 'quantized-model',
  },
  {
    id: 'bilstm-fp32',
    label: 'BiLSTM FP32',
    sizeMb: 16.4,
    reportedCer: 6.54,
    access: 'research-only',
    benchmark: 'original-model',
  },
  {
    id: 'trocr-small-int8',
    label: 'TrOCR Small INT8',
    sizeMb: 63.6,
    reportedCer: 4.22,
    access: 'needs-license-review',
    benchmark: 'original-model',
  },
  {
    id: 'trocr-base-int8',
    label: 'TrOCR Base INT8',
    sizeMb: 338.1,
    reportedCer: 3.42,
    access: 'needs-license-review',
    benchmark: 'original-model',
  },
]

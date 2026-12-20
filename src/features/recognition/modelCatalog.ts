export type ModelAccess = 'research-only' | 'needs-license-review' | 'approved'

export interface ModelCandidate {
  id: string
  label: string
  architecture: string
  sizeMb: number
  reportedCer: number
  access: ModelAccess
  benchmark: 'quantized-model' | 'original-model'
  /** Plain-language licence status shown in the model manager. */
  licenseNote: string
  /** Where the reported figures come from. */
  source: string
  /**
   * Approved download location and SHA-256. Both stay null until licence,
   * source, version, hash and a browser benchmark are reviewed.
   */
  download: { url: string; sha256: string; version: string } | null
  /** Rough device guidance derived from file size, not a measured RAM figure. */
  minDeviceMemoryGb: number
}

// Candidates only: no automatic network fetch and no redistribution of weights.
export const modelCatalog: readonly ModelCandidate[] = [
  {
    id: 'crnn-lite-int8',
    label: 'CRNN Lite INT8',
    architecture: 'Convolutional recurrent network, 8-bit',
    sizeMb: 0.72,
    reportedCer: 11.23,
    access: 'research-only',
    benchmark: 'quantized-model',
    licenseNote: 'Current weights are research-only and cannot be distributed commercially.',
    source: 'Smaail0/handwriting-reader',
    download: null,
    minDeviceMemoryGb: 1,
  },
  {
    id: 'bilstm-int8',
    label: 'BiLSTM INT8',
    architecture: 'Bidirectional LSTM, 8-bit',
    sizeMb: 4.2,
    reportedCer: 6.51,
    access: 'research-only',
    benchmark: 'quantized-model',
    licenseNote: 'Current weights are research-only and cannot be distributed commercially.',
    source: 'Smaail0/handwriting-reader',
    download: null,
    minDeviceMemoryGb: 2,
  },
  {
    id: 'bilstm-fp32',
    label: 'BiLSTM FP32',
    architecture: 'Bidirectional LSTM, 32-bit float',
    sizeMb: 16.4,
    reportedCer: 6.54,
    access: 'research-only',
    benchmark: 'original-model',
    licenseNote: 'Current weights are research-only and cannot be distributed commercially.',
    source: 'Smaail0/handwriting-reader',
    download: null,
    minDeviceMemoryGb: 2,
  },
  {
    id: 'trocr-small-int8',
    label: 'TrOCR Small INT8',
    architecture: 'Transformer encoder-decoder, 8-bit ONNX',
    sizeMb: 63.6,
    reportedCer: 4.22,
    access: 'needs-license-review',
    benchmark: 'original-model',
    licenseNote: 'Licence of the quantized export is under review before distribution.',
    source: 'microsoft/unilm TrOCR; Xenova ONNX export',
    download: null,
    minDeviceMemoryGb: 4,
  },
  {
    id: 'trocr-base-int8',
    label: 'TrOCR Base INT8',
    architecture: 'Transformer encoder-decoder, 8-bit ONNX',
    sizeMb: 338.1,
    reportedCer: 3.42,
    access: 'needs-license-review',
    benchmark: 'original-model',
    licenseNote: 'Licence of the quantized export is under review before distribution.',
    source: 'microsoft/unilm TrOCR; Xenova ONNX export',
    download: null,
    minDeviceMemoryGb: 8,
  },
]

/** A model may be downloaded only when approved with a verified source and hash. */
export function isInstallable(model: ModelCandidate): boolean {
  return (
    model.access === 'approved' &&
    model.download !== null &&
    /^[a-f0-9]{64}$/.test(model.download.sha256)
  )
}

import { describe, expect, it } from 'vitest'
import { modelCatalog } from '../../src/features/recognition/modelCatalog'
import { compatibilityOf, deriveModelState } from '../../src/features/recognition/modelState'

const idle = {
  installed: false,
  downloading: false,
  loading: false,
  active: false,
  failed: false,
  compatible: true,
  simulation: false,
}
const model = modelCatalog[0]!

describe('model state', () => {
  it('never offers unapproved models for download', () => {
    for (const candidate of modelCatalog) {
      expect(deriveModelState(candidate, idle)).toBe('license-restricted')
    }
  })

  it('lets labelled simulation exercise the interface', () => {
    expect(deriveModelState(model, { ...idle, simulation: true })).toBe('not-installed')
  })

  it('orders runtime states by priority', () => {
    expect(deriveModelState(model, { ...idle, installed: true, active: true })).toBe('active')
    expect(deriveModelState(model, { ...idle, downloading: true, failed: true })).toBe(
      'downloading',
    )
    expect(deriveModelState(model, { ...idle, compatible: false })).toBe('unavailable')
  })

  it('reports device incompatibility', () => {
    expect(
      compatibilityOf(model, { wasm: false, workers: true, deviceMemoryGb: 8 }).compatible,
    ).toBe(false)
    expect(
      compatibilityOf(model, { wasm: true, workers: true, deviceMemoryGb: null }).compatible,
    ).toBe(true)
  })
})

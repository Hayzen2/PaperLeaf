import { describe, expect, it } from 'vitest'
import { modelCatalog } from '../../src/features/recognition/modelCatalog'

describe('recognition model candidate catalog', () => {
  it('has unique identifiers and positive model sizes', () => {
    expect(new Set(modelCatalog.map((model) => model.id)).size).toBe(modelCatalog.length)
    expect(modelCatalog.every((model) => model.sizeMb > 0)).toBe(true)
  })

  it('does not mark unreviewed or research-only models as distributable', () => {
    expect(
      modelCatalog.every((model) =>
        ['research-only', 'needs-license-review'].includes(model.access),
      ),
    ).toBe(true)
    expect(modelCatalog.filter((model) => model.access === 'research-only')).toHaveLength(3)
  })
})

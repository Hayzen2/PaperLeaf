import { it, expect } from 'vitest'
import {
  describe,
  matchesBase,
  isVerified,
  withFreshRevision,
  fingerprint,
} from '../../src/features/documents/revision'
it('distinguishes every base including a copied revision and changed timestamp', () => {
  const doc = { id: 'd', title: 't', updatedAt: 1, content: { type: 'doc' } }
  const fresh = withFreshRevision(doc)
  const old = { ...fresh, updatedAt: 2 }
  expect(isVerified(old)).toBe(false)
  for (const record of [doc, old, fresh]) {
    expect(matchesBase(record, describe(record))).toBe(true)
    expect(matchesBase(record, { kind: 'unknown' })).toBe(false)
    expect(matchesBase(record, describe(fresh))).toBe(record === fresh)
    expect(matchesBase(record, describe(doc))).toBe(record !== fresh)
  }
  expect(fingerprint(doc)).toBe(fingerprint(fresh))
  expect(fingerprint(doc)).not.toBe(fingerprint({ ...doc, page: {} }))
  expect(fingerprint(doc)).not.toBe(fingerprint({ content: { type: 'other' } }))
})

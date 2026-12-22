import { createId } from '../../lib/id'
import type { DocumentRecord, DocumentRevision } from './types'
export type Base =
  | { kind: 'verified'; token: string; n: number }
  | { kind: 'unverified'; fingerprint: string }
  | { kind: 'unknown' }
export type Body = Pick<DocumentRecord, 'content' | 'page'>
// Two mixed 32-bit accumulators give a synchronous 53-bit comparison inside IndexedDB.
export function hash(value: unknown) {
  const text = JSON.stringify(value)
  let a = 0xdeadbeef,
    b = 0x41c6ce57
  for (let j = 0; j < text.length; j++) {
    const x = text.charCodeAt(j)
    a = Math.imul(a ^ x, 2654435761)
    b = Math.imul(b ^ x, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return ((b & 2097151) * 4294967296 + (a >>> 0)).toString(36)
}
export function fingerprint(body: Body) {
  return hash([body.content, body.page ?? null])
}
export function isVerified(doc: DocumentRecord): doc is DocumentRecord & { rev: DocumentRevision } {
  return !!doc.rev && doc.rev.at === doc.updatedAt
}
export function describe(doc: DocumentRecord): Base {
  return isVerified(doc)
    ? { kind: 'verified', token: doc.rev.token, n: doc.rev.n }
    : { kind: 'unverified', fingerprint: fingerprint(doc) }
}
export function matchesBase(doc: DocumentRecord, base: Base) {
  return base.kind === 'verified'
    ? isVerified(doc) && doc.rev.token === base.token
    : base.kind === 'unverified' && !isVerified(doc) && fingerprint(doc) === base.fingerprint
}
export function nextRevision(at: number, previous?: DocumentRevision) {
  return { n: (previous?.n ?? 0) + 1, token: createId('rev'), at }
}
export function withFreshRevision(doc: DocumentRecord) {
  return { ...doc, rev: nextRevision(doc.updatedAt) }
}
export class RevisionConflict extends Error {
  constructor(
    readonly reason: 'deleted' | 'changed',
    readonly stored?: DocumentRecord,
  ) {
    super(reason)
  }
}
export class LibraryReplaced extends Error {}
export class NewerBuildActive extends LibraryReplaced {}

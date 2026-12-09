import { describe, expect, it } from 'vitest'
import {
  activeCompanion,
  companionHelloSchema,
  decideCompanion,
  parseLookupResponse,
  parseUpdateResponse,
  pendingCompanion,
  recordHello,
  type CompanionHello,
} from '../src/companion'

const hello: CompanionHello = { type: 'bcr:hello', protocol: 1, name: 'Tracker', statuses: [{ value: 'watching', label: 'En cours' }] }

describe('companion hello', () => {
  it('validates the hello message', () => {
    expect(companionHelloSchema.safeParse(hello).success).toBe(true)
    expect(companionHelloSchema.safeParse({ ...hello, protocol: 2 }).success).toBe(false)
    expect(companionHelloSchema.safeParse({ ...hello, name: '' }).success).toBe(false)
  })

  it('a new companion waits for the user, a known one keeps the decision', () => {
    let records = recordHello([], 'ext-a', hello, 1)
    expect(pendingCompanion(records)?.id).toBe('ext-a')
    expect(activeCompanion(records)).toBeNull()
    records = decideCompanion(records, 'ext-a', true)
    records = recordHello(records, 'ext-a', { ...hello, name: 'Tracker 2' }, 2)
    expect(activeCompanion(records)).toMatchObject({ id: 'ext-a', name: 'Tracker 2', approved: true, lastSeen: 2 })
    expect(pendingCompanion(records)).toBeNull()
  })

  it('a refused companion stays refused, one active at a time', () => {
    let records = recordHello(recordHello([], 'ext-a', hello, 1), 'ext-b', hello, 1)
    records = decideCompanion(records, 'ext-a', false)
    expect(recordHello(records, 'ext-a', hello, 3).find((r) => r.id === 'ext-a')?.approved).toBe(false)
    records = decideCompanion(decideCompanion(records, 'ext-b', true), 'ext-a', true)
    expect(records.map((r) => [r.id, r.approved])).toEqual([
      ['ext-a', true],
      ['ext-b', false],
    ])
  })
})

describe('companion responses', () => {
  it('parses lookups and updates, rejects malformed data', () => {
    expect(parseLookupResponse({ ok: true, result: { G1: { rating: 4, status: 'watching', favorite: false } } })).toEqual({
      G1: { rating: 4, status: 'watching', favorite: false },
    })
    expect(() => parseLookupResponse({ ok: true, result: { G1: { rating: 9, status: null, favorite: false } } })).toThrow()
    expect(() => parseLookupResponse({ ok: false, error: 'Hors ligne' })).toThrow('Hors ligne')
    expect(() => parseLookupResponse(undefined)).toThrow()
    expect(parseUpdateResponse({ ok: true, result: { rating: null, status: null, favorite: true } })).toEqual({ rating: null, status: null, favorite: true })
  })
})

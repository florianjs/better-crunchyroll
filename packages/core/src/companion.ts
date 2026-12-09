import { z } from 'zod'
import type { CrEntryPatch, CrEntryState } from './integration'
import type { CrItem } from './lists/crLists'

/**
 * Companion protocol: another extension (a ratings tracker, a watch log...) shows its own ratings and statuses in the
 * lists view. Plain `runtime.sendMessage` between extensions: the browser tells each side the sender's extension id,
 * and a companion is only used once the user allowed it. See PROTOCOL.md.
 */
export const COMPANION_PROTOCOL = 1

/** Companion → Better Crunchyroll, whenever it starts or sees crunchyroll.com: "I am here, here is what I can do". */
export const companionHelloSchema = z.object({
  type: z.literal('bcr:hello'),
  protocol: z.literal(COMPANION_PROTOCOL),
  name: z.string().trim().min(1).max(40),
  statuses: z.array(z.object({ value: z.string().min(1).max(40), label: z.string().min(1).max(40) })).max(20),
})
export type CompanionHello = z.infer<typeof companionHelloSchema>

/** What a companion receives about a show: enough to create it on its side. */
export interface CompanionSeries {
  seriesId: string
  title: string
  url: string
  posterUrl: string | null
  description: string
  categories: string[]
  year: number | null
  rating: number | null
}

/** Better Crunchyroll → companion. */
export type CompanionRequest =
  | { type: 'bcr:lookup'; protocol: typeof COMPANION_PROTOCOL; seriesIds: string[] }
  | { type: 'bcr:update'; protocol: typeof COMPANION_PROTOCOL; series: CompanionSeries; patch: CrEntryPatch }

export type CompanionResponse<T> = { ok: true; result: T } | { ok: false; error: string }

const entryStateSchema = z.object({
  rating: z.int().min(1).max(5).nullable(),
  status: z.string().max(40).nullable(),
  favorite: z.boolean(),
})
const lookupResultSchema = z.record(z.string(), entryStateSchema)
const responseSchema = z.union([z.object({ ok: z.literal(true), result: z.unknown() }), z.object({ ok: z.literal(false), error: z.string() })])

/** A companion's answer to a lookup: anything malformed is an error, never trusted data. */
export function parseLookupResponse(raw: unknown): Record<string, CrEntryState> {
  const res = responseSchema.parse(raw)
  if (!res.ok) throw new Error(res.error)
  return lookupResultSchema.parse(res.result)
}

export function parseUpdateResponse(raw: unknown): CrEntryState {
  const res = responseSchema.parse(raw)
  if (!res.ok) throw new Error(res.error)
  return entryStateSchema.parse(res.result)
}

export function companionSeries(item: CrItem, url: string): CompanionSeries {
  const s = item.series
  return {
    seriesId: item.seriesId,
    title: s?.title || item.title,
    url,
    posterUrl: s?.posterUrl ?? item.posterUrl,
    description: (s?.description ?? '').slice(0, 5000),
    categories: (s?.categories ?? []).slice(0, 30),
    year: s?.year ?? null,
    rating: s?.rating ?? null,
  }
}

/** A companion as Better Crunchyroll remembers it. `approved`: null = waiting for the user. */
export interface CompanionRecord {
  id: string
  name: string
  statuses: CompanionHello['statuses']
  approved: boolean | null
  lastSeen: number
}

/** A hello updates what the companion says about itself, never the user's decision. */
export function recordHello(records: CompanionRecord[], senderId: string, hello: CompanionHello, now: number): CompanionRecord[] {
  const known = records.find((r) => r.id === senderId)
  const next: CompanionRecord = { id: senderId, name: hello.name, statuses: hello.statuses, approved: known?.approved ?? null, lastSeen: now }
  return known ? records.map((r) => (r.id === senderId ? next : r)) : [...records, next]
}

export function decideCompanion(records: CompanionRecord[], id: string, approved: boolean): CompanionRecord[] {
  // one companion at a time: allowing one leaves the others aside
  return records.map((r) => (r.id === id ? { ...r, approved } : approved && r.approved ? { ...r, approved: false } : r))
}

export const activeCompanion = (records: CompanionRecord[]) => records.find((r) => r.approved === true) ?? null
export const pendingCompanion = (records: CompanionRecord[]) => (activeCompanion(records) ? null : (records.find((r) => r.approved === null) ?? null))

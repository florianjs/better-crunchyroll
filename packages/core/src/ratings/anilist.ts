import { z } from 'zod'
import { titleMatches } from '../api/crunchyrollApi'

/**
 * AniList community scores (https://anilist.co, free GraphQL API, no key). The extension's background fetches them:
 * only titles and years of the shows on screen are sent, cached for a week.
 */
export const ANILIST_URL = 'https://graphql.anilist.co'
/** Shows per request (one aliased search each): AniList allows ~30 requests a minute. */
export const ANILIST_BATCH = 12
export const ANILIST_TTL = 7 * 86_400_000
export const ANILIST_MISS_TTL = 3 * 86_400_000

export interface ExternalQuery {
  id: string
  title: string
  year: number | null
}

/** Score /100 (null: found but not rated yet) and the AniList page. */
export interface ExternalRating {
  score: number | null
  url: string
}

export interface CachedRating {
  rating: ExternalRating | null
  at: number
}

/** Where the view gets external scores from (the extension's background, which holds the cache). */
export interface ExternalRatings {
  name: string
  lookup(queries: ExternalQuery[]): Promise<Record<string, ExternalRating | null>>
}

const queriesSchema = z.array(z.object({ id: z.string().max(40), title: z.string().max(300), year: z.number().nullable() })).max(500)
const ratingsSchema = z.record(z.string(), z.object({ score: z.number().nullable(), url: z.string().url() }).nullable())

/** Validates queries received in a message. */
export function parseExternalQueries(raw: unknown): ExternalQuery[] | null {
  const r = queriesSchema.safeParse(raw)
  return r.success ? r.data : null
}

/** Validates ratings received in a message ({} when malformed). */
export function parseExternalRatings(raw: unknown): Record<string, ExternalRating | null> {
  const r = ratingsSchema.safeParse(raw)
  return r.success ? r.data : {}
}

export function isFresh(entry: CachedRating | undefined, now: number): entry is CachedRating {
  return !!entry && now - entry.at < (entry.rating ? ANILIST_TTL : ANILIST_MISS_TTL)
}

/** One query, one aliased search per show (`q0`, `q1`...). */
export function anilistQuery(batch: ExternalQuery[]): { query: string; variables: Record<string, string> } {
  const fields = 'id siteUrl averageScore meanScore seasonYear startDate { year } title { romaji english native } synonyms'
  const vars = batch.map((_, i) => `$s${i}: String`).join(', ')
  const body = batch.map((_, i) => `q${i}: Page(perPage: 4) { media(search: $s${i}, type: ANIME, sort: SEARCH_MATCH) { ${fields} } }`).join(' ')
  return { query: `query (${vars}) { ${body} }`, variables: Object.fromEntries(batch.map((q, i) => [`s${i}`, q.title])) }
}

const mediaSchema = z.object({
  id: z.number(),
  siteUrl: z.string().optional(),
  averageScore: z.number().nullish(),
  meanScore: z.number().nullish(),
  seasonYear: z.number().nullish(),
  startDate: z.object({ year: z.number().nullish() }).nullish(),
  title: z.object({ romaji: z.string().nullish(), english: z.string().nullish(), native: z.string().nullish() }).nullish(),
  synonyms: z.array(z.string()).nullish(),
})
type Media = z.infer<typeof mediaSchema>

const responseSchema = z.object({ data: z.record(z.string(), z.object({ media: z.array(z.unknown()) }).nullish()).nullish() })

const yearOf = (m: Media) => m.seasonYear ?? m.startDate?.year ?? null
const namesOf = (m: Media) => [m.title?.english, m.title?.romaji, m.title?.native, ...(m.synonyms ?? [])].filter((t): t is string => !!t)

/**
 * The AniList entry of a show: a result whose title matches, the closest in year; else the first result if it
 * started the same year (± 1), as Crunchyroll titles are often translated. Null when nothing is convincing.
 */
export function bestMatch(results: Media[], query: ExternalQuery): Media | null {
  const gap = (m: Media) => (query.year != null && yearOf(m) != null ? Math.abs((yearOf(m) as number) - query.year) : 5)
  const titled = results.filter((m) => namesOf(m).some((n) => titleMatches(n, query.title)))
  if (titled.length) return [...titled].sort((a, b) => gap(a) - gap(b))[0] ?? null
  const first = results[0]
  return first && query.year != null && gap(first) <= 1 ? first : null
}

/** Ratings of a batch, by show id (null: not found on AniList). */
export function parseAnilist(raw: unknown, batch: ExternalQuery[]): Record<string, ExternalRating | null> {
  const data = responseSchema.safeParse(raw).data?.data ?? {}
  const out: Record<string, ExternalRating | null> = {}
  batch.forEach((q, i) => {
    const results = (data[`q${i}`]?.media ?? []).flatMap((m) => {
      const r = mediaSchema.safeParse(m)
      return r.success ? [r.data] : []
    })
    const m = bestMatch(results, q)
    out[q.id] = m ? { score: m.averageScore ?? m.meanScore ?? null, url: m.siteUrl ?? `https://anilist.co/anime/${m.id}` } : null
  })
  return out
}

export type RatingTone = 'great' | 'good' | 'mixed' | 'bad'

/** Colour class of a rating. Crunchyroll averages crowd between 4 and 5, hence tighter steps. */
export function ratingTone(value: number, source: 'crunchyroll' | 'anilist'): RatingTone {
  const steps = source === 'crunchyroll' ? [4.7, 4.4, 4.0] : [80, 70, 60]
  if (value >= (steps[0] as number)) return 'great'
  if (value >= (steps[1] as number)) return 'good'
  if (value >= (steps[2] as number)) return 'mixed'
  return 'bad'
}

/** Colours of the tones, readable on Crunchyroll's black and #272727. */
export const TONE_COLORS: Record<RatingTone, string> = { great: '#3ccf7a', good: '#b5d334', mixed: '#f5b13d', bad: '#ff5f57' }

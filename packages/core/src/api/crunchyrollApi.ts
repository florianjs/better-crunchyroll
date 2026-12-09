import { z } from 'zod'
import { normalizeTitle } from './titles'

/** Crunchyroll account caps (checked on the site, 2026-12). */
export const CR_LIST_LIMIT = 10
export const CR_LIST_ITEM_LIMIT = 100
/** Ids per `cms/objects/{ids}` call (the site itself sends ~100; keep URLs short). */
export const CR_OBJECTS_CHUNK = 50

export interface CrSeries {
  id: string
  title: string
  slug: string
  description: string
  posterUrl: string | null
  /** 16:9 key art, as in the native Crunchyroll lists. */
  thumbUrl: string | null
  audioLocales: string[]
  subtitleLocales: string[]
  categories: string[]
  seasons: number
  episodes: number
  year: number | null
  rating: number | null
  votes: number | null
}

export interface CrList {
  id: string
  title: string
  total: number
}

export interface CrListEntry {
  seriesId: string
  title: string
  posterUrl: string | null
  thumbUrl: string | null
}

export interface CrWatchlistEntry {
  seriesId: string
  title: string
  isFavorite: boolean
  fullyWatched: boolean
  neverWatched: boolean
}

/** One watched show, aggregated from its episodes in the watch history. */
export interface CrHistoryEntry {
  seriesId: string
  title: string
  /** ISO date of the most recent play. */
  lastWatchedAt: string | null
  /** Distinct episodes started / fully watched. */
  episodesSeen: number
  episodesCompleted: number
  /** Most recently played episode, e.g. "S2 E4". */
  lastEpisode: string | null
}

/** One play of an episode in the watch history (the audio versions of an episode are merged). */
export interface CrHistoryEpisode {
  /** Episode id of the most recent play (one audio version). */
  id: string
  /** Same episode whatever the audio version: `<series>:<season>:<number>`. */
  key: string
  seriesId: string
  seriesTitle: string
  title: string
  /** "S2 E4", null for specials without a number. */
  label: string | null
  slug: string
  thumbUrl: string | null
  playedAt: string | null
  /** Seconds watched in the most recent play. */
  playhead: number
  durationMs: number | null
  fullyWatched: boolean
}

/** Language preferences of the selected Crunchyroll profile. */
export interface CrProfilePrefs {
  audio: string | null
  subtitle: string | null
}

const imageSchema = z.object({ source: z.string(), width: z.number().optional() })
const imagesSchema = z
  .object({
    poster_tall: z.array(z.array(imageSchema)).optional(),
    poster_wide: z.array(z.array(imageSchema)).optional(),
    thumbnail: z.array(z.array(imageSchema)).optional(),
  })
  .optional()

const numberish = z.union([z.number(), z.string()]).transform((v) => Number(v))

const seriesSchema = z.object({
  id: z.string(),
  type: z.string().optional(),
  title: z.string().default(''),
  slug_title: z.string().optional(),
  description: z.string().optional(),
  promo_description: z.string().optional(),
  images: imagesSchema,
  rating: z.object({ average: numberish.optional(), total: numberish.optional() }).optional(),
  series_metadata: z
    .object({
      audio_locales: z.array(z.string()).optional(),
      subtitle_locales: z.array(z.string()).optional(),
      tenant_categories: z.array(z.string()).optional(),
      season_count: z.number().optional(),
      episode_count: z.number().optional(),
      series_launch_year: z.number().optional(),
    })
    .optional(),
})

const episodePanelSchema = z.object({
  id: z.string(),
  type: z.string().optional(),
  title: z.string().default(''),
  slug_title: z.string().optional(),
  images: imagesSchema,
  episode_metadata: z
    .object({
      series_id: z.string(),
      series_title: z.string().default(''),
      season_number: z.number().optional(),
      episode_number: z.number().nullish(),
      episode: z.string().optional(),
      duration_ms: z.number().optional(),
    })
    .optional(),
})

const envelopeSchema = z.object({ data: z.array(z.unknown()).default([]) })

/** Smallest variant at least `minWidth` wide (cards), else the largest one. */
function pickImage(variants: z.infer<typeof imageSchema>[] | undefined, minWidth: number): string | null {
  if (!variants?.length) return null
  const sorted = [...variants].sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
  return (sorted.find((v) => (v.width ?? 0) >= minWidth) ?? sorted[sorted.length - 1])?.source ?? null
}

const pickPoster = (images: z.infer<typeof imagesSchema>) => pickImage(images?.poster_tall?.flat(), 240)
const pickThumb = (images: z.infer<typeof imagesSchema>) => pickImage(images?.poster_wide?.flat(), 320)

function itemsOf(raw: unknown): unknown[] {
  const parsed = envelopeSchema.safeParse(raw)
  return parsed.success ? parsed.data.data : []
}

/** A series object from `discover/browse`, `cms/objects` or `cms/series`. Episodes and movies give null. */
export function parseCrSeries(raw: unknown): CrSeries | null {
  const r = seriesSchema.safeParse(raw)
  if (!r.success) return null
  const s = r.data
  if (s.type && s.type !== 'series') return null
  const meta = s.series_metadata ?? {}
  const average = s.rating?.average
  return {
    id: s.id,
    title: s.title,
    slug: s.slug_title ?? '',
    description: s.description || s.promo_description || '',
    posterUrl: pickPoster(s.images),
    thumbUrl: pickThumb(s.images),
    audioLocales: meta.audio_locales ?? [],
    subtitleLocales: meta.subtitle_locales ?? [],
    categories: meta.tenant_categories ?? [],
    seasons: meta.season_count ?? 0,
    episodes: meta.episode_count ?? 0,
    year: meta.series_launch_year ?? null,
    rating: average != null && Number.isFinite(average) ? average : null,
    votes: s.rating?.total != null && Number.isFinite(s.rating.total) ? s.rating.total : null,
  }
}

export function parseCrSeriesList(raw: unknown): CrSeries[] {
  return dedupeById(itemsOf(raw).map(parseCrSeries).filter((s): s is CrSeries => s != null))
}

const listSchema = z.object({ list_id: z.string(), title: z.string(), total: z.number().default(0) })

export function parseCrLists(raw: unknown): CrList[] {
  return itemsOf(raw).flatMap((item) => {
    const r = listSchema.safeParse(item)
    return r.success ? [{ id: r.data.list_id, title: r.data.title, total: r.data.total }] : []
  })
}

/** Items of one Crunchylist: `{ data: [{ panel: <series> }] }` (or the series directly). */
export function parseCrListEntries(raw: unknown): CrListEntry[] {
  return itemsOf(raw).flatMap((item) => {
    const panel = z.object({ panel: z.unknown() }).safeParse(item)
    const r = seriesSchema.safeParse(panel.success ? panel.data.panel : item)
    return r.success ? [{ seriesId: r.data.id, title: r.data.title, posterUrl: pickPoster(r.data.images), thumbUrl: pickThumb(r.data.images) }] : []
  })
}

const watchlistItemSchema = z.object({
  panel: episodePanelSchema,
  is_favorite: z.boolean().default(false),
  fully_watched: z.boolean().default(false),
  never_watched: z.boolean().default(false),
})

/** Watchlist panels are usually the next episode: the series is in `episode_metadata`. */
export function parseCrWatchlist(raw: unknown): CrWatchlistEntry[] {
  const seen = new Set<string>()
  return itemsOf(raw).flatMap((item) => {
    const r = watchlistItemSchema.safeParse(item)
    if (!r.success) return []
    const p = r.data.panel
    const seriesId = p.episode_metadata?.series_id ?? p.id
    if (seen.has(seriesId)) return []
    seen.add(seriesId)
    return [
      {
        seriesId,
        title: p.episode_metadata?.series_title || p.title,
        isFavorite: r.data.is_favorite,
        fullyWatched: r.data.fully_watched,
        neverWatched: r.data.never_watched,
      },
    ]
  })
}

const historyItemSchema = z.object({
  panel: episodePanelSchema,
  date_played: z.string().optional(),
  playhead: z.number().optional(),
  fully_watched: z.boolean().default(false),
})

/**
 * The watch history (one row per play), one entry per episode, most recent first. Each audio version (VF, VO...) of an
 * episode has its own id: they are merged by season and number, and an episode is watched if any version was.
 */
export function parseCrHistoryEpisodes(raw: unknown): CrHistoryEpisode[] {
  const episodes = new Map<string, CrHistoryEpisode>()
  for (const item of itemsOf(raw)) {
    const r = historyItemSchema.safeParse(item)
    const meta = r.success ? r.data.panel.episode_metadata : undefined
    if (!r.success || !meta) continue
    const p = r.data.panel
    const number = meta.episode_number ?? meta.episode
    const hasNumber = number != null && number !== ''
    const key = `${meta.series_id}:${hasNumber ? `${meta.season_number ?? 0}:${number}` : p.id}`
    const playedAt = r.data.date_played ?? null
    const known = episodes.get(key)
    const episode: CrHistoryEpisode = {
      id: p.id,
      key,
      seriesId: meta.series_id,
      seriesTitle: meta.series_title,
      title: p.title,
      label: hasNumber ? `${meta.season_number ? `S${meta.season_number} ` : ''}E${number}` : null,
      slug: p.slug_title ?? '',
      thumbUrl: pickImage(p.images?.thumbnail?.flat(), 320),
      playedAt,
      playhead: r.data.playhead ?? 0,
      durationMs: meta.duration_ms ?? null,
      fullyWatched: r.data.fully_watched,
    }
    if (!known) episodes.set(key, episode)
    else {
      const newer = (playedAt ?? '') > (known.playedAt ?? '')
      episodes.set(key, { ...(newer ? episode : known), fullyWatched: known.fullyWatched || episode.fullyWatched })
    }
  }
  return [...episodes.values()].sort((a, b) => (b.playedAt ?? '').localeCompare(a.playedAt ?? ''))
}

/** Episodes grouped by show, most recently watched first. */
export function groupHistory(episodes: CrHistoryEpisode[]): CrHistoryEntry[] {
  const shows = new Map<string, CrHistoryEntry>()
  for (const e of episodes) {
    let show = shows.get(e.seriesId)
    if (!show) {
      show = { seriesId: e.seriesId, title: e.seriesTitle, lastWatchedAt: null, episodesSeen: 0, episodesCompleted: 0, lastEpisode: null }
      shows.set(e.seriesId, show)
    }
    show.episodesSeen++
    if (e.fullyWatched) show.episodesCompleted++
    if (e.playedAt && (!show.lastWatchedAt || e.playedAt > show.lastWatchedAt)) {
      show.lastWatchedAt = e.playedAt
      show.lastEpisode = e.label
    }
  }
  return [...shows.values()].sort((a, b) => (b.lastWatchedAt ?? '').localeCompare(a.lastWatchedAt ?? ''))
}

/** The watch history grouped by show, most recently watched first. */
export function parseCrHistory(raw: unknown): CrHistoryEntry[] {
  return groupHistory(parseCrHistoryEpisodes(raw))
}

const profileSchema = z.object({
  is_selected: z.boolean().optional(),
  preferred_content_audio_language: z.string().nullish(),
  preferred_content_subtitle_language: z.string().nullish(),
})

/** `accounts/v1/me/multiprofile` (or one profile): language preferences of the selected profile. */
export function parseCrProfilePrefs(raw: unknown): CrProfilePrefs {
  const list = z.object({ profiles: z.array(z.unknown()) }).safeParse(raw)
  const profiles = (list.success ? list.data.profiles : [raw]).flatMap((p) => {
    const r = profileSchema.safeParse(p)
    return r.success ? [r.data] : []
  })
  const p = profiles.find((x) => x.is_selected) ?? profiles[0]
  return { audio: p?.preferred_content_audio_language || null, subtitle: p?.preferred_content_subtitle_language || null }
}

export function hasAudio(series: Pick<CrSeries, 'audioLocales'>, locale = 'fr-FR'): boolean {
  return series.audioLocales.includes(locale)
}

export function hasSubtitles(series: Pick<CrSeries, 'subtitleLocales'>, locale: string): boolean {
  return series.subtitleLocales.includes(locale)
}

export function crEpisodeUrl(episode: Pick<CrHistoryEpisode, 'id' | 'slug'>, locale = 'fr'): string {
  return `https://www.crunchyroll.com/${locale}/watch/${episode.id}${episode.slug ? `/${episode.slug}` : ''}`
}

export function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>()
  return items.filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)))
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

export function crSeriesUrl(series: Pick<CrSeries, 'id' | 'slug'>, locale = 'fr'): string {
  return `https://www.crunchyroll.com/${locale}/series/${series.id}${series.slug ? `/${series.slug}` : ''}`
}

/**
 * Same show under another spelling? Exact normalized match, or a long enough title contained word-aligned in the
 * other ("Re:ZERO" vs "Re:ZERO -Starting Life in Another World-"). Short titles only match exactly.
 */
export function titleMatches(a: string, b: string): boolean {
  const x = normalizeTitle(a)
  const y = normalizeTitle(b)
  if (!x || !y) return false
  if (x === y) return true
  const [short, long] = x.length < y.length ? [x, y] : [y, x]
  return short.length >= 8 && ` ${long} `.includes(` ${short} `)
}

export interface CandidateFilter {
  audio?: string | null
  excludeIds?: Iterable<string>
  excludeTitles?: string[]
  minVotes?: number
}

/** Catalog → what is worth showing to the user (or to Claude): right audio, not seen, not already listed. */
export function filterCandidates(series: CrSeries[], filter: CandidateFilter): CrSeries[] {
  const ids = new Set(filter.excludeIds ?? [])
  const titles = filter.excludeTitles ?? []
  return dedupeById(series).filter(
    (s) =>
      (!filter.audio || hasAudio(s, filter.audio)) &&
      !ids.has(s.id) &&
      (s.votes ?? 0) >= (filter.minVotes ?? 0) &&
      !titles.some((t) => titleMatches(s.title, t)),
  )
}

/** One short line per series, so Claude can read hundreds of candidates. */
export function crCompactLine(s: CrSeries, descLength = 140): string {
  const rating = s.rating != null ? s.rating.toFixed(1) : '?'
  const desc = s.description.replace(/\s+/g, ' ').slice(0, descLength)
  return [s.id, s.title, `${rating} (${s.votes ?? 0})`, `${s.seasons}s/${s.episodes}ep`, s.categories.join(','), desc].join(' | ')
}

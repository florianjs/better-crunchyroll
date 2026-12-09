import { CR_LIST_ITEM_LIMIT, hasAudio, type CrHistoryEntry, type CrListEntry, type CrSeries } from '../api/crunchyrollApi'
import { normalizeTitle } from '../api/titles'

/** A show as displayed in the lists view (any tab). */
export interface CrItem {
  seriesId: string
  title: string
  posterUrl: string | null
  /** 16:9 key art (rows), the poster being for the grid. */
  thumbUrl: string | null
  /** Full catalog object, once loaded (audio, rating, episodes...). */
  series: CrSeries | null
  /** Ids of the Crunchylists holding it. */
  lists: string[]
  inWatchlist: boolean
  isFavorite: boolean
  history: CrHistoryEntry | null
}

export const CR_PROGRESS = ['all', 'unseen', 'started', 'finished'] as const
export type CrProgress = (typeof CR_PROGRESS)[number]

export const CR_MEMBERSHIP = ['any', 'none', 'several'] as const
export type CrMembership = (typeof CR_MEMBERSHIP)[number]

export interface CrItemFilter {
  q?: string
  /** Only shows with this audio track (e.g. "fr-FR"). */
  audio?: string | null
  genre?: string | null
  progress?: CrProgress
  membership?: CrMembership
  favoritesOnly?: boolean
}

export const CR_SORTS = ['manual', 'title', 'rating', 'year', 'watched'] as const
export type CrSort = (typeof CR_SORTS)[number]

export const CR_SORT_LABELS: Record<CrSort, string> = {
  manual: 'Ordre de la liste',
  title: 'Titre',
  rating: 'Note Crunchyroll',
  year: 'Année',
  watched: 'Vu récemment',
}

/** seriesId → ids of the lists that hold it. */
export function buildMembership(entriesByList: Record<string, CrListEntry[]>): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const [listId, entries] of Object.entries(entriesByList)) {
    for (const e of entries) out.set(e.seriesId, [...(out.get(e.seriesId) ?? []), listId])
  }
  return out
}

/** Watched status of a show: finished when every known episode was fully watched. */
export function progressOf(item: Pick<CrItem, 'history' | 'series'>): Exclude<CrProgress, 'all'> {
  const h = item.history
  if (!h || h.episodesSeen === 0) return 'unseen'
  const total = item.series?.episodes ?? 0
  return total > 0 && h.episodesCompleted >= total ? 'finished' : 'started'
}

export function filterCrItems(items: CrItem[], filter: CrItemFilter): CrItem[] {
  const q = normalizeTitle(filter.q ?? '')
  return items.filter((item) => {
    if (q && !normalizeTitle(item.title).includes(q)) return false
    if (filter.audio && !(item.series && hasAudio(item.series, filter.audio))) return false
    if (filter.genre && !item.series?.categories.includes(filter.genre)) return false
    if (filter.favoritesOnly && !item.isFavorite) return false
    if (filter.progress && filter.progress !== 'all' && progressOf(item) !== filter.progress) return false
    if (filter.membership === 'none' && item.lists.length > 0) return false
    if (filter.membership === 'several' && item.lists.length < 2) return false
    return true
  })
}

/** Stable sort; "manual" keeps the source order (Crunchylist order, watchlist date added, history recency). */
export function sortCrItems(items: CrItem[], sort: CrSort): CrItem[] {
  if (sort === 'manual') return [...items]
  const key: Record<Exclude<CrSort, 'manual'>, (i: CrItem) => number | string> = {
    title: (i) => normalizeTitle(i.title),
    rating: (i) => -(i.series?.rating ?? -1),
    year: (i) => -(i.series?.year ?? 0),
    watched: (i) => -(i.history?.lastWatchedAt ? Date.parse(i.history.lastWatchedAt) : 0),
  }
  const k = key[sort]
  return items
    .map((item, index) => ({ item, index, v: k(item) }))
    .sort((a, b) => (a.v < b.v ? -1 : a.v > b.v ? 1 : a.index - b.index))
    .map((x) => x.item)
}

/** Genres present in the items, most frequent first. */
export function genresOf(items: CrItem[]): string[] {
  const count = new Map<string, number>()
  for (const i of items) for (const g of i.series?.categories ?? []) count.set(g, (count.get(g) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([g]) => g)
}

export interface PositionOp {
  id: string
  location: 'before' | 'after'
  ref: string
}

/**
 * Moves `moving` (kept in their current relative order) so they land just before `order[targetIndex]`
 * (`targetIndex === order.length` = at the end). Returns the new order and the Crunchyroll position calls to make.
 */
export function planReorder(order: string[], moving: string[], targetIndex: number): { order: string[]; ops: PositionOp[] } {
  const movingSet = new Set(moving)
  const block = order.filter((id) => movingSet.has(id))
  const rest = order.filter((id) => !movingSet.has(id))
  const insertAt = order.slice(0, Math.max(0, Math.min(targetIndex, order.length))).filter((id) => !movingSet.has(id)).length
  const next = [...rest.slice(0, insertAt), ...block, ...rest.slice(insertAt)]
  if (!block.length || !rest.length || next.every((id, i) => id === order[i])) return { order: next, ops: [] }
  const ops: PositionOp[] = block.map((id, i) => {
    if (i > 0) return { id, location: 'after', ref: block[i - 1] as string }
    return insertAt < rest.length
      ? { id, location: 'before', ref: rest[insertAt] as string }
      : { id, location: 'after', ref: rest[rest.length - 1] as string }
  })
  return { order: next, ops }
}

/** What copying a selection into a list will do, given the list's current content and the 100-item cap. */
export function planCopy(selection: string[], target: string[], limit = CR_LIST_ITEM_LIMIT): { add: string[]; already: string[]; overflow: string[] } {
  const present = new Set(target)
  const add: string[] = []
  const already: string[] = []
  const overflow: string[] = []
  for (const id of new Set(selection)) {
    if (present.has(id)) already.push(id)
    else if (present.size + add.length >= limit) overflow.push(id)
    else add.push(id)
  }
  return { add, already, overflow }
}

/** "aujourd'hui", "hier", "il y a 5 j", "il y a 3 mois", "il y a 2 ans". */
export function relativeDays(iso: string | null, now = Date.now()): string | null {
  if (!iso) return null
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return null
  const days = Math.floor((now - t) / 86_400_000)
  if (days <= 0) return "aujourd'hui"
  if (days === 1) return 'hier'
  if (days < 45) return `il y a ${days} j`
  if (days < 365) return `il y a ${Math.round(days / 30)} mois`
  const years = Math.round(days / 365)
  return `il y a ${years} an${years > 1 ? 's' : ''}`
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

/** Section of the episode history a play falls in: "Aujourd'hui", "Hier", "Cette semaine", "novembre 2026". */
export function dayBucket(iso: string | null, now = Date.now()): string {
  if (!iso) return 'Date inconnue'
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return 'Date inconnue'
  const day = (ms: number) => {
    const d = new Date(ms)
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  }
  const days = Math.round((day(now) - day(t)) / 86_400_000)
  if (days <= 0) return "Aujourd'hui"
  if (days === 1) return 'Hier'
  if (days < 7) return 'Cette semaine'
  const d = new Date(t)
  const n = new Date(now)
  if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth()) return 'Ce mois-ci'
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

/** Consecutive groups of items sharing a key, in order. */
export function groupConsecutive<T>(items: T[], key: (item: T) => string): { key: string; items: T[] }[] {
  const out: { key: string; items: T[] }[] = []
  for (const item of items) {
    const k = key(item)
    const last = out[out.length - 1]
    if (last && last.key === k) last.items.push(item)
    else out.push({ key: k, items: [item] })
  }
  return out
}

/** "24 min", "1 h 05". */
export function formatMinutes(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`
}

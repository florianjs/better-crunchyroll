import { buildPicksPrompt, buildTaste, parsePicksAnswer, pickCandidates } from '../ai/picks'
import { CR_LIST_ITEM_LIMIT, crCompactLine, filterCandidates, type CrList, type CrSeries } from './crunchyrollApi'
import { resolveAudio } from './languages'
import { normalizeTitle } from './titles'
import type { CrAsyncMethods } from './crRpc'

type AsyncApi = Pick<CrAsyncMethods, 'lists' | 'listEntries' | 'createList' | 'addToList' | 'history' | 'browse'>
type PicksApi = AsyncApi & Pick<CrAsyncMethods, 'profile' | 'watchlist' | 'series'>

export interface PepitesParams {
  count?: number
  /** dub (default): only shows with the audio track; any: subtitles are fine. */
  audioMode?: 'dub' | 'any'
  /** Audio locale; default: the profile's. */
  audio?: string
  list?: string
  wishes?: string
}

export const PEPITES_LIST = 'Pépites IA'

/**
 * For a browser agent running JS on crunchyroll.com (`await betterCr.pepites()`): the user's tastes and a catalogue of
 * candidates, as one prompt. `addPicks` then takes the answer.
 */
export async function pepites(api: PicksApi, params: PepitesParams = {}, pathname = '/'): Promise<{ prompt: string; candidates: string[] }> {
  const profile = await api.profile().catch(() => ({ audio: null, subtitle: null }))
  const audio = resolveAudio(params.audio, profile.audio, pathname)
  const audioMode = params.audioMode ?? 'dub'
  const [history, watchlist, lists] = await Promise.all([api.history(), api.watchlist(), api.lists()])
  const entries = (await Promise.all(lists.map((l) => api.listEntries(l.id)))).flat()
  const planned = [...watchlist.map((w) => ({ seriesId: w.seriesId, title: w.title })), ...entries.map((e) => ({ seriesId: e.seriesId, title: e.title }))]
  const favorites = watchlist.filter((w) => w.isFavorite).map((w) => w.seriesId)
  const series: Record<string, CrSeries> = {}
  for (const s of await api.series([...history.map((h) => h.seriesId), ...favorites])) series[s.id] = s
  const catalogue = await api.browse({ dubbed: audioMode === 'dub', max: 1000 })
  const known = [...history.map((h) => h.seriesId), ...planned.map((p) => p.seriesId)]
  const candidates = pickCandidates(catalogue, { audio, audioMode, subtitle: profile.subtitle, knownIds: known })
  const taste = buildTaste({ audio, audioMode, subtitle: profile.subtitle, history, favorites, planned, series })
  const prompt = buildPicksPrompt({ taste, candidates, count: params.count ?? 10, listTitle: params.list ?? PEPITES_LIST, wishes: params.wishes, mode: 'agent' })
  return { prompt, candidates: candidates.map((s) => s.id) }
}

/**
 * Adds the AI's picks to a Crunchylist (created if needed). `answer`: the JSON (text or object) or ids. Ids unknown to
 * Crunchyroll are skipped.
 */
export async function addPicks(api: PicksApi, answer: unknown, listTitle?: string): Promise<{ list: string; report: string[] }> {
  const text = typeof answer === 'string' ? answer : JSON.stringify(Array.isArray(answer) ? { picks: answer } : answer)
  const loose = parsePicksAnswer(text, [...text.matchAll(/G[A-Z0-9]{7,11}/gi)].map((m) => m[0].toUpperCase()))
  const existing = new Set((await api.series(loose.picks.map((p) => p.id))).map((s) => s.id))
  const ids = loose.picks.map((p) => p.id).filter((id) => existing.has(id))
  const result = await addMany(api, listTitle ?? loose.list ?? PEPITES_LIST, ids, { create: true })
  const missing = loose.picks.filter((p) => !existing.has(p.id)).map((p) => `${p.id} inconnu de Crunchyroll`)
  return { list: result.list, report: [...result.report, ...missing] }
}

export interface CandidatesParams {
  categories?: string[]
  /** Audio track required (default fr-FR). null = any. */
  audio?: string | null
  excludeTitles?: string[]
  excludeIds?: string[]
  /** Skip what is already in a Crunchylist. */
  excludeInLists?: boolean
  /** Skip what appears in the watch history. */
  excludeHistory?: boolean
  minVotes?: number
  max?: number
  /** Return objects instead of compact text. */
  raw?: boolean
  descLength?: number
}

export async function findList(api: AsyncApi, titleOrId: string): Promise<CrList | null> {
  const key = normalizeTitle(titleOrId)
  return (await api.lists()).find((l) => l.id === titleOrId || normalizeTitle(l.title) === key) ?? null
}

/** Catalog search for Claude: one compact line per series (or objects with `raw`). */
export async function candidates(api: AsyncApi, params: CandidatesParams = {}): Promise<string | CrSeries[]> {
  const audio = params.audio === undefined ? 'fr-FR' : params.audio
  const pool: CrSeries[] = []
  for (const categories of params.categories?.length ? params.categories : [undefined]) {
    pool.push(...(await api.browse({ categories, dubbed: audio != null, max: params.max })))
  }
  const excludeIds = new Set(params.excludeIds ?? [])
  if (params.excludeInLists) {
    for (const list of await api.lists()) for (const e of await api.listEntries(list.id)) excludeIds.add(e.seriesId)
  }
  if (params.excludeHistory) for (const h of await api.history()) excludeIds.add(h.seriesId)
  const kept = filterCandidates(pool, { audio, excludeIds, excludeTitles: params.excludeTitles, minVotes: params.minVotes })
  if (params.raw) return kept
  return `${kept.length} candidats\n${kept.map((s) => crCompactLine(s, params.descLength)).join('\n')}`
}

/** Adds series in order (creating the list if asked), skips those already there, respects the 100-item cap. */
export async function addMany(
  api: AsyncApi,
  listTitle: string,
  seriesIds: string[],
  options: { create?: boolean } = {},
): Promise<{ list: string; report: string[] }> {
  let list = await findList(api, listTitle)
  if (!list && options.create) list = await api.createList(listTitle)
  if (!list) throw new Error(`Liste introuvable : ${listTitle} (passer { create: true })`)
  const present = new Set((await api.listEntries(list.id)).map((e) => e.seriesId))
  const report: string[] = []
  for (const id of seriesIds) {
    if (present.has(id)) {
      report.push(`${id} déjà présent`)
      continue
    }
    if (present.size >= CR_LIST_ITEM_LIMIT) {
      report.push(`${id} ignoré : liste pleine (${CR_LIST_ITEM_LIMIT})`)
      continue
    }
    try {
      await api.addToList(list.id, id)
      present.add(id)
      report.push(`${id} ajouté`)
    } catch (error) {
      report.push(`${id} ERREUR ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return { list: list.title, report }
}

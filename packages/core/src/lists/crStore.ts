import { computed, reactive, shallowRef } from 'vue'
import {
  chunk,
  CR_LIST_LIMIT,
  groupHistory,
  type CrHistoryEntry,
  type CrHistoryEpisode,
  type CrList,
  type CrListEntry,
  type CrProfilePrefs,
  type CrSeries,
  type CrWatchlistEntry,
} from '../api/crunchyrollApi'
import type { CrAsyncMethods } from '../api/crRpc'
import type { CrEntryPatch, CrEntryState, CrIntegration } from '../integration'
import type { ExternalRating, ExternalRatings } from '../ratings/anilist'
import { buildMembership, planCopy, planReorder, type CrItem } from './crLists'

/** Set once by `startCrLists`: the RPC client of this extension and its optional integration. */
let crClient: CrAsyncMethods = new Proxy({} as CrAsyncMethods, {
  get: () => () => Promise.reject(new Error('Client Crunchyroll non configuré.')),
})
/** Ratings / statuses provider; reactive: a companion allowed while the view is open shows up at once. */
export const integrationRef = shallowRef<CrIntegration | null>(null)
/** External scores (AniList); null when not available or turned off. */
export const externalRef = shallowRef<ExternalRatings | null>(null)
let externalProvider: ExternalRatings | null = null

export function configureCrStore(options: { client: CrAsyncMethods; integration?: CrIntegration | null; external?: ExternalRatings | null }) {
  crClient = options.client
  integrationRef.value = options.integration ?? null
  externalProvider = options.external ?? null
}

/** Turns the external scores on or off (preference of the view); on: loads them for every show known. */
export async function setExternalEnabled(enabled: boolean) {
  const next = enabled ? externalProvider : null
  if (externalRef.value === next) return
  externalRef.value = next
  if (next && state.loaded) await loadExternal(allIds())
}

/** Switches the integration and loads its state for every show already on screen. */
export async function setIntegration(next: CrIntegration | null) {
  integrationRef.value = next
  state.ratings = {}
  state.integrationError = null
  if (next && state.loaded) await loadIntegration(allIds())
}

export type CrTab = { kind: 'watchlist' } | { kind: 'favorites' } | { kind: 'history' } | { kind: 'list'; id: string }

export const sameTab = (a: CrTab, b: CrTab) => a.kind === b.kind && (a.kind !== 'list' || (b.kind === 'list' && a.id === b.id))

interface Toast {
  id: number
  text: string
  error?: boolean
}

const state = reactive({
  loading: false,
  loaded: false,
  error: null as string | null,
  lists: [] as CrList[],
  entries: {} as Record<string, CrListEntry[]>,
  watchlist: [] as CrWatchlistEntry[],
  history: [] as CrHistoryEntry[],
  /** Watch history, one entry per episode, latest first. */
  episodes: [] as CrHistoryEpisode[],
  historyLoaded: false,
  /** Language preferences of the Crunchyroll profile (null until known). */
  profile: null as CrProfilePrefs | null,
  series: {} as Record<string, CrSeries>,
  /** External scores by series id (null: not found there). */
  external: {} as Record<string, ExternalRating | null>,
  /** Ratings / statuses of the integration, by series id. */
  ratings: {} as Record<string, CrEntryState>,
  integrationError: null as string | null,
  historyError: null as string | null,
  busy: 0,
  toasts: [] as Toast[],
})

let toastId = 0
export function toast(text: string, error = false) {
  const t = { id: ++toastId, text, error }
  state.toasts.push(t)
  setTimeout(() => (state.toasts = state.toasts.filter((x) => x.id !== t.id)), error ? 7000 : 3500)
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

async function withBusy<T>(fn: () => Promise<T>): Promise<T | undefined> {
  state.busy++
  try {
    return await fn()
  } catch (e) {
    toast(message(e), true)
    return undefined
  } finally {
    state.busy--
  }
}

const membership = computed(() => buildMembership(state.entries))
const watchMap = computed(() => new Map(state.watchlist.map((w) => [w.seriesId, w])))
const historyMap = computed(() => new Map(state.history.map((h) => [h.seriesId, h])))

function entryOf(id: string): CrListEntry | undefined {
  for (const entries of Object.values(state.entries)) {
    const e = entries.find((x) => x.seriesId === id)
    if (e) return e
  }
  return undefined
}

/** Every show known to the view (lists, watchlist, history). */
function allIds(): string[] {
  return [...new Set([...state.watchlist.map((w) => w.seriesId), ...Object.values(state.entries).flat().map((e) => e.seriesId), ...state.history.map((h) => h.seriesId)])]
}

function titleOf(id: string): string {
  return state.series[id]?.title || watchMap.value.get(id)?.title || historyMap.value.get(id)?.title || entryOf(id)?.title || id
}

export function toItem(id: string): CrItem {
  const w = watchMap.value.get(id)
  const s = state.series[id] ?? null
  return {
    seriesId: id,
    title: titleOf(id),
    posterUrl: s?.posterUrl ?? entryOf(id)?.posterUrl ?? null,
    thumbUrl: s?.thumbUrl ?? entryOf(id)?.thumbUrl ?? null,
    series: s,
    lists: membership.value.get(id) ?? [],
    inWatchlist: !!w,
    isFavorite: !!w?.isFavorite,
    history: historyMap.value.get(id) ?? null,
  }
}

/** Ids of a tab in their native order. */
export function tabIds(tab: CrTab): string[] {
  switch (tab.kind) {
    case 'watchlist':
      return state.watchlist.map((w) => w.seriesId)
    case 'favorites':
      return state.watchlist.filter((w) => w.isFavorite).map((w) => w.seriesId)
    case 'history':
      return state.history.map((h) => h.seriesId)
    case 'list':
      return (state.entries[tab.id] ?? []).map((e) => e.seriesId)
  }
}

async function loadSeries(ids: string[]) {
  const missing = [...new Set(ids)].filter((id) => !state.series[id])
  if (!missing.length) return
  for (const s of await crClient.series(missing)) state.series[s.id] = s
}

async function loadIntegration(ids: string[]) {
  const integration = integrationRef.value
  if (!integration) return
  try {
    Object.assign(state.ratings, await integration.lookup([...new Set(ids)]))
    state.integrationError = null
  } catch (e) {
    state.integrationError = message(e)
  }
}

const EXTERNAL_CHUNK = 24
/** AniList rate limit: a refused batch is asked again a minute later, a few times. */
const EXTERNAL_RETRY_MS = 65_000
const EXTERNAL_ATTEMPTS = 5
const externalInFlight = new Set<string>()

/** External scores of these shows (those on screen first: call it with them). */
export async function loadExternal(ids: string[], attempt = 0) {
  const provider = externalRef.value
  if (!provider) return
  const missing = [...new Set(ids)].filter((id) => !(id in state.external) && state.series[id] && !externalInFlight.has(id))
  if (!missing.length) return
  for (const id of missing) externalInFlight.add(id)
  const left: string[] = []
  try {
    for (const part of chunk(missing, EXTERNAL_CHUNK)) {
      if (externalRef.value !== provider) return
      const queries = part.map((id) => ({ id, title: titleOf(id), year: state.series[id]?.year ?? null }))
      const found = await provider.lookup(queries).catch(() => ({}))
      Object.assign(state.external, found)
      left.push(...part.filter((id) => !(id in found)))
    }
  } finally {
    for (const id of missing) externalInFlight.delete(id)
  }
  if (!left.length) return
  if (attempt + 1 < EXTERNAL_ATTEMPTS) setTimeout(() => loadExternal(left, attempt + 1), EXTERNAL_RETRY_MS)
  // given up: no endless placeholder
  else for (const id of left) state.external[id] ??= null
}

async function loadEntries(listId: string) {
  state.entries[listId] = await crClient.listEntries(listId)
}

export async function load() {
  if (state.loading) return
  state.loading = true
  state.error = null
  try {
    crClient.profile().then(
      (p) => (state.profile = p),
      () => (state.profile ??= { audio: null, subtitle: null }),
    )
    const [lists, watchlist] = await Promise.all([crClient.lists(), crClient.watchlist()])
    state.lists = lists
    state.watchlist = watchlist
    await Promise.all(lists.map((l) => loadEntries(l.id)))
    state.loaded = true
    const inLists = [...watchlist.map((w) => w.seriesId), ...Object.values(state.entries).flat().map((e) => e.seriesId)]
    // details (VF, episodes...), integration state and the history (10 pages, slow) load side by side;
    // a failing history must not hide the rest
    const history = crClient.historyEpisodes().then(
      async (episodes) => {
        state.episodes = episodes
        state.history = groupHistory(episodes)
        state.historyError = null
        state.historyLoaded = true
        const ids = state.history.map((x) => x.seriesId)
        await Promise.all([loadSeries(ids), loadIntegration(ids)])
        await loadExternal(ids)
      },
      (e: unknown) => {
        state.historyError = message(e)
        state.historyLoaded = true
      },
    )
    await Promise.all([loadSeries(inLists).then(() => loadExternal(inLists)), loadIntegration(inLists), history])
  } catch (e) {
    // once the lists are shown, a failing detail call must not replace them with an error page
    if (state.loaded) toast(message(e), true)
    else state.error = message(e)
  } finally {
    state.loading = false
  }
}

/** Catalogue of the site (for the AI picks): kept in `state.series` so the picks can be shown at once. */
export async function fetchCatalogue(dubbed: boolean, max = 1000): Promise<CrSeries[]> {
  const found = await crClient.browse({ dubbed, max })
  for (const s of found) state.series[s.id] ??= s
  return found
}

/** Ids of every show the user already knows (history, watchlist, Crunchylists). */
export function knownIds(): string[] {
  return allIds()
}

function listTitle(id: string) {
  return state.lists.find((l) => l.id === id)?.title ?? 'la liste'
}

function syncTotals() {
  for (const l of state.lists) l.total = state.entries[l.id]?.length ?? l.total
}

function entryFor(id: string): CrListEntry {
  const s = state.series[id]
  return { seriesId: id, title: titleOf(id), posterUrl: s?.posterUrl ?? null, thumbUrl: s?.thumbUrl ?? null }
}

export async function copyTo(listId: string, ids: string[], quiet = false) {
  return withBusy(async () => {
    const plan = planCopy(ids, tabIds({ kind: 'list', id: listId }))
    for (const id of plan.add) {
      await crClient.addToList(listId, id)
      state.entries[listId] = [...(state.entries[listId] ?? []), entryFor(id)]
    }
    syncTotals()
    if (!quiet) {
      const parts = [`${plan.add.length} ajoutée(s) à ${listTitle(listId)}`]
      if (plan.already.length) parts.push(`${plan.already.length} déjà dedans`)
      if (plan.overflow.length) parts.push(`${plan.overflow.length} refusée(s) : liste pleine`)
      toast(parts.join(' · '), plan.overflow.length > 0)
    }
    return plan
  })
}

export async function removeFromList(listId: string, ids: string[], quiet = false) {
  return withBusy(async () => {
    for (const id of ids) {
      await crClient.removeFromList(listId, id)
      state.entries[listId] = (state.entries[listId] ?? []).filter((e) => e.seriesId !== id)
    }
    syncTotals()
    if (!quiet) toast(`${ids.length} retirée(s) de ${listTitle(listId)}`)
  })
}

export async function moveTo(fromListId: string, toListId: string, ids: string[]) {
  if (fromListId === toListId) return
  const plan = await copyTo(toListId, ids, true)
  if (!plan) return
  const done = [...plan.add, ...plan.already]
  await removeFromList(fromListId, done, true)
  toast(`${done.length} déplacée(s) vers ${listTitle(toListId)}${plan.overflow.length ? ` · ${plan.overflow.length} restée(s) : liste pleine` : ''}`, plan.overflow.length > 0)
}

export async function toggleInList(listId: string, id: string) {
  if (tabIds({ kind: 'list', id: listId }).includes(id)) await removeFromList(listId, [id])
  else await copyTo(listId, [id])
}

export async function reorder(listId: string, moving: string[], targetIndex: number) {
  const before = state.entries[listId] ?? []
  const { order, ops } = planReorder(before.map((e) => e.seriesId), moving, targetIndex)
  if (!ops.length) return
  const byId = new Map(before.map((e) => [e.seriesId, e]))
  state.entries[listId] = order.map((id) => byId.get(id) ?? entryFor(id))
  await withBusy(async () => {
    try {
      for (const op of ops) await crClient.moveInList(listId, op.id, op.location, op.ref)
    } catch (e) {
      await loadEntries(listId)
      throw e
    }
  })
}

export async function setWatchlist(ids: string[], inWatchlist: boolean) {
  return withBusy(async () => {
    for (const id of ids) {
      const present = watchMap.value.has(id)
      if (inWatchlist && !present) {
        await crClient.addToWatchlist(id)
        state.watchlist = [{ seriesId: id, title: titleOf(id), isFavorite: false, fullyWatched: false, neverWatched: true }, ...state.watchlist]
      } else if (!inWatchlist && present) {
        await crClient.removeFromWatchlist(id)
        state.watchlist = state.watchlist.filter((w) => w.seriesId !== id)
      }
    }
    toast(inWatchlist ? `${ids.length} dans la watchlist` : `${ids.length} retirée(s) de la watchlist`)
  })
}

/** Favorite on Crunchyroll (needs the watchlist), mirrored in the integration if any. */
export async function setFavorite(ids: string[], favorite: boolean) {
  return withBusy(async () => {
    for (const id of ids) {
      if (favorite && !watchMap.value.has(id)) {
        await crClient.addToWatchlist(id)
        state.watchlist = [{ seriesId: id, title: titleOf(id), isFavorite: false, fullyWatched: false, neverWatched: true }, ...state.watchlist]
      }
      if (watchMap.value.has(id)) {
        await crClient.setFavorite(id, favorite)
        const w = state.watchlist.find((x) => x.seriesId === id)
        if (w) w.isFavorite = favorite
      }
      if (integrationRef.value && (state.ratings[id] || favorite)) await patchEntry(id, { favorite }, true)
    }
    toast(favorite ? `${ids.length} en favori` : `${ids.length} retirée(s) des favoris`)
  })
}

/** Rating / status / favorite in the integration (created there on first use). */
export async function patchEntry(id: string, patch: CrEntryPatch, quiet = false) {
  const current = integrationRef.value
  if (!current) return
  const run = async () => {
    state.ratings[id] = await current.update(toItem(id), patch)
  }
  if (quiet) return run()
  return withBusy(run)
}

export const rate = (id: string, rating: number | null) => patchEntry(id, { rating })
export const setStatus = (ids: string[], status: string | null) =>
  withBusy(async () => {
    for (const id of ids) await patchEntry(id, { status }, true)
    toast(`${ids.length} mise(s) à jour dans ${integrationRef.value?.name ?? 'l’intégration'}`)
  })

export async function createList(title: string, ids: string[] = []) {
  if (state.lists.length >= CR_LIST_LIMIT) {
    toast(`Crunchyroll limite à ${CR_LIST_LIMIT} listes : supprime ou renomme une liste existante.`, true)
    return undefined
  }
  const list = await withBusy(() => crClient.createList(title))
  if (!list) return undefined
  state.lists = [...state.lists, list]
  state.entries[list.id] = []
  if (ids.length) await copyTo(list.id, ids)
  return list
}

export async function renameList(listId: string, title: string) {
  await withBusy(async () => {
    await crClient.renameList(listId, title)
    const l = state.lists.find((x) => x.id === listId)
    if (l) l.title = title
  })
}

export async function removeFromTab(tab: CrTab, ids: string[]) {
  if (tab.kind === 'list') return removeFromList(tab.id, ids)
  if (tab.kind === 'watchlist') return setWatchlist(ids, false)
  if (tab.kind === 'favorites') return setFavorite(ids, false)
}

export const crStore = { state, membership }

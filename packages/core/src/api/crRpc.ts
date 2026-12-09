import type { CrHistoryEntry, CrHistoryEpisode, CrList, CrListEntry, CrProfilePrefs, CrSeries, CrWatchlistEntry } from './crunchyrollApi'

/**
 * Messages between the lists UI (ISOLATED world) and the Crunchyroll bridge (MAIN world, where the site's session
 * lives). Same-window postMessage: the page could read them, but it is Crunchyroll itself and it already owns the
 * session, so nothing leaks. The session token itself is never part of a message.
 *
 * Each extension talks on its own `channel` (e.g. "better-crunchyroll", "other-extension"): two extensions built on this
 * package can run side by side without answering each other.
 */
export const CR_REQUEST = 'bcr:req'
export const CR_RESPONSE = 'bcr:res'
/** Bridge → view: something changed the lists outside the view (e.g. a browser agent calling `betterCr.addPicks`). */
export const CR_EVENT = 'bcr:evt'

export interface CrEvent {
  type: typeof CR_EVENT
  channel: string
  name: 'lists-changed'
}

export function isCrEvent(data: unknown, channel: string): data is CrEvent {
  if (typeof data !== 'object' || data === null) return false
  const d = data as Record<string, unknown>
  return d.type === CR_EVENT && d.channel === channel && d.name === 'lists-changed'
}

export interface BrowseParams {
  categories?: string
  dubbed?: boolean
  sort?: 'popularity' | 'newly_added' | 'alphabetical'
  query?: string
  max?: number
}

export interface CrStatus {
  session: boolean
  account: boolean
}

/** Every bridge method: name → (args) → result. */
export interface CrMethods {
  status: () => CrStatus
  profile: () => CrProfilePrefs
  lists: () => CrList[]
  listEntries: (listId: string) => CrListEntry[]
  createList: (title: string) => CrList
  renameList: (listId: string, title: string) => null
  addToList: (listId: string, seriesId: string) => null
  removeFromList: (listId: string, seriesId: string) => null
  moveInList: (listId: string, seriesId: string, location: 'before' | 'after', refId: string) => null
  watchlist: () => CrWatchlistEntry[]
  addToWatchlist: (seriesId: string) => null
  removeFromWatchlist: (seriesId: string) => null
  setFavorite: (seriesId: string, favorite: boolean) => null
  history: (maxPages?: number) => CrHistoryEntry[]
  historyEpisodes: (maxPages?: number) => CrHistoryEpisode[]
  series: (ids: string[]) => CrSeries[]
  browse: (params: BrowseParams) => CrSeries[]
}

export type CrMethod = keyof CrMethods

/** The same methods, as called (everything goes through the network or a message). */
export type CrAsyncMethods = {
  [K in CrMethod]: (...args: Parameters<CrMethods[K]>) => Promise<ReturnType<CrMethods[K]>>
}

export interface CrRequest<M extends CrMethod = CrMethod> {
  type: typeof CR_REQUEST
  channel: string
  id: number
  method: M
  args: Parameters<CrMethods[M]>
}

export type CrResponse =
  | { type: typeof CR_RESPONSE; channel: string; id: number; ok: true; result: unknown }
  | { type: typeof CR_RESPONSE; channel: string; id: number; ok: false; error: string }

export const CR_METHODS: readonly CrMethod[] = [
  'status',
  'profile',
  'lists',
  'listEntries',
  'createList',
  'renameList',
  'addToList',
  'removeFromList',
  'moveInList',
  'watchlist',
  'addToWatchlist',
  'removeFromWatchlist',
  'setFavorite',
  'history',
  'historyEpisodes',
  'series',
  'browse',
]
const METHODS: ReadonlySet<string> = new Set(CR_METHODS)

export function isCrRequest(data: unknown, channel: string): data is CrRequest {
  if (typeof data !== 'object' || data === null) return false
  const d = data as Record<string, unknown>
  return d.type === CR_REQUEST && d.channel === channel && typeof d.id === 'number' && typeof d.method === 'string' && METHODS.has(d.method) && Array.isArray(d.args)
}

export function isCrResponse(data: unknown, channel: string): data is CrResponse {
  if (typeof data !== 'object' || data === null) return false
  const d = data as Record<string, unknown>
  return d.type === CR_RESPONSE && d.channel === channel && typeof d.id === 'number' && typeof d.ok === 'boolean'
}

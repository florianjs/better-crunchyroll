import {
  chunk,
  CR_OBJECTS_CHUNK,
  groupHistory,
  parseCrHistoryEpisodes,
  parseCrProfilePrefs,
  parseCrListEntries,
  parseCrLists,
  parseCrSeriesList,
  parseCrWatchlist,
  type CrList,
  type CrSeries,
} from './crunchyrollApi'
import type { BrowseParams, CrAsyncMethods, CrStatus } from './crRpc'

const ORIGIN = 'https://www.crunchyroll.com'
const LOCALE = 'fr-FR'
const BROWSE_PAGE = 100
const HISTORY_PAGE = 100

export class CrApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export interface CrSession {
  /** `Authorization` header value captured from the site's own requests (null until the site makes one). */
  auth: () => string | null
  accountId: () => string | null
  setAccountId: (id: string) => void
}

type Query = Record<string, string | number | boolean | undefined>

/**
 * Crunchyroll web API, called with the session the site already holds. Runs in the page (MAIN world).
 * Endpoints seen live on 2026-12-09: custom-lists (GET), watchlist (GET), watch-history, cms/objects, discover/browse.
 * Write endpoints follow the same resources; see .ignore/tasks/crunchyroll-lists/01-cr-bridge.md for their status.
 */
export class CrApi implements CrAsyncMethods {
  constructor(
    private readonly session: CrSession,
    private readonly fetchFn: typeof fetch,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  private async auth(): Promise<string> {
    for (let i = 0; i < 40; i++) {
      const value = this.session.auth()
      if (value) return value
      await this.sleep(200)
    }
    throw new CrApiError(0, 'Session Crunchyroll pas encore disponible : ouvre une page du site puis réessaie.')
  }

  private async call(path: string, options: { method?: string; query?: Query; body?: unknown } = {}): Promise<unknown> {
    const url = new URL(path, ORIGIN)
    const query: Query = { locale: LOCALE, preferred_audio_language: LOCALE, ...options.query }
    for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, String(v))
    const headers: Record<string, string> = { Authorization: await this.auth() }
    if (options.body !== undefined) headers['Content-Type'] = 'application/json'
    const res = await this.fetchFn(url.toString(), {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'include',
    })
    if (res.status === 401) throw new CrApiError(401, 'Session Crunchyroll expirée : recharge la page.')
    if (!res.ok) throw new CrApiError(res.status, `Crunchyroll a refusé (${options.method ?? 'GET'} ${url.pathname} : ${res.status})`)
    const text = await res.text()
    return text ? (JSON.parse(text) as unknown) : null
  }

  private async account(): Promise<string> {
    const known = this.session.accountId()
    if (known) return known
    const me = (await this.call('/accounts/v1/me', { query: { locale: undefined, preferred_audio_language: undefined } })) as {
      account_id?: unknown
    } | null
    if (typeof me?.account_id !== 'string') throw new CrApiError(0, 'Compte Crunchyroll introuvable')
    this.session.setAccountId(me.account_id)
    return me.account_id
  }

  async status(): Promise<CrStatus> {
    return { session: this.session.auth() != null, account: this.session.accountId() != null }
  }

  async lists() {
    return parseCrLists(await this.call(`/content/v2/${await this.account()}/custom-lists`))
  }

  async listEntries(listId: string) {
    return parseCrListEntries(await this.call(`/content/v2/${await this.account()}/custom-lists/${encodeURIComponent(listId)}`))
  }

  async createList(title: string): Promise<CrList> {
    await this.call(`/content/v2/${await this.account()}/custom-lists`, { method: 'POST', body: { title } })
    const created = (await this.lists()).find((l) => l.title === title)
    if (!created) throw new CrApiError(0, `Liste « ${title} » non créée`)
    return created
  }

  async renameList(listId: string, title: string) {
    await this.call(`/content/v2/${await this.account()}/custom-lists/${encodeURIComponent(listId)}`, { method: 'PATCH', body: { title } })
    return null
  }

  async addToList(listId: string, seriesId: string) {
    await this.call(`/content/v2/${await this.account()}/custom-lists/${encodeURIComponent(listId)}`, {
      method: 'POST',
      body: { content_id: seriesId },
    })
    return null
  }

  async removeFromList(listId: string, seriesId: string) {
    await this.call(`/content/v2/${await this.account()}/custom-lists/${encodeURIComponent(listId)}/${encodeURIComponent(seriesId)}`, {
      method: 'DELETE',
    })
    return null
  }

  /** Crunchyroll's own drag and drop: puts `seriesId` before/after `refId`. */
  async moveInList(listId: string, seriesId: string, location: 'before' | 'after', refId: string) {
    await this.call(
      `/content/v2/${await this.account()}/custom-lists/${encodeURIComponent(listId)}/${encodeURIComponent(seriesId)}/position`,
      { method: 'PUT', body: { location, ref_content_id: refId } },
    )
    return null
  }

  /** Reading goes through `discover/`, writing does not (as the site does). */
  async watchlist() {
    return parseCrWatchlist(
      await this.call(`/content/v2/discover/${await this.account()}/watchlist`, { query: { order: 'desc', sort_by: 'date_added', n: 1000 } }),
    )
  }

  async addToWatchlist(seriesId: string) {
    await this.call(`/content/v2/${await this.account()}/watchlist`, { method: 'POST', body: { content_id: seriesId } })
    return null
  }

  async removeFromWatchlist(seriesId: string) {
    await this.call(`/content/v2/${await this.account()}/watchlist/${encodeURIComponent(seriesId)}`, { method: 'DELETE' })
    return null
  }

  async setFavorite(seriesId: string, favorite: boolean) {
    await this.call(`/content/v2/${await this.account()}/watchlist/${encodeURIComponent(seriesId)}`, {
      method: 'PATCH',
      body: { is_favorite: favorite },
    })
    return null
  }

  /** Language preferences of the selected profile (audio / subtitles), as set in the account settings. */
  async profile() {
    return parseCrProfilePrefs(await this.call('/accounts/v1/me/multiprofile', { query: { locale: undefined, preferred_audio_language: undefined } }))
  }

  /** Watch history grouped by show (one row per anime, not per episode). */
  async history(maxPages = 30) {
    return groupHistory(await this.historyEpisodes(maxPages))
  }

  /** Watch history, one entry per episode (audio versions merged). Pages until exhausted or `maxPages`. */
  async historyEpisodes(maxPages = 30) {
    const raw: unknown[] = []
    let previousFirst: unknown = null
    for (let page = 1; page <= maxPages; page++) {
      let res: { data?: unknown[] } | null
      try {
        res = (await this.call(`/content/v2/${await this.account()}/watch-history`, { query: { page_size: HISTORY_PAGE, page } })) as { data?: unknown[] } | null
      } catch (error) {
        // past the last page Crunchyroll answers 400 (its own history page does the same)
        if (page > 1 && error instanceof CrApiError && error.status === 400) break
        throw error
      }
      const data = res?.data ?? []
      // a server ignoring `page` would loop on the first page
      if (!data.length || JSON.stringify(data[0]) === previousFirst) break
      previousFirst = JSON.stringify(data[0])
      raw.push(...data)
      if (data.length < HISTORY_PAGE) break
    }
    return parseCrHistoryEpisodes({ data: raw })
  }

  /** Full series objects (audio tracks, rating, poster) for many ids at once. */
  async series(ids: string[]) {
    const out: CrSeries[] = []
    for (const part of chunk([...new Set(ids)], CR_OBJECTS_CHUNK)) {
      out.push(...parseCrSeriesList(await this.call(`/content/v2/cms/objects/${part.map(encodeURIComponent).join(',')}`, { query: { ratings: true } })))
    }
    return out
  }

  async browse(params: BrowseParams) {
    const max = params.max ?? 2000
    const out: CrSeries[] = []
    for (let start = 0; start < max; start += BROWSE_PAGE) {
      const raw = (await this.call('/content/v2/discover/browse', {
        query: {
          start,
          n: BROWSE_PAGE,
          sort_by: params.sort ?? 'popularity',
          type: 'series',
          ratings: true,
          categories: params.categories,
          is_dubbed: params.dubbed ? true : undefined,
          q: params.query,
        },
      })) as { data?: unknown[] } | null
      out.push(...parseCrSeriesList(raw))
      if ((raw?.data?.length ?? 0) < BROWSE_PAGE) break
    }
    return out
  }
}

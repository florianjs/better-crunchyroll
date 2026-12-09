import type { CrList, CrListEntry, CrSeries } from '../src/api/crunchyrollApi'
import { crViewRoute } from '../src/lists/crRoute'
import { describe, expect, it } from 'vitest'
import { CrApi, type CrSession } from '../src/api/crApi'
import { CR_REQUEST, CR_RESPONSE, isCrRequest, isCrResponse, type CrAsyncMethods } from '../src/api/crRpc'
import { accountFromUrl, authFromHeaders } from '../src/api/crSession'
import { addMany, candidates, findList } from '../src/api/crTools'

const ACC = '00000000-1111-4222-8333-444444444444'

describe('session capture helpers', () => {
  it('reads the account id from the site API urls', () => {
    expect(accountFromUrl(`https://www.crunchyroll.com/content/v2/${ACC}/custom-lists?locale=fr-FR`)).toBe(ACC)
    expect(accountFromUrl(`/content/v2/discover/${ACC}/watchlist?n=100`)).toBe(ACC)
    expect(accountFromUrl('https://www.crunchyroll.com/content/v2/discover/browse?n=36')).toBeNull()
  })

  it('reads a bearer from any header shape, ignores the rest', () => {
    expect(authFromHeaders(new Headers({ Authorization: 'Bearer abc' }))).toBe('Bearer abc')
    expect(authFromHeaders({ authorization: 'Bearer abc' })).toBe('Bearer abc')
    expect(authFromHeaders([['AUTHORIZATION', 'Bearer abc']])).toBe('Bearer abc')
    expect(authFromHeaders({ Authorization: 'Basic xyz' })).toBeNull()
    expect(authFromHeaders(undefined)).toBeNull()
  })
})

describe('rpc guards', () => {
  it('accepts only known methods', () => {
    const ch = 'better-crunchyroll'
    expect(isCrRequest({ type: CR_REQUEST, channel: ch, id: 1, method: 'lists', args: [] }, ch)).toBe(true)
    expect(isCrRequest({ type: CR_REQUEST, channel: ch, id: 1, method: 'auth', args: [] }, ch)).toBe(false)
    expect(isCrRequest({ type: CR_REQUEST, channel: ch, id: '1', method: 'lists', args: [] }, ch)).toBe(false)
    // another extension built on the same package: not ours
    expect(isCrRequest({ type: CR_REQUEST, channel: 'other-extension', id: 1, method: 'lists', args: [] }, ch)).toBe(false)
    expect(isCrResponse({ type: CR_RESPONSE, channel: ch, id: 1, ok: false, error: 'x' }, ch)).toBe(true)
    expect(isCrResponse({ type: CR_RESPONSE, channel: 'other-extension', id: 1, ok: true, result: 1 }, ch)).toBe(false)
    expect(isCrResponse(null, ch)).toBe(false)
  })
})

describe('CrApi', () => {
  const session = (auth: string | null = 'Bearer t'): CrSession => {
    let account: string | null = ACC
    return { auth: () => auth, accountId: () => account, setAccountId: (id) => (account = id) }
  }

  it('sends the captured bearer with locale params and parses lists', async () => {
    const calls: { url: string; init?: RequestInit }[] = []
    const fetchFn = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return new Response(JSON.stringify({ data: [{ list_id: 'l1', title: 'A', total: 2 }] }))
    }) as typeof fetch
    const lists = await new CrApi(session(), fetchFn).lists()
    expect(lists).toEqual([{ id: 'l1', title: 'A', total: 2 }])
    expect(calls[0]?.url).toBe(`https://www.crunchyroll.com/content/v2/${ACC}/custom-lists?locale=fr-FR&preferred_audio_language=fr-FR`)
    expect((calls[0]?.init?.headers as Record<string, string>).Authorization).toBe('Bearer t')
  })

  it('posts content_id to add to a list', async () => {
    let body: unknown
    const fetchFn = (async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body))
      return new Response('', { status: 200 })
    }) as typeof fetch
    await new CrApi(session(), fetchFn).addToList('l1', 'G1')
    expect(body).toEqual({ content_id: 'G1' })
  })

  it('pages the watch history until Crunchyroll answers 400, aggregated per show', async () => {
    const pages: string[] = []
    const ep = (series: string, id: string, n: number) => ({
      panel: { id, type: 'episode', title: id, episode_metadata: { series_id: series, series_title: series, season_number: 1, episode_number: n } },
      date_played: '2026-12-01T00:00:00Z',
      fully_watched: true,
    })
    const fetchFn = (async (url: string) => {
      const page = new URL(url).searchParams.get('page') ?? ''
      pages.push(page)
      if (page === '3') return new Response('', { status: 400 })
      const data = Array.from({ length: 100 }, (_, i) => ep(page === '1' ? 'A' : 'B', `${page}-${i}`, i + 1))
      return new Response(JSON.stringify({ data }))
    }) as typeof fetch
    const history = await new CrApi(session(), fetchFn).history()
    expect(pages).toEqual(['1', '2', '3'])
    expect(history.map((h) => [h.seriesId, h.episodesSeen])).toEqual([
      ['A', 100],
      ['B', 100],
    ])
  })

  it('moves an item with a position call', async () => {
    const calls: { url: string; init?: RequestInit }[] = []
    const fetchFn = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      return new Response(null, { status: 204 })
    }) as typeof fetch
    await new CrApi(session(), fetchFn).moveInList('l1', 'G2', 'before', 'G1')
    expect(calls[0]?.url).toContain(`/content/v2/${ACC}/custom-lists/l1/G2/position`)
    expect(calls[0]?.init?.method).toBe('PUT')
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ location: 'before', ref_content_id: 'G1' })
  })

  it('fails clearly without a session and on 401', async () => {
    const noWait = async () => {}
    await expect(new CrApi(session(null), fetch, noWait).lists()).rejects.toThrow(/pas encore disponible/)
    const unauthorized = (async () => new Response('', { status: 401 })) as unknown as typeof fetch
    await expect(new CrApi(session(), unauthorized).lists()).rejects.toThrow(/expirée/)
  })
})

function fakeApi(state: { lists: CrList[]; entries: Record<string, CrListEntry[]>; catalog: CrSeries[] }) {
  const added: [string, string][] = []
  const api: Pick<CrAsyncMethods, 'lists' | 'listEntries' | 'createList' | 'addToList' | 'history' | 'browse'> = {
    lists: async () => state.lists,
    listEntries: async (id) => state.entries[id] ?? [],
    createList: async (title) => {
      const list = { id: `new-${title}`, title, total: 0 }
      state.lists.push(list)
      return list
    },
    addToList: async (listId, seriesId) => {
      added.push([listId, seriesId])
      return null
    },
    history: async () => [{ seriesId: 'H', title: 'Watched', lastWatchedAt: null, episodesSeen: 1, episodesCompleted: 1, lastEpisode: 'S1 E1' }],
    browse: async () => state.catalog,
  }
  return { api, added }
}

const s = (id: string, title = id, audio = ['ja-JP', 'fr-FR']): CrSeries => ({
  id,
  title,
  slug: '',
  description: '',
  posterUrl: null,
  thumbUrl: null,
  audioLocales: audio,
  subtitleLocales: [],
  categories: [],
  seasons: 1,
  episodes: 12,
  year: null,
  rating: 4.5,
  votes: 1000,
})

describe('crTools', () => {
  it('findList by id or loose title', async () => {
    const { api } = fakeApi({ lists: [{ id: 'l1', title: 'FR - CLAUDE - Isekai', total: 0 }], entries: {}, catalog: [] })
    expect((await findList(api, 'fr claude isekai'))?.id).toBe('l1')
    expect((await findList(api, 'l1'))?.id).toBe('l1')
    expect(await findList(api, 'nope')).toBeNull()
  })

  it('addMany creates the list, keeps order, skips present ones', async () => {
    const { api, added } = fakeApi({ lists: [], entries: {}, catalog: [] })
    await expect(addMany(api, 'X', ['A'])).rejects.toThrow(/introuvable/)
    const r = await addMany(api, 'X', ['A', 'B', 'A'], { create: true })
    expect(added).toEqual([
      ['new-X', 'A'],
      ['new-X', 'B'],
    ])
    expect(r.report).toEqual(['A ajouté', 'B ajouté', 'A déjà présent'])
  })

  it('addMany stops at the 100-item cap', async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ seriesId: `S${i}`, title: '', posterUrl: null, thumbUrl: null }))
    const { api, added } = fakeApi({ lists: [{ id: 'l1', title: 'Full', total: 100 }], entries: { l1: full }, catalog: [] })
    expect((await addMany(api, 'Full', ['NEW'])).report).toEqual(['NEW ignoré : liste pleine (100)'])
    expect(added).toEqual([])
  })

  it('candidates filters audio, lists, history and titles', async () => {
    const { api } = fakeApi({
      lists: [{ id: 'l1', title: 'L', total: 1 }],
      entries: { l1: [{ seriesId: 'IN_LIST', title: '', posterUrl: null, thumbUrl: null }] },
      catalog: [s('OK'), s('VOSTFR', 'Sub only', ['ja-JP']), s('IN_LIST'), s('H'), s('SEEN', 'Konosuba Explosion')],
    })
    const out = await candidates(api, { excludeInLists: true, excludeHistory: true, excludeTitles: ['Konosuba Explosion'], raw: true })
    expect((out as CrSeries[]).map((x) => x.id)).toEqual(['OK'])
    expect(await candidates(api, { audio: null })).toMatch(/^5 candidats\n/)
  })
})

describe('crViewRoute', () => {
  it('matches the pages our view replaces', () => {
    expect(crViewRoute('/fr/watchlist')).toEqual({ kind: 'watchlist' })
    expect(crViewRoute('/watchlist/')).toEqual({ kind: 'watchlist' })
    expect(crViewRoute('/fr/crunchylists')).toEqual({ kind: 'lists' })
    expect(crViewRoute('/pt-br/crunchylists/ABCDEF12-3456-4789-8abc-def012345678')).toEqual({ kind: 'list', id: 'abcdef12-3456-4789-8abc-def012345678' })
    expect(crViewRoute('/fr/series/GR9P57W96/x')).toBeNull()
    expect(crViewRoute('/fr/history')).toBeNull()
  })
})

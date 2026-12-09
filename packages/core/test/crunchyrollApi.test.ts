import { describe, expect, it } from 'vitest'
import {
  chunk,
  crCompactLine,
  crSeriesUrl,
  filterCandidates,
  hasAudio,
  parseCrHistory,
  parseCrListEntries,
  parseCrLists,
  parseCrSeries,
  parseCrSeriesList,
  parseCrWatchlist,
  titleMatches,
  type CrSeries,
} from '../src/api/crunchyrollApi'

const rawSeries = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: 'series',
  title: `Show ${id}`,
  slug_title: `show-${id.toLowerCase()}`,
  description: 'Un héros\nréincarné.',
  images: {
    poster_tall: [
      [
        { source: 'https://img/60.jpg', width: 60 },
        { source: 'https://img/480.jpg', width: 480 },
        { source: 'https://img/240.jpg', width: 240 },
      ],
    ],
    poster_wide: [
      [
        { source: 'https://img/w1280.jpg', width: 1280 },
        { source: 'https://img/w320.jpg', width: 320 },
      ],
    ],
  },
  rating: { average: '4.7', total: 1200 },
  series_metadata: {
    audio_locales: ['ja-JP', 'fr-FR'],
    subtitle_locales: ['fr-FR'],
    tenant_categories: ['Fantasy', 'Action'],
    season_count: 2,
    episode_count: 24,
    series_launch_year: 2023,
  },
  ...extra,
})

const series = (id: string, over: Partial<CrSeries> = {}): CrSeries => ({
  ...(parseCrSeries(rawSeries(id)) as CrSeries),
  ...over,
})

describe('parseCrSeries', () => {
  it('maps a browse / cms series object', () => {
    expect(parseCrSeries(rawSeries('G1'))).toEqual({
      id: 'G1',
      title: 'Show G1',
      slug: 'show-g1',
      description: 'Un héros\nréincarné.',
      posterUrl: 'https://img/240.jpg',
      thumbUrl: 'https://img/w320.jpg',
      audioLocales: ['ja-JP', 'fr-FR'],
      subtitleLocales: ['fr-FR'],
      categories: ['Fantasy', 'Action'],
      seasons: 2,
      episodes: 24,
      year: 2023,
      rating: 4.7,
      votes: 1200,
    })
  })

  it('tolerates missing metadata and rejects non-series objects', () => {
    expect(parseCrSeries({ id: 'G2', title: 'Bare' })).toMatchObject({ audioLocales: [], rating: null, posterUrl: null })
    expect(parseCrSeries({ id: 'E1', type: 'episode', title: 'Ep' })).toBeNull()
    expect(parseCrSeries({ title: 'no id' })).toBeNull()
    expect(parseCrSeries(null)).toBeNull()
  })

  it('reads a data envelope and dedupes', () => {
    expect(parseCrSeriesList({ data: [rawSeries('A'), rawSeries('A'), { id: 'M', type: 'movie_listing' }, rawSeries('B')] }).map((s) => s.id)).toEqual(['A', 'B'])
    expect(parseCrSeriesList('nope')).toEqual([])
  })
})

describe('lists, watchlist, history', () => {
  it('parses Crunchylists', () => {
    expect(parseCrLists({ data: [{ list_id: 'l1', title: 'FR Audio', total: 16 }, { bad: true }] })).toEqual([{ id: 'l1', title: 'FR Audio', total: 16 }])
  })

  it('parses list entries with or without panel', () => {
    expect(parseCrListEntries({ data: [{ panel: rawSeries('G1') }, rawSeries('G2')] })).toEqual([
      { seriesId: 'G1', title: 'Show G1', posterUrl: 'https://img/240.jpg', thumbUrl: 'https://img/w320.jpg' },
      { seriesId: 'G2', title: 'Show G2', posterUrl: 'https://img/240.jpg', thumbUrl: 'https://img/w320.jpg' },
    ])
  })

  it('maps watchlist episode panels to their series, once', () => {
    const ep = (id: string, sid: string, fav = false) => ({
      panel: { id, type: 'episode', title: 'Ep', episode_metadata: { series_id: sid, series_title: `S ${sid}` } },
      is_favorite: fav,
      never_watched: true,
    })
    expect(parseCrWatchlist({ data: [ep('e1', 'G1', true), ep('e2', 'G1'), { panel: { id: 'G3', type: 'series', title: 'Direct' } }] })).toEqual([
      { seriesId: 'G1', title: 'S G1', isFavorite: true, fullyWatched: false, neverWatched: true },
      { seriesId: 'G3', title: 'Direct', isFavorite: false, fullyWatched: false, neverWatched: false },
    ])
  })

  it('groups the history by show, most recent first', () => {
    const h = (sid: string, ep: string, n: number, date: string, full = true) => ({
      panel: { id: ep, episode_metadata: { series_id: sid, series_title: `S ${sid}`, season_number: 1, episode_number: n } },
      date_played: date,
      fully_watched: full,
    })
    expect(
      parseCrHistory({
        data: [h('A', 'a1', 1, '2026-01-01T10:00:00Z'), h('B', 'b3', 3, '2026-03-01T10:00:00Z', false), h('A', 'a2', 2, '2026-02-01T10:00:00Z'), h('A', 'a2', 2, '2026-01-15T10:00:00Z'), h('A', 'a2-vf', 2, '2026-01-20T10:00:00Z'), { bad: 1 }],
      }),
    ).toEqual([
      { seriesId: 'B', title: 'S B', lastWatchedAt: '2026-03-01T10:00:00Z', episodesSeen: 1, episodesCompleted: 0, lastEpisode: 'S1 E3' },
      { seriesId: 'A', title: 'S A', lastWatchedAt: '2026-02-01T10:00:00Z', episodesSeen: 2, episodesCompleted: 2, lastEpisode: 'S1 E2' },
    ])
  })
})

describe('helpers', () => {
  it('hasAudio looks at the audio track only', () => {
    expect(hasAudio(series('G1'))).toBe(true)
    expect(hasAudio(series('G1', { audioLocales: ['ja-JP'], subtitleLocales: ['fr-FR'] }))).toBe(false)
  })

  it('chunk', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(chunk([], 3)).toEqual([])
  })

  it('crSeriesUrl', () => {
    expect(crSeriesUrl({ id: 'G1', slug: 'abc' })).toBe('https://www.crunchyroll.com/fr/series/G1/abc')
    expect(crSeriesUrl({ id: 'G1', slug: '' }, 'en')).toBe('https://www.crunchyroll.com/en/series/G1')
  })

  it('titleMatches is tolerant but not for short titles', () => {
    expect(titleMatches('Re:ZERO –Starting Life in Another World–', 'Re:ZERO -Starting Life in Another World-')).toBe(true)
    expect(titleMatches('Moi, quand je me réincarne en Slime', 'moi quand je me reincarne en slime')).toBe(true)
    expect(titleMatches('Gates of Fire', 'Gate')).toBe(false)
    expect(titleMatches('The Slime Diaries', 'Moi, quand je me réincarne en Slime')).toBe(false)
    expect(titleMatches('', 'x')).toBe(false)
  })

  it('filterCandidates: audio, ids, titles, votes', () => {
    const all = [
      series('A'),
      series('B', { audioLocales: ['ja-JP'] }),
      series('C'),
      series('D', { title: 'Konosuba', votes: 10 }),
      series('E', { title: 'Mushoku Tensei: Jobless Reincarnation' }),
    ]
    expect(filterCandidates(all, { audio: 'fr-FR', excludeIds: ['C'], excludeTitles: ['Mushoku Tensei: Jobless Reincarnation'], minVotes: 100 }).map((s) => s.id)).toEqual(['A'])
    expect(filterCandidates(all, { audio: null }).length).toBe(5)
  })

  it('crCompactLine', () => {
    expect(crCompactLine(series('G1'), 10)).toBe('G1 | Show G1 | 4.7 (1200) | 2s/24ep | Fantasy,Action | Un héros r')
  })
})

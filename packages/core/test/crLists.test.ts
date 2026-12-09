import { describe, expect, it } from 'vitest'
import { buildMembership, relativeDays, filterCrItems, genresOf, planCopy, planReorder, progressOf, sortCrItems, type CrItem } from '../src/lists/crLists'
import type { CrSeries } from '../src/api/crunchyrollApi'

const series = (over: Partial<CrSeries> = {}): CrSeries => ({
  id: 'x',
  title: 'x',
  slug: '',
  description: '',
  posterUrl: null,
  thumbUrl: null,
  audioLocales: ['ja-JP', 'fr-FR'],
  subtitleLocales: [],
  categories: ['Fantastique'],
  seasons: 1,
  episodes: 12,
  year: 2020,
  rating: 4.5,
  votes: 100,
  ...over,
})

const item = (id: string, over: Partial<CrItem> = {}): CrItem => ({
  seriesId: id,
  title: id,
  posterUrl: null,
  thumbUrl: null,
  series: series({ id }),
  lists: [],
  inWatchlist: false,
  isFavorite: false,
  history: null,
  ...over,
})

const watched = (seen: number, completed: number, at = '2026-01-01T00:00:00Z') => ({
  seriesId: 'h',
  title: 'h',
  lastWatchedAt: at,
  episodesSeen: seen,
  episodesCompleted: completed,
  lastEpisode: null,
})

describe('membership and progress', () => {
  it('buildMembership', () => {
    const m = buildMembership({ l1: [{ seriesId: 'A', title: '', posterUrl: null, thumbUrl: null }], l2: [{ seriesId: 'A', title: '', posterUrl: null, thumbUrl: null }, { seriesId: 'B', title: '', posterUrl: null, thumbUrl: null }] })
    expect(m.get('A')).toEqual(['l1', 'l2'])
    expect(m.get('B')).toEqual(['l2'])
  })

  it('progressOf', () => {
    expect(progressOf(item('A'))).toBe('unseen')
    expect(progressOf(item('A', { history: watched(3, 2) }))).toBe('started')
    expect(progressOf(item('A', { history: watched(12, 12) }))).toBe('finished')
    // unknown episode count: never claim finished
    expect(progressOf(item('A', { history: watched(12, 12), series: null }))).toBe('started')
  })
})

describe('filterCrItems', () => {
  const items = [
    item('Konosuba', { isFavorite: true, lists: ['l1', 'l2'] }),
    item('Grimgar', { series: series({ audioLocales: ['ja-JP'], categories: ['Drame'] }), lists: ['l1'] }),
    item('Mashle', { history: watched(12, 12) }),
  ]
  const ids = (f: Parameters<typeof filterCrItems>[1]) => filterCrItems(items, f).map((i) => i.seriesId)

  it('search, VF, genre, favorites', () => {
    expect(ids({ q: 'kono' })).toEqual(['Konosuba'])
    expect(ids({ audio: 'fr-FR' })).toEqual(['Konosuba', 'Mashle'])
    expect(ids({ genre: 'Drame' })).toEqual(['Grimgar'])
    expect(ids({ favoritesOnly: true })).toEqual(['Konosuba'])
  })

  it('progress and membership', () => {
    expect(ids({ progress: 'finished' })).toEqual(['Mashle'])
    expect(ids({ progress: 'unseen' })).toEqual(['Konosuba', 'Grimgar'])
    expect(ids({ membership: 'none' })).toEqual(['Mashle'])
    expect(ids({ membership: 'several' })).toEqual(['Konosuba'])
  })
})

describe('sortCrItems and genresOf', () => {
  const items = [
    item('B', { series: series({ rating: 4.9, year: 2010 }) }),
    item('a', { series: series({ rating: null, year: 2024 }) }),
    item('C', { series: series({ rating: 4.9, year: 2020 }), history: watched(1, 0, '2026-05-01T00:00:00Z') }),
  ]
  it('sorts stably', () => {
    expect(sortCrItems(items, 'manual').map((i) => i.seriesId)).toEqual(['B', 'a', 'C'])
    expect(sortCrItems(items, 'title').map((i) => i.seriesId)).toEqual(['a', 'B', 'C'])
    expect(sortCrItems(items, 'rating').map((i) => i.seriesId)).toEqual(['B', 'C', 'a'])
    expect(sortCrItems(items, 'year').map((i) => i.seriesId)).toEqual(['a', 'C', 'B'])
    expect(sortCrItems(items, 'watched')[0]?.seriesId).toBe('C')
  })
  it('genresOf by frequency', () => {
    expect(genresOf([item('A', { series: series({ categories: ['Action', 'Fantastique'] }) }), item('B')])).toEqual(['Fantastique', 'Action'])
  })
})

describe('planReorder', () => {
  const order = ['A', 'B', 'C', 'D', 'E']

  it('moves one item up', () => {
    expect(planReorder(order, ['D'], 1)).toEqual({ order: ['A', 'D', 'B', 'C', 'E'], ops: [{ id: 'D', location: 'before', ref: 'B' }] })
  })

  it('moves a block to the end, keeping its order', () => {
    expect(planReorder(order, ['B', 'A'], 5)).toEqual({
      order: ['C', 'D', 'E', 'A', 'B'],
      ops: [
        { id: 'A', location: 'after', ref: 'E' },
        { id: 'B', location: 'after', ref: 'A' },
      ],
    })
  })

  it('moves a non-contiguous block to the top', () => {
    expect(planReorder(order, ['C', 'E'], 0).order).toEqual(['C', 'E', 'A', 'B', 'D'])
  })

  it('no-op when nothing changes', () => {
    expect(planReorder(order, ['B'], 1).ops).toEqual([])
    expect(planReorder(order, ['B'], 2).ops).toEqual([])
    expect(planReorder(order, [], 0).ops).toEqual([])
    expect(planReorder(['A'], ['A'], 0).ops).toEqual([])
  })
})

describe('planCopy', () => {
  it('splits new, already present and over the cap', () => {
    expect(planCopy(['A', 'B', 'C', 'A'], ['B', 'X'], 3)).toEqual({ add: ['A'], already: ['B'], overflow: ['C'] })
  })
})

describe('relativeDays', () => {
  const now = Date.parse('2026-12-09T12:00:00Z')
  it('formats', () => {
    expect(relativeDays(null, now)).toBeNull()
    expect(relativeDays('nope', now)).toBeNull()
    expect(relativeDays('2026-12-09T08:00:00Z', now)).toBe("aujourd'hui")
    expect(relativeDays('2026-12-08T08:00:00Z', now)).toBe('hier')
    expect(relativeDays('2026-12-01T12:00:00Z', now)).toBe('il y a 8 j')
    expect(relativeDays('2026-06-09T12:00:00Z', now)).toBe('il y a 6 mois')
    expect(relativeDays('2024-12-09T12:00:00Z', now)).toBe('il y a 2 ans')
  })
})

import { describe, expect, it } from 'vitest'
import { buildPicksPrompt, buildTaste, parsePicksAnswer, pickCandidates } from '../src/ai/picks'
import { crEpisodeUrl, groupHistory, parseCrHistoryEpisodes, parseCrProfilePrefs, type CrSeries } from '../src/api/crunchyrollApi'
import { audioLanguagesOf, crLocaleFromPath, languageLabel, languageShort, resolveAudio } from '../src/api/languages'
import { anilistQuery, bestMatch, isFresh, parseAnilist, ratingTone, ANILIST_MISS_TTL } from '../src/ratings/anilist'

const s = (id: string, over: Partial<CrSeries> = {}): CrSeries => ({
  id,
  title: `Show ${id}`,
  slug: '',
  description: 'Un héros  réincarné.',
  posterUrl: null,
  thumbUrl: null,
  audioLocales: ['ja-JP', 'fr-FR'],
  subtitleLocales: ['fr-FR'],
  categories: ['Fantasy', 'Action'],
  seasons: 1,
  episodes: 12,
  year: 2023,
  rating: 4.6,
  votes: 900,
  ...over,
})

describe('languages', () => {
  it('reads the locale of the site version', () => {
    expect(crLocaleFromPath('/fr/watchlist')).toBe('fr-FR')
    expect(crLocaleFromPath('/pt-br/crunchylists')).toBe('pt-BR')
    expect(crLocaleFromPath('/es/watchlist')).toBe('es-419')
    expect(crLocaleFromPath('/watchlist')).toBe('en-US')
    expect(crLocaleFromPath('/series/G1/x')).toBe('en-US')
    expect(crLocaleFromPath('/')).toBe('en-US')
  })

  it('prefers the user choice, then the profile, then the country', () => {
    expect(resolveAudio('ja-JP', 'fr-FR', '/de/watchlist')).toBe('ja-JP')
    expect(resolveAudio(null, 'fr-FR', '/de/watchlist')).toBe('fr-FR')
    expect(resolveAudio(null, null, '/de/watchlist')).toBe('de-DE')
  })

  it('names languages as the site does', () => {
    expect(languageShort('fr-FR')).toBe('FR')
    expect(languageShort('es-419')).toBe('ES-LA')
    expect(languageShort('pt-BR')).toBe('PT-BR')
    expect(languageLabel('fr-FR')).toMatch(/^Français/)
    expect(audioLanguagesOf([s('A'), s('B', { audioLocales: ['ja-JP'] })])).toEqual(['ja-JP', 'fr-FR'])
  })

  it('reads the selected profile of multiprofile', () => {
    const raw = {
      profiles: [
        { profile_id: 'p1', is_selected: false, preferred_content_audio_language: 'en-US' },
        { profile_id: 'p2', is_selected: true, preferred_content_audio_language: 'fr-FR', preferred_content_subtitle_language: 'fr-FR' },
      ],
    }
    expect(parseCrProfilePrefs(raw)).toEqual({ audio: 'fr-FR', subtitle: 'fr-FR' })
    expect(parseCrProfilePrefs({ preferred_content_audio_language: 'ja-JP' })).toEqual({ audio: 'ja-JP', subtitle: null })
    expect(parseCrProfilePrefs(null)).toEqual({ audio: null, subtitle: null })
  })
})

describe('episode history', () => {
  const play = (id: string, sid: string, n: number, date: string, full: boolean, playhead = 100) => ({
    date_played: date,
    playhead,
    fully_watched: full,
    panel: {
      id,
      title: `Ep ${n}`,
      slug_title: `ep-${n}`,
      images: { thumbnail: [[{ source: 'https://t/160.jpg', width: 160 }, { source: 'https://t/320.jpg', width: 320 }]] },
      episode_metadata: { series_id: sid, series_title: `S ${sid}`, season_number: 1, episode_number: n, duration_ms: 1_440_000 },
    },
  })

  it('merges audio versions, keeps the latest play, latest first', () => {
    const eps = parseCrHistoryEpisodes({
      data: [play('a1', 'A', 1, '2026-01-01T10:00:00Z', true), play('a1-vf', 'A', 1, '2026-01-05T10:00:00Z', false, 30), play('b1', 'B', 1, '2026-02-01T10:00:00Z', false), { bad: 1 }],
    })
    expect(eps.map((e) => [e.id, e.label, e.fullyWatched, e.playhead])).toEqual([
      ['b1', 'S1 E1', false, 100],
      ['a1-vf', 'S1 E1', true, 30],
    ])
    expect(eps[0]).toMatchObject({ thumbUrl: 'https://t/320.jpg', durationMs: 1_440_000, seriesTitle: 'S B' })
    expect(groupHistory(eps).map((h) => [h.seriesId, h.episodesSeen, h.episodesCompleted, h.lastEpisode])).toEqual([
      ['B', 1, 0, 'S1 E1'],
      ['A', 1, 1, 'S1 E1'],
    ])
    expect(crEpisodeUrl({ id: 'b1', slug: 'ep-1' })).toBe('https://www.crunchyroll.com/fr/watch/b1/ep-1')
  })
})

describe('AniList', () => {
  const media = (id: number, title: string, year: number, score: number | null) => ({
    id,
    siteUrl: `https://anilist.co/anime/${id}`,
    averageScore: score,
    seasonYear: year,
    title: { romaji: title, english: null },
    synonyms: [],
  })

  it('builds one aliased search per show', () => {
    const { query, variables } = anilistQuery([
      { id: 'G1', title: 'Frieren', year: 2023 },
      { id: 'G2', title: 'Dr. STONE', year: 2019 },
    ])
    expect(query).toContain('q0: Page')
    expect(query).toContain('q1: Page')
    expect(query).toContain('$s1: String')
    expect(variables).toEqual({ s0: 'Frieren', s1: 'Dr. STONE' })
  })

  it('matches by title, then by year, else nothing', () => {
    const q = { id: 'G1', title: 'Mushoku Tensei: Jobless Reincarnation', year: 2021 }
    expect(bestMatch([media(1, 'Other', 2021, 50), media(2, 'Mushoku Tensei: Jobless Reincarnation', 2021, 83)], q)?.id).toBe(2)
    expect(bestMatch([media(3, 'Mushoku Tensei: Isekai Ittara Honki Dasu', 2021, 83)], q)?.id).toBe(3)
    expect(bestMatch([media(4, 'Unrelated', 2010, 60)], q)).toBeNull()
  })

  it('parses a response by alias', () => {
    const batch = [
      { id: 'G1', title: 'Frieren', year: 2023 },
      { id: 'G2', title: 'Nothing', year: 2020 },
    ]
    const raw = { data: { q0: { media: [media(9, 'Frieren', 2023, 91)] }, q1: { media: [] } } }
    expect(parseAnilist(raw, batch)).toEqual({ G1: { score: 91, url: 'https://anilist.co/anime/9' }, G2: null })
  })

  it('colours and caches', () => {
    expect(ratingTone(4.8, 'crunchyroll')).toBe('great')
    expect(ratingTone(4.5, 'crunchyroll')).toBe('good')
    expect(ratingTone(4.1, 'crunchyroll')).toBe('mixed')
    expect(ratingTone(3.2, 'crunchyroll')).toBe('bad')
    expect(ratingTone(85, 'anilist')).toBe('great')
    expect(ratingTone(55, 'anilist')).toBe('bad')
    expect(isFresh({ rating: null, at: 0 }, ANILIST_MISS_TTL - 1)).toBe(true)
    expect(isFresh({ rating: null, at: 0 }, ANILIST_MISS_TTL + 1)).toBe(false)
    expect(isFresh(undefined, 0)).toBe(false)
  })
})

describe('pépites', () => {
  const catalogue = [s('A'), s('B', { audioLocales: ['ja-JP'] }), s('C', { votes: 3 }), s('D'), s('A')]

  it('keeps unknown shows with the right audio, or subtitled when allowed', () => {
    const base = { audio: 'fr-FR', subtitle: 'fr-FR', knownIds: ['D'] }
    expect(pickCandidates(catalogue, { ...base, audioMode: 'dub' }).map((x) => x.id)).toEqual(['A'])
    expect(pickCandidates(catalogue, { ...base, audioMode: 'any' }).map((x) => x.id)).toEqual(['A', 'B'])
  })

  it('builds the taste profile from the history', () => {
    const taste = buildTaste({
      audio: 'fr-FR',
      audioMode: 'dub',
      subtitle: null,
      history: [
        { seriesId: 'A', title: 'A', episodesSeen: 12, episodesCompleted: 12 },
        { seriesId: 'B', title: 'B', episodesSeen: 3, episodesCompleted: 2 },
      ],
      favorites: ['A'],
      planned: [{ seriesId: 'A', title: 'A' }, { seriesId: 'Z', title: 'Zed' }],
      series: { A: s('A'), B: s('B') },
    })
    expect(taste.finished.map((x) => x.title)).toEqual(['Show A'])
    expect(taste.started.map((x) => x.title)).toEqual(['Show B'])
    expect(taste.favorites.map((x) => x.title)).toEqual(['Show A'])
    expect(taste.planned).toEqual(['Zed'])

    const prompt = buildPicksPrompt({ taste, candidates: [s('Q')], scores: { Q: 81 }, count: 5, listTitle: 'Pépites IA', mode: 'agent' })
    expect(prompt).toContain('5 « pépites »')
    expect(prompt).toContain('Q | Show Q | 2023 | CR 4.6 (900 votes) | AniList 81')
    expect(prompt).toContain('Réponse de l\'IA')
    expect(prompt).toContain('"list": "Pépites IA"')
    expect(prompt).not.toMatch(/—/)
  })

  it('reads the answer, drops invented ids', () => {
    const answer = 'Voici :\n```json\n{"list": "Pépites", "picks": [{"id": "GAAAAAAAA", "why": "comme Frieren"}, {"id": "GZZZZZZZZ"}, "GAAAAAAAA"]}\n```'
    expect(parsePicksAnswer(answer, ['GAAAAAAAA'])).toEqual({ list: 'Pépites', picks: [{ id: 'GAAAAAAAA', why: 'comme Frieren' }], unknown: ['GZZZZZZZZ'] })
    expect(parsePicksAnswer('GAAAAAAAA et GBBBBBBBB', ['GAAAAAAAA', 'GBBBBBBBB']).picks.map((p) => p.id)).toEqual(['GAAAAAAAA', 'GBBBBBBBB'])
  })
})

describe('history helpers', () => {
  const now = Date.parse('2026-12-09T18:00:00')
  it('buckets plays by day', async () => {
    const { dayBucket, groupConsecutive, formatMinutes } = await import('../src/lists/crLists')
    expect(dayBucket('2026-12-09T08:00:00', now)).toBe("Aujourd'hui")
    expect(dayBucket('2026-12-08T23:00:00', now)).toBe('Hier')
    expect(dayBucket('2026-12-05T10:00:00', now)).toBe('Cette semaine')
    expect(dayBucket('2026-12-01T10:00:00', now)).toBe('Ce mois-ci')
    expect(dayBucket('2026-10-01T10:00:00', now)).toBe('octobre 2026')
    expect(dayBucket(null, now)).toBe('Date inconnue')
    expect(groupConsecutive([1, 1, 2, 1], String).map((g) => [g.key, g.items.length])).toEqual([
      ['1', 2],
      ['2', 1],
      ['1', 1],
    ])
    expect(formatMinutes(24 * 60_000)).toBe('24 min')
    expect(formatMinutes(65 * 60_000)).toBe('1 h 05')
  })
})

describe('seriesIdFromHref', () => {
  it('reads the id of a card link', async () => {
    const { seriesIdFromHref } = await import('../src/lists/crRoute')
    expect(seriesIdFromHref('/fr/series/GRE50KV36/black-clover')).toBe('GRE50KV36')
    expect(seriesIdFromHref('https://www.crunchyroll.com/series/GT00378018')).toBe('GT00378018')
    expect(seriesIdFromHref('/fr/watch/GX1/ep')).toBeNull()
    expect(seriesIdFromHref(null)).toBeNull()
  })
})

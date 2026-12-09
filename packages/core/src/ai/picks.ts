import { z } from 'zod'
import { hasAudio, hasSubtitles, type CrSeries } from '../api/crunchyrollApi'
import { languageLabel } from '../api/languages'

/**
 * "Pépites": the user's own AI (Claude, ChatGPT, Gemini...) picks shows for them. No key, no server: the view builds a
 * prompt holding the user's tastes and a catalogue of candidates, the user pastes it in their AI, then pastes the
 * answer back; only ids of the catalogue are kept.
 */

/** A show the user knows, as the AI reads it. */
export interface TasteShow {
  title: string
  genres: string[]
  year: number | null
  /** Crunchyroll average (/5). */
  crRating: number | null
  /** The user's own rating (/10 or /5 per integration), if any. */
  myRating?: number | null
}

export interface TasteProfile {
  /** Preferred audio, e.g. "fr-FR". */
  audio: string
  /** dub: only shows with that audio track; any: subtitles are fine. */
  audioMode: 'dub' | 'any'
  subtitle: string | null
  finished: TasteShow[]
  started: TasteShow[]
  favorites: TasteShow[]
  /** Titles already in the watchlist or a Crunchylist (not to suggest). */
  planned: string[]
}

export interface PicksRequest {
  taste: TasteProfile
  candidates: CrSeries[]
  /** Community score of a candidate (e.g. AniList /100), by series id. */
  scores?: Record<string, number | null | undefined>
  count: number
  listTitle: string
  /** Free text of the user ("plutôt court", "pas d'horreur"...). */
  wishes?: string
  /**
   * agent: read on crunchyroll.com by a browser agent (Claude in Chrome, Gemini in Chrome...), which writes its answer
   * in the panel itself; chat: pasted in a chat, the answer is pasted back.
   */
  mode?: 'agent' | 'chat'
}

export const PICKS_MAX_CANDIDATES = 300

/** What the view (or the bridge) knows of the user, to build their taste profile. */
export interface TasteSource {
  audio: string
  audioMode: 'dub' | 'any'
  subtitle: string | null
  history: { seriesId: string; title: string; episodesSeen: number; episodesCompleted: number }[]
  favorites: string[]
  /** Watchlist and Crunchylists. */
  planned: { seriesId: string; title: string }[]
  series: Record<string, CrSeries | undefined>
  /** The user's own ratings (integration), by series id. */
  myRatings?: Record<string, number | null | undefined>
}

const tasteShow = (src: TasteSource, id: string, title: string): TasteShow => {
  const s = src.series[id]
  return { title: s?.title || title, genres: s?.categories ?? [], year: s?.year ?? null, crRating: s?.rating ?? null, myRating: src.myRatings?.[id] ?? null }
}

/** Finished = every known episode fully watched; the rest of the history is "started". */
export function buildTaste(src: TasteSource): TasteProfile {
  const finished: TasteShow[] = []
  const started: TasteShow[] = []
  for (const h of src.history) {
    const total = src.series[h.seriesId]?.episodes ?? 0
    const show = tasteShow(src, h.seriesId, h.title)
    if (total > 0 && h.episodesCompleted >= total) finished.push(show)
    else if (h.episodesSeen > 0) started.push(show)
  }
  const historyIds = new Set(src.history.map((h) => h.seriesId))
  return {
    audio: src.audio,
    audioMode: src.audioMode,
    subtitle: src.subtitle,
    finished,
    started,
    favorites: src.favorites.map((id) => tasteShow(src, id, src.planned.find((p) => p.seriesId === id)?.title ?? id)),
    planned: [...new Set(src.planned.filter((p) => !historyIds.has(p.seriesId)).map((p) => src.series[p.seriesId]?.title || p.title))],
  }
}

/** Candidates worth sending: right audio (or subtitles), not known, enough votes; best first, capped. */
export function pickCandidates(
  catalogue: CrSeries[],
  options: { audio: string; audioMode: 'dub' | 'any'; subtitle: string | null; knownIds: Iterable<string>; minVotes?: number; max?: number },
): CrSeries[] {
  const known = new Set(options.knownIds)
  const seen = new Set<string>()
  return catalogue
    .filter((s) => {
      if (known.has(s.id) || seen.has(s.id)) return false
      seen.add(s.id)
      if ((s.votes ?? 0) < (options.minVotes ?? 50)) return false
      if (hasAudio(s, options.audio)) return true
      return options.audioMode === 'any' && (!options.subtitle || hasSubtitles(s, options.subtitle) || s.subtitleLocales.length === 0)
    })
    .slice(0, options.max ?? PICKS_MAX_CANDIDATES)
}

const showLine = (s: TasteShow) =>
  [s.title, s.year ?? '', s.genres.slice(0, 3).join('/'), s.crRating != null ? `CR ${s.crRating.toFixed(1)}` : '', s.myRating != null ? `ma note ${s.myRating}` : '']
    .filter(Boolean)
    .join(' · ')

const section = (title: string, shows: TasteShow[], max: number) =>
  shows.length ? `### ${title} (${shows.length})\n${shows.slice(0, max).map((s) => `- ${showLine(s)}`).join('\n')}${shows.length > max ? `\n- … et ${shows.length - max} autres` : ''}` : ''

/** The whole prompt, in French, ending with the exact answer format. */
export function buildPicksPrompt(req: PicksRequest): string {
  const { taste } = req
  const audio = languageLabel(taste.audio)
  const audioRule =
    taste.audioMode === 'dub'
      ? `Je regarde uniquement en audio ${audio} : tous les candidats ci-dessous ont cette piste audio.`
      : `Je préfère l'audio ${audio} mais la VO sous-titrée me va : marque [${audio.split(' ')[0]}] les séries doublées si ça compte dans ton choix.`
  const candidates = req.candidates.map((s) => {
    const score = req.scores?.[s.id]
    return [
      s.id,
      s.title,
      s.year ?? '?',
      `CR ${s.rating != null ? s.rating.toFixed(1) : '?'} (${s.votes ?? 0} votes)`,
      score != null ? `AniList ${score}` : '',
      `${s.seasons}s/${s.episodes}ép`,
      hasAudio(s, taste.audio) ? `audio ${audio}` : 'VOST',
      s.categories.slice(0, 4).join(','),
      s.description.replace(/\s+/g, ' ').slice(0, 110),
    ]
      .filter((x) => x !== '')
      .join(' | ')
  })

  return [
    `Tu es mon conseiller anime. Trouve-moi ${req.count} « pépites » sur Crunchyroll : des séries que je n'ai pas vues et qui ont de grandes chances de me plaire, en évitant les évidences que tout le monde connaît si de meilleures options existent.`,
    '',
    '## Mes goûts',
    audioRule,
    section('Terminées', taste.finished, 80),
    section('En cours', taste.started, 40),
    section('Favoris', taste.favorites, 40),
    req.wishes?.trim() ? `### Mes envies du moment\n${req.wishes.trim()}` : '',
    taste.planned.length ? `### Déjà prévues (ne pas proposer)\n${taste.planned.slice(0, 150).join(' ; ')}` : '',
    '',
    `## Catalogue de candidats (${candidates.length})`,
    'Format : id | titre | année | note Crunchyroll | note AniList | saisons/épisodes | audio | genres | résumé',
    candidates.join('\n'),
    '',
    '## Consignes',
    `- Choisis exactement ${req.count} séries, uniquement dans le catalogue ci-dessus, avec leur id exact.`,
    '- Appuie-toi sur ce que j\'ai terminé et mis en favori (genres, ton, notes), pas seulement sur la popularité.',
    '- Varie un peu les genres et classe de la plus sûre à la plus audacieuse.',
    '- Pour chacune, une raison courte et personnelle (en lien avec une série que j\'ai aimée).',
    ...(req.mode === 'agent'
      ? [
          '- Tu es sur crunchyroll.com : tu peux ouvrir la page d\'une série (https://www.crunchyroll.com/series/<id>) pour vérifier un doute, puis reviens sur cet onglet.',
          '',
          '## Rendre ta réponse',
          `Écris ce JSON dans le champ « Réponse de l'IA » du panneau « Pépites IA » (extension Better Crunchyroll), puis clique « Ajouter à ${req.listTitle} ».`,
          'Si tu peux exécuter du JavaScript dans la page, `await betterCr.addPicks(<le JSON>)` fait la même chose.',
        ]
      : ['', 'Réponds par ce bloc JSON, et rien d\'autre après :']),
    '```json',
    `{"list": "${req.listTitle}", "picks": [{"id": "GXXXXXXXX", "why": "raison courte"}]}`,
    '```',
  ]
    .filter((line) => line !== '')
    .join('\n')
    .replace(/\n(##+ )/g, '\n\n$1')
}

export interface Pick {
  id: string
  why: string
}

const answerSchema = z.object({
  list: z.string().optional(),
  picks: z.array(z.union([z.string(), z.object({ id: z.string(), why: z.string().optional().default('') })])),
})

/** JSON objects found in a text: fenced blocks first, then any balanced {...} holding "picks". */
function jsonCandidates(text: string): string[] {
  const out = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1] ?? '')
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) out.push(text.slice(start, end + 1))
  return out
}

/**
 * Reads the AI's answer. Keeps only ids of `known` (the catalogue sent): an invented id is reported, never added.
 * Falls back to bare ids ("G4PH0WXVJ") when the JSON is broken.
 */
export function parsePicksAnswer(text: string, known: Iterable<string>): { list: string | null; picks: Pick[]; unknown: string[] } {
  const knownSet = new Set(known)
  let list: string | null = null
  let raw: Pick[] | null = null
  for (const candidate of jsonCandidates(text)) {
    try {
      const r = answerSchema.safeParse(JSON.parse(candidate))
      if (!r.success) continue
      list = r.data.list?.trim() || null
      raw = r.data.picks.map((p) => (typeof p === 'string' ? { id: p, why: '' } : { id: p.id, why: p.why }))
      break
    } catch {
      // not JSON: try the next one
    }
  }
  raw ??= [...text.matchAll(/\b(G[A-Z0-9]{7,11})\b/g)].map((m) => ({ id: m[1] as string, why: '' }))
  const picks: Pick[] = []
  const unknown: string[] = []
  const seen = new Set<string>()
  for (const p of raw) {
    const id = p.id.trim().toUpperCase()
    if (seen.has(id)) continue
    seen.add(id)
    if (knownSet.has(id)) picks.push({ id, why: p.why.trim() })
    else unknown.push(id)
  }
  return { list, picks, unknown }
}

/** Chat pages of the usual assistants (the prompt goes through the clipboard: too long for a URL). */
export const AI_CHATS = [
  { name: 'Claude', url: 'https://claude.ai/new' },
  { name: 'ChatGPT', url: 'https://chatgpt.com/' },
  { name: 'Gemini', url: 'https://gemini.google.com/app' },
  { name: 'Le Chat', url: 'https://chat.mistral.ai/chat' },
] as const

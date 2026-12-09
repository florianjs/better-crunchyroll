import {
  ANILIST_BATCH,
  ANILIST_URL,
  anilistQuery,
  chunk,
  isFresh,
  parseAnilist,
  parseExternalQueries,
  parseExternalRatings,
  type CachedRating,
  type ExternalQuery,
  type ExternalRating,
  type ExternalRatings,
} from '@better-crunchyroll/core'

/** Content script → background: AniList scores of shows (the background has the host permission and the cache). */
export interface RatingsMessage {
  type: 'bcr:ratings:lookup'
  queries: ExternalQuery[]
}

export function parseRatingsMessage(message: unknown): RatingsMessage | null {
  const m = message as { type?: unknown; queries?: unknown } | null
  if (m?.type !== 'bcr:ratings:lookup') return null
  const queries = parseExternalQueries(m.queries)
  return queries ? { type: 'bcr:ratings:lookup', queries } : null
}

/** The content-script side: asks the background. */
export function anilistRatings(send: (message: RatingsMessage) => Promise<unknown>): ExternalRatings {
  return {
    name: 'AniList',
    async lookup(queries) {
      return parseExternalRatings(await send({ type: 'bcr:ratings:lookup', queries }))
    },
  }
}

interface Store {
  get(): Promise<Record<string, CachedRating>>
  set(value: Record<string, CachedRating>): Promise<void>
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * The background side: cache first, then AniList by batches, one request at a time (AniList allows ~30 a minute).
 * Shows not fetched (rate limit, network) are left out of the answer: asked again next time.
 */
export function createAnilistFetcher(store: Store, fetchFn: typeof fetch = fetch) {
  let queue: Promise<unknown> = Promise.resolve()
  let pauseUntil = 0

  async function fetchBatch(batch: ExternalQuery[]): Promise<Record<string, ExternalRating | null> | null> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const wait = pauseUntil - Date.now()
      if (wait > 0) {
        if (wait > 65_000) return null
        await sleep(wait)
      }
      const res = await fetchFn(ANILIST_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(anilistQuery(batch)),
      })
      const remaining = Number(res.headers.get('x-ratelimit-remaining') ?? '10')
      if (res.status === 429) {
        pauseUntil = Date.now() + Math.min(Number(res.headers.get('retry-after') ?? '60'), 120) * 1000
        continue
      }
      if (remaining < 2) pauseUntil = Date.now() + 60_000
      if (!res.ok) return null
      return parseAnilist(await res.json(), batch)
    }
    return null
  }

  async function lookup(queries: ExternalQuery[]): Promise<Record<string, ExternalRating | null>> {
    const now = Date.now()
    const cache = await store.get()
    const out: Record<string, ExternalRating | null> = {}
    const missing: ExternalQuery[] = []
    for (const q of queries) {
      const hit = cache[q.id]
      if (isFresh(hit, now)) out[q.id] = hit.rating
      else if (q.title) missing.push(q)
    }
    for (const batch of chunk(missing, ANILIST_BATCH)) {
      const found = await fetchBatch(batch).catch(() => null)
      if (!found) break
      const fresh = await store.get()
      for (const [id, rating] of Object.entries(found)) {
        out[id] = rating
        fresh[id] = { rating, at: Date.now() }
      }
      await store.set(fresh)
    }
    return out
  }

  /** Serialized: the lists view and the cards of the page share one rate limit. */
  return (queries: ExternalQuery[]) => {
    const run = queue.then(() => lookup(queries))
    queue = run.catch(() => undefined)
    return run
  }
}

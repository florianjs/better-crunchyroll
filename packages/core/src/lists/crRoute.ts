/** Our view replaces these pages: /watchlist, /crunchylists and /crunchylists/<id>, with or without a locale prefix. */
export function crViewRoute(pathname: string): { kind: 'watchlist' } | { kind: 'list'; id: string } | { kind: 'lists' } | null {
  const m = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(watchlist|crunchylists)(?:\/([0-9a-f-]{36}))?\/?$/i.exec(pathname)
  if (!m) return null
  if (m[1]?.toLowerCase() === 'watchlist') return { kind: 'watchlist' }
  return m[2] ? { kind: 'list', id: m[2].toLowerCase() } : { kind: 'lists' }
}

/** Series id of a link to a series page ("/fr/series/GRE50KV36/black-clover" → "GRE50KV36"). */
export function seriesIdFromHref(href: string | null | undefined): string | null {
  return href ? (/\/series\/([A-Z0-9]{6,})(?:[/?#]|$)/.exec(href)?.[1] ?? null) : null
}

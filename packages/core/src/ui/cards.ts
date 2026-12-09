import { createCrClient } from '../api/crClient'
import { chunk, CR_OBJECTS_CHUNK, type CrSeries } from '../api/crunchyrollApi'
import { seriesIdFromHref } from '../lists/crRoute'
import { crViewItem } from '../lists/crView'
import { ratingTone, TONE_COLORS, type ExternalRating, type ExternalRatings } from '../ratings/anilist'

const CARD = '[data-t~="series-card"]'
const BADGE = 'data-bcr-rating'
const FONT = 'DMSans, "Helvetica Neue", helvetica, sans-serif'

export interface CrCardBadgesOptions {
  /** RPC channel of the bridge (the same as the lists view). */
  channel: string
  external?: ExternalRatings | null
  isValid: () => boolean
}

function pill(text: string, color: string, title: string, href?: string): HTMLElement {
  const el = document.createElement(href ? 'a' : 'span')
  if (el instanceof HTMLAnchorElement && href) {
    el.href = href
    el.target = '_blank'
    el.rel = 'noopener noreferrer'
    el.addEventListener('click', (e) => e.stopPropagation())
  }
  el.title = title
  el.textContent = text
  Object.assign(el.style, {
    display: 'inline-flex',
    alignItems: 'center',
    height: '20px',
    padding: '0 6px',
    borderRadius: '4px',
    color,
    backgroundColor: `${color}1f`,
    font: `700 12px/20px ${FONT}`,
    fontVariantNumeric: 'tabular-nums',
    textDecoration: 'none',
    position: 'relative',
    zIndex: '2',
  })
  return el
}

/**
 * Crunchyroll and AniList ratings under the site's own cards (home, browse, simulcast, search...), after the language
 * tags. The site re-renders its cards: badges are put back by a MutationObserver, once per card.
 */
export function startCrCardBadges({ channel, external, isValid }: CrCardBadgesOptions): void {
  const client = createCrClient(channel)
  const series = new Map<string, CrSeries | null>()
  const scores = new Map<string, ExternalRating | null>()
  const pending = new Set<string>()
  let anilist = true
  let timer: ReturnType<typeof setTimeout> | null = null
  let fetching = false

  crViewItem.getValue().then((p) => {
    anilist = p.anilist
    renderAll()
  })
  ;(globalThis as { chrome?: { storage?: { onChanged?: { addListener(cb: (changes: Record<string, { newValue?: unknown }>) => void): void } } } }).chrome?.storage?.onChanged?.addListener(
    (changes) => {
      const next = (changes['bcr:view']?.newValue as { anilist?: boolean } | undefined)?.anilist
      if (next === undefined || next === anilist) return
      anilist = next
      renderAll(true)
      if (anilist) queueAll()
    },
  )

  function badge(id: string): HTMLElement | null {
    const s = series.get(id)
    const ext = anilist ? scores.get(id) : undefined
    if (!s?.rating && !ext?.score) return null
    const box = document.createElement('div')
    box.setAttribute(BADGE, id)
    // own line under the language tags, never wrapped: the pills line up from one card to the next
    Object.assign(box.style, { display: 'flex', flexWrap: 'nowrap', alignItems: 'center', gap: '6px', marginTop: '8px', width: '100%' })
    if (s?.rating) box.append(pill(`★ ${s.rating.toFixed(1)}`, TONE_COLORS[ratingTone(s.rating, 'crunchyroll')], `Note Crunchyroll : ${s.rating.toFixed(1)}/5 (${(s.votes ?? 0).toLocaleString('fr-FR')} votes)`))
    if (ext?.score != null) box.append(pill(`AL ${ext.score}%`, TONE_COLORS[ratingTone(ext.score, 'anilist')], 'Note AniList (communauté)', ext.url))
    return box
  }

  function render(card: Element, id: string, force = false) {
    const existing = card.querySelector(`[${BADGE}]`)
    if (existing && existing.getAttribute(BADGE) === id && !force) return
    existing?.remove()
    const el = badge(id)
    if (!el) return
    const footer = card.querySelector('[class*="browse-card__footer"]')
    if (footer) footer.after(el)
    else card.querySelector('[class*="browse-card__body"]')?.append(el)
  }

  function cards(): { card: Element; id: string }[] {
    return [...document.querySelectorAll(CARD)].flatMap((card) => {
      const id = seriesIdFromHref(card.querySelector('a[href*="/series/"]')?.getAttribute('href'))
      return id ? [{ card, id }] : []
    })
  }

  function renderAll(force = false) {
    for (const { card, id } of cards()) if (series.has(id)) render(card, id, force)
  }

  function queueAll() {
    for (const { id } of cards()) if (!series.has(id) || (anilist && external && !scores.has(id))) pending.add(id)
    schedule()
  }

  function schedule() {
    if (timer || !pending.size) return
    timer = setTimeout(flush, 350)
  }

  async function flush() {
    timer = null
    if (fetching || !isValid()) return
    fetching = true
    const ids = [...pending]
    pending.clear()
    try {
      const missing = ids.filter((id) => !series.has(id))
      for (const part of chunk(missing, CR_OBJECTS_CHUNK)) {
        const found = await client.series(part)
        for (const id of part) series.set(id, null)
        for (const s of found) series.set(s.id, s)
      }
      renderAll()
      if (anilist && external) {
        const queries = ids.filter((id) => !scores.has(id) && series.get(id)).map((id) => ({ id, title: series.get(id)?.title ?? '', year: series.get(id)?.year ?? null }))
        for (const part of chunk(queries, 24)) {
          for (const [id, r] of Object.entries(await external.lookup(part))) scores.set(id, r)
          renderAll(true)
        }
      }
    } catch {
      // the bridge or AniList is not answering: the cards simply stay without badges
    } finally {
      fetching = false
      schedule()
    }
  }

  let scan: ReturnType<typeof setTimeout> | null = null
  const observer = new MutationObserver(() => {
    if (!isValid()) return observer.disconnect()
    if (scan) return
    scan = setTimeout(() => {
      scan = null
      renderAll()
      queueAll()
    }, 250)
  })
  observer.observe(document.body, { childList: true, subtree: true })
  queueAll()
}

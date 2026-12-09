import {
  companionSeries,
  COMPANION_PROTOCOL,
  crSeriesUrl,
  parseLookupResponse,
  parseUpdateResponse,
  type CompanionRecord,
  type CompanionRequest,
  type CrIntegration,
} from '@better-crunchyroll/core'

/** Messages between the content script and the background of Better Crunchyroll (never from another extension). */
export type CompanionMessage =
  | { type: 'bcr:companion:state' }
  | { type: 'bcr:companion:decide'; id: string; approved: boolean }
  | { type: 'bcr:companion:call'; request: CompanionRequest }

export interface CompanionStateAnswer {
  /** The allowed companion, else one waiting for an answer, else the last refused one. */
  companion: CompanionRecord | null
}

export function isCompanionMessage(message: unknown): message is CompanionMessage {
  const m = message as { type?: unknown } | null
  return typeof m?.type === 'string' && ['bcr:companion:state', 'bcr:companion:decide', 'bcr:companion:call'].includes(m.type)
}

/** The companion's ratings and statuses, through our background (content scripts cannot message other extensions). */
export function companionIntegration(record: Pick<CompanionRecord, 'name' | 'statuses'>, send: (message: CompanionMessage) => Promise<unknown>): CrIntegration {
  return {
    name: record.name,
    statuses: record.statuses,
    async lookup(seriesIds) {
      return parseLookupResponse(await send({ type: 'bcr:companion:call', request: { type: 'bcr:lookup', protocol: COMPANION_PROTOCOL, seriesIds } }))
    },
    async update(item, patch) {
      const url = crSeriesUrl({ id: item.seriesId, slug: item.series?.slug ?? '' })
      const request: CompanionRequest = { type: 'bcr:update', protocol: COMPANION_PROTOCOL, series: companionSeries(item, url), patch }
      return parseUpdateResponse(await send({ type: 'bcr:companion:call', request }))
    },
  }
}

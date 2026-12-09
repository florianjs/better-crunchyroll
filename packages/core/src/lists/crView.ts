import type { CrSort } from './crLists'

export interface CrViewPrefs {
  /** Only shows with the audio track below. */
  audioOnly: boolean
  /** Audio language chosen by the user; null = the Crunchyroll profile's. */
  audio: string | null
  layout: 'rows' | 'grid'
  sort: CrSort
  /** AniList scores (sends titles and years of the shows on screen to AniList). */
  anilist: boolean
  /** HISTORIQUE tab: one row per episode, or per show. */
  historyView: 'episodes' | 'series'
}

const KEY = 'bcr:view'
export const CR_VIEW_FALLBACK: CrViewPrefs = { audioOnly: false, audio: null, layout: 'rows', sort: 'manual', anilist: true, historyView: 'episodes' }

interface StorageArea {
  get(key: string): Promise<Record<string, unknown>>
  set(items: Record<string, unknown>): Promise<void>
}

/** The extension's own storage (not the site's); absent outside an extension (tests): preferences are not kept. */
const area = () => (globalThis as { chrome?: { storage?: { local?: StorageArea } } }).chrome?.storage?.local

/** Stored preferences, with the defaults; `vfOnly` (before the audio language could be chosen) becomes `audioOnly`. */
export function readViewPrefs(stored: unknown): CrViewPrefs {
  const s = (typeof stored === 'object' && stored !== null ? stored : {}) as Partial<CrViewPrefs> & { vfOnly?: boolean }
  const { vfOnly, ...rest } = s
  return { ...CR_VIEW_FALLBACK, ...(vfOnly !== undefined && rest.audioOnly === undefined ? { audioOnly: vfOnly } : {}), ...rest }
}

/** Display preferences of the lists view (also read by the rating badges of the site's cards). */
export const crViewItem = {
  async getValue(): Promise<CrViewPrefs> {
    return readViewPrefs((await area()?.get(KEY))?.[KEY])
  },
  async setValue(prefs: CrViewPrefs): Promise<void> {
    await area()?.set({ [KEY]: prefs })
  },
}

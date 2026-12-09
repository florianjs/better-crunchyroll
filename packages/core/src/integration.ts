import type { CrItem } from './lists/crLists'

/** What an integration knows about one show: the user's own rating and status. */
export interface CrEntryState {
  rating: number | null
  status: string | null
  favorite: boolean
}

export type CrEntryPatch = Partial<CrEntryState>

/**
 * Optional companion service that keeps the user's ratings and statuses. With one, every row shows
 * stars and a status menu, and the favorite is mirrored there; without one, the view stays pure Crunchyroll.
 */
export interface CrIntegration {
  /** Shown in error messages ("<name> injoignable..."). */
  name: string
  statuses: readonly { value: string; label: string }[]
  /** State of the given Crunchyroll series; unknown ones are simply absent. */
  lookup(seriesIds: string[]): Promise<Record<string, CrEntryState>>
  /** Creates the entry on first use when needed. */
  update(item: CrItem, patch: CrEntryPatch): Promise<CrEntryState>
}

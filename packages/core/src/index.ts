// Crunchyroll API (pure parsing + the client that runs in the page)
export * from './api/crunchyrollApi'
export * from './api/titles'
export * from './api/crRpc'
export * from './api/crApi'
export * from './api/crSession'
export * from './api/crTools'
export * from './api/languages'
export { createCrClient, onCrListsChanged } from './api/crClient'
// AI picks ("pépites") and external ratings
export * from './ai/picks'
export * from './ratings/anilist'
// Lists logic (filters, sorts, reorder and copy plans)
export * from './lists/crLists'
export * from './lists/crRoute'
export type { CrTab } from './lists/crStore'
// Extension point and MAIN-world entry point (the UI is in '@better-crunchyroll/core/ui')
export * from './integration'
export * from './companion'
export { startCrBridge, type CrBridgeOptions } from './bridge'

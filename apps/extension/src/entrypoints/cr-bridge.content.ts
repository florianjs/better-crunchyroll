import { defineContentScript } from '#imports'
import { startCrBridge } from '@better-crunchyroll/core'

/**
 * MAIN world, before the site's code: reuses the session crunchyroll.com already has, serves the lists view and
 * exposes `window.betterCr` (the Crunchyroll API, without any secret) for the console.
 */
export default defineContentScript({
  matches: ['https://www.crunchyroll.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    startCrBridge(window, { channel: 'better-crunchyroll', globalName: 'betterCr' })
  },
})

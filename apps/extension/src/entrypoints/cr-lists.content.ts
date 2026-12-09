import '@better-crunchyroll/core/style.css'
import { browser, createShadowRootUi, defineContentScript } from '#imports'
import { setIntegration, startCrCardBadges, startCrLists, type CrCompanionLink } from '@better-crunchyroll/core/ui'
import { companionIntegration, type CompanionMessage, type CompanionStateAnswer } from '../lib/companion'
import { anilistRatings, type RatingsMessage } from '../lib/ratings'

const send = (message: CompanionMessage | RatingsMessage): Promise<unknown> => browser.runtime.sendMessage(message)

/**
 * Watchlist, favorites, Crunchylists and history pages, improved; with the ratings of a companion extension if allowed.
 * Everywhere else: Crunchyroll and AniList ratings under the site's cards.
 */
export default defineContentScript({
  matches: ['https://www.crunchyroll.com/*'],
  runAt: 'document_idle',
  cssInjectionMode: 'ui',
  async main(ctx) {
    const { companion: record } = ((await send({ type: 'bcr:companion:state' }).catch(() => null)) ?? { companion: null }) as CompanionStateAnswer
    const companion: CrCompanionLink | null = record && {
      name: record.name,
      approved: record.approved,
      async allow() {
        await send({ type: 'bcr:companion:decide', id: record.id, approved: true })
        await setIntegration(companionIntegration(record, send))
      },
      async deny() {
        await send({ type: 'bcr:companion:decide', id: record.id, approved: false })
        await setIntegration(null)
      },
    }

    const external = anilistRatings(send)
    startCrCardBadges({ channel: 'better-crunchyroll', external, isValid: () => ctx.isValid })

    startCrLists(
      {
        isValid: () => ctx.isValid,
        onNavigate: (callback) => ctx.addEventListener(window, 'wxt:locationchange', (event) => callback(event.newUrl.pathname)),
        createUi: ({ name, onMount, onRemove }) =>
          createShadowRootUi(ctx, { name, position: 'inline', anchor: 'body', append: 'last', onMount: (container, _shadow, host) => onMount(container, host), onRemove }),
      },
      {
        channel: 'better-crunchyroll',
        name: 'better-crunchyroll',
        integration: record?.approved ? companionIntegration(record, send) : null,
        companion,
        external,
      },
    )
  },
})

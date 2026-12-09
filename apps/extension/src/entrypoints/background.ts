import { activeCompanion, companionHelloSchema, decideCompanion, pendingCompanion, recordHello, type CachedRating, type CompanionRecord } from '@better-crunchyroll/core'
import { browser, defineBackground, storage } from '#imports'
import { isCompanionMessage, type CompanionMessage, type CompanionStateAnswer } from '../lib/companion'
import { createAnilistFetcher, parseRatingsMessage } from '../lib/ratings'

/** Companion extensions that said hello, with the user's decision for each. */
const companionsItem = storage.defineItem<CompanionRecord[]>('local:companions', { fallback: [] })

/** AniList scores by Crunchyroll series id (titles of shows on screen only; refreshed weekly). */
const anilistItem = storage.defineItem<Record<string, CachedRating>>('local:anilist', { fallback: {} })
const lookupAnilist = createAnilistFetcher({ get: () => anilistItem.getValue(), set: (v) => anilistItem.setValue(v) })

const errorText =(error: unknown) => (error instanceof Error ? error.message : String(error))

async function answer(message: CompanionMessage): Promise<unknown> {
  const records = await companionsItem.getValue()
  switch (message.type) {
    case 'bcr:companion:state': {
      const refused = records.filter((r) => r.approved === false).sort((a, b) => b.lastSeen - a.lastSeen)[0] ?? null
      return { companion: activeCompanion(records) ?? pendingCompanion(records) ?? refused } satisfies CompanionStateAnswer
    }
    case 'bcr:companion:decide':
      await companionsItem.setValue(decideCompanion(records, message.id, message.approved))
      return { ok: true }
    case 'bcr:companion:call': {
      const active = activeCompanion(records)
      if (!active) return { ok: false, error: 'Aucune extension compagnon autorisée.' }
      try {
        return await browser.runtime.sendMessage(active.id, message.request)
      } catch (error) {
        return { ok: false, error: `${active.name} ne répond pas (${errorText(error)})` }
      }
    }
  }
}

export default defineBackground(() => {
  // a companion introduces itself; the browser guarantees sender.id
  browser.runtime.onMessageExternal.addListener((message: unknown, sender, sendResponse) => {
    const hello = companionHelloSchema.safeParse(message)
    if (!hello.success || !sender.id) return
    const id = sender.id
    companionsItem
      .getValue()
      .then((records) => recordHello(records, id, hello.data, Date.now()))
      .then(async (records) => {
        await companionsItem.setValue(records)
        sendResponse({ ok: true, approved: records.find((r) => r.id === id)?.approved ?? null })
      })
    return true
  })

  // our own content scripts only
  browser.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (sender.id !== browser.runtime.id) return
    const ratings = parseRatingsMessage(message)
    if (ratings) {
      lookupAnilist(ratings.queries).then(sendResponse, () => sendResponse({}))
      return true
    }
    if (!isCompanionMessage(message)) return
    answer(message).then(sendResponse, (error: unknown) => sendResponse({ ok: false, error: errorText(error) }))
    return true
  })
})

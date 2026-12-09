import { CrApi } from './api/crApi'
import { crSeriesUrl } from './api/crunchyrollApi'
import { CR_EVENT, CR_METHODS, CR_RESPONSE, isCrRequest, type CrAsyncMethods, type CrEvent, type CrResponse } from './api/crRpc'
import { captureSession } from './api/crSession'
import { addMany, addPicks, candidates, findList, pepites, type PepitesParams } from './api/crTools'

export interface CrBridgeOptions {
  /** RPC channel shared with the lists UI of the same extension. */
  channel: string
  /** Name of the console helper on `window` (e.g. "betterCr"): the Crunchyroll API, without any secret. */
  globalName?: string
}

/**
 * MAIN world, before the site's code (`runAt: 'document_start'`): captures the session the site already uses, then
 * serves the lists UI (ISOLATED world, through postMessage). The session token stays in this closure: it is never
 * sent in a message nor exposed on `window`.
 */
export function startCrBridge(win: Window & typeof globalThis, { channel, globalName }: CrBridgeOptions): void {
  const globals = win as unknown as Record<string, unknown>
  if (globalName && globals[globalName]) return
  const session = captureSession(win)
  const api = new CrApi(session, session.fetch)
  const methods: CrAsyncMethods = api

  win.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.source !== win || !isCrRequest(event.data, channel)) return
    const { id, method, args } = event.data
    const fn = methods[method] as (...a: unknown[]) => Promise<unknown>
    const reply = (res: CrResponse) => win.postMessage(res, win.location.origin)
    fn.apply(api, args).then(
      (result) => reply({ type: CR_RESPONSE, channel, id, ok: true, result }),
      (error: unknown) => reply({ type: CR_RESPONSE, channel, id, ok: false, error: error instanceof Error ? error.message : String(error) }),
    )
  })

  const changed = () => win.postMessage({ type: CR_EVENT, channel, name: 'lists-changed' } satisfies CrEvent, win.location.origin)
  const thenChanged = async <T>(run: Promise<T>): Promise<T> => {
    try {
      return await run
    } finally {
      changed()
    }
  }

  if (globalName) {
    globals[globalName] = Object.freeze({
      ...Object.fromEntries(CR_METHODS.map((m) => [m, methods[m].bind(api)])),
      findList: (titleOrId: string) => findList(methods, titleOrId),
      candidates: (params?: Parameters<typeof candidates>[1]) => candidates(methods, params),
      addMany: (listTitle: string, ids: string[], options?: { create?: boolean }) => thenChanged(addMany(methods, listTitle, ids, options)),
      /** For browser agents: the user's tastes + candidates as a prompt, then `addPicks(answer)`. */
      pepites: async (params?: PepitesParams) => (await pepites(methods, params, win.location.pathname)).prompt,
      addPicks: (answer: unknown, listTitle?: string) => thenChanged(addPicks(methods, answer, listTitle)),
      url: (id: string, slug = '') => crSeriesUrl({ id, slug }),
    })
  }
}

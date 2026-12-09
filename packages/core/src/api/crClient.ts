import { CR_REQUEST, isCrEvent, isCrResponse, type CrAsyncMethods, type CrMethod, type CrRequest } from './crRpc'

/** Calls back when the bridge reports lists changed outside the view. */
export function onCrListsChanged(channel: string, callback: () => void): void {
  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.source === window && isCrEvent(event.data, channel)) callback()
  })
}

const TIMEOUT_MS = 60_000

const clients = new Map<string, CrAsyncMethods>()

/**
 * Crunchyroll API for ISOLATED-world scripts (the lists UI, the rating badges), served by the MAIN-world bridge on
 * `channel`. One client per channel: two would answer each other's requests.
 */
export function createCrClient(channel: string): CrAsyncMethods {
  const known = clients.get(channel)
  if (known) return known
  const client = newClient(channel)
  clients.set(channel, client)
  return client
}

function newClient(channel: string): CrAsyncMethods {
  let nextId = 1
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>()

  window.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (event.source !== window || !isCrResponse(event.data, channel)) return
    const call = pending.get(event.data.id)
    if (!call) return
    pending.delete(event.data.id)
    clearTimeout(call.timer)
    if (event.data.ok) call.resolve(event.data.result)
    else call.reject(new Error(event.data.error))
  })

  const send = <M extends CrMethod>(method: M, args: CrRequest<M>['args']): Promise<unknown> => {
    const id = nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error('Le pont Crunchyroll ne répond pas : recharge la page.'))
      }, TIMEOUT_MS)
      pending.set(id, { resolve, reject, timer })
      window.postMessage({ type: CR_REQUEST, channel, id, method, args } satisfies CrRequest<M>, window.location.origin)
    })
  }

  return new Proxy({} as CrAsyncMethods, {
    get: (_target, method: string) => (...args: unknown[]) => send(method as CrMethod, args as CrRequest['args']),
  })
}

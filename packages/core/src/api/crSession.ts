import type { CrSession } from './crApi'

const ACCOUNT_IN_PATH = /\/content\/v2\/(?:discover\/)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\//i

/** Account id from one of the site's own API URLs (`/content/v2/<account>/...`). */
export function accountFromUrl(url: string): string | null {
  return url.match(ACCOUNT_IN_PATH)?.[1] ?? null
}

type HeadersLike = Headers | Record<string, string> | [string, string][] | undefined

export function authFromHeaders(headers: HeadersLike): string | null {
  if (!headers) return null
  let value: string | null | undefined
  if (headers instanceof Headers) value = headers.get('authorization')
  else if (Array.isArray(headers)) value = headers.find(([k]) => k.toLowerCase() === 'authorization')?.[1]
  else value = Object.entries(headers).find(([k]) => k.toLowerCase() === 'authorization')?.[1]
  return value && /^Bearer\s+\S+$/.test(value) ? value : null
}

/**
 * Watches the site's fetch/XHR calls to the Crunchyroll API and keeps the latest bearer + account id. The values
 * stay in this closure: nothing is put on `window`, logged or sent elsewhere.
 */
export function captureSession(win: Window & typeof globalThis): CrSession & { fetch: typeof fetch } {
  let auth: string | null = null
  let account: string | null = null
  const nativeFetch = win.fetch.bind(win)

  const sniff = (url: string | undefined, header: string | null) => {
    if (!url || !/crunchyroll\.com\/|^\//.test(url)) return
    if (header) auth = header
    account = accountFromUrl(url) ?? account
  }

  win.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
    try {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const header = authFromHeaders(init?.headers as HeadersLike) ?? (input instanceof Request ? authFromHeaders(input.headers) : null)
      sniff(url, header)
    } catch {
      // never break the site
    }
    return nativeFetch(input, init)
  }

  const proto = win.XMLHttpRequest.prototype
  const open = proto.open
  const setHeader = proto.setRequestHeader
  const urls = new WeakMap<XMLHttpRequest, string>()
  proto.open = function (this: XMLHttpRequest, ...args: unknown[]) {
    urls.set(this, String(args[1]))
    return (open as (...a: unknown[]) => void).apply(this, args)
  }
  proto.setRequestHeader = function (this: XMLHttpRequest, name: string, value: string) {
    try {
      if (name.toLowerCase() === 'authorization') sniff(urls.get(this), authFromHeaders({ authorization: value }))
    } catch {
      // idem
    }
    return setHeader.call(this, name, value)
  }

  return {
    auth: () => auth,
    accountId: () => account,
    setAccountId: (id) => {
      account = id
    },
    fetch: nativeFetch,
  }
}

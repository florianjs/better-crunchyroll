import { createApp, type App } from 'vue'
import { createCrClient, onCrListsChanged } from '../api/crClient'
import type { CrIntegration } from '../integration'
import { crViewRoute } from '../lists/crRoute'
import { configureCrStore, crStore, load, type CrTab } from '../lists/crStore'
import type { ExternalRatings } from '../ratings/anilist'
import CrApp from './components/CrApp.vue'

/**
 * What the view needs from the extension framework, as a tiny adapter (see the README): the package does not depend on
 * one WXT version, so each extension keeps its own.
 */
export interface CrListsHost {
  /** False once the extension was reloaded or removed (the old content script must stop). */
  isValid(): boolean
  /** Calls back with the path the page is going to, on every client-side navigation. */
  onNavigate(callback: (pathname: string) => void): void
  /** A shadow-root UI appended to <body>, holding the stylesheet of the content script. */
  createUi(options: {
    name: string
    onMount: (container: HTMLElement, host: HTMLElement) => App
    onRemove: (app: App | undefined) => void
  }): Promise<{ mount(): void; remove(): void }>
}

/** A companion extension (see PROTOCOL.md) as the view shows it: a prompt while undecided, then a menu entry. */
export interface CrCompanionLink {
  name: string
  /** null: the user has not answered yet. */
  approved: boolean | null
  allow(): Promise<void>
  /** Refuse, or disconnect once allowed. */
  deny(): Promise<void>
}

export interface CrListsOptions {
  /** RPC channel of this extension, the same one given to `startCrBridge` in the MAIN world. */
  channel: string
  /** Custom element name of the view (unique per extension). */
  name: string
  integration?: CrIntegration | null
  companion?: CrCompanionLink | null
  /** Community scores (AniList) fetched by the extension's background; the user can turn them off. */
  external?: ExternalRatings | null
}

/** Marks our views: a second extension built on this package does not stack its own on top. */
const VIEW_ATTR = 'data-bcr-view'

/**
 * Replaces the Watchlist and Crunchylists pages of crunchyroll.com with the lists view, following the site's
 * client-side navigation. Call it from a content script that imports `@better-crunchyroll/core/style.css` and injects
 * its CSS in the UI (WXT: `cssInjectionMode: 'ui'`).
 */
export function startCrLists(host: CrListsHost, { channel, name, integration, companion, external }: CrListsOptions): void {
  configureCrStore({ client: createCrClient(channel), integration, external })
  // a browser agent added shows through `betterCr.addPicks` / `addMany`: show them
  onCrListsChanged(channel, () => {
    if (crStore.state.loaded) load()
  })

  let ui: { mount(): void; remove(): void } | null = null
  /** Path where the user asked for the native page: we stay out of the way until they leave it. */
  let nativeOn: string | null = null
  let reopen: HTMLButtonElement | null = null
  let mountedOn: string | null = null

  const unmount = () => {
    ui?.remove()
    ui = null
    mountedOn = null
    document.documentElement.style.removeProperty('overflow')
  }

  const showReopen = (show: boolean) => {
    if (!show) return reopen?.remove()
    if (reopen?.isConnected) return
    reopen = document.createElement('button')
    reopen.textContent = 'Vue améliorée'
    // Crunchyroll's orange pill
    Object.assign(reopen.style, {
      position: 'fixed',
      right: '24px',
      bottom: '24px',
      zIndex: '2147483000',
      height: '40px',
      padding: '0 20px',
      borderRadius: '999px',
      border: '0',
      background: '#ff640a',
      color: '#000',
      font: '700 14px DMSans, "Helvetica Neue", helvetica, sans-serif',
      cursor: 'pointer',
    })
    reopen.addEventListener('click', () => {
      nativeOn = null
      sync(location.pathname)
    })
    document.body.appendChild(reopen)
  }

  const mount = async (path: string, initialTab: CrTab) => {
    unmount()
    mountedOn = path
    const created = await host.createUi({
      name,
      onMount(container, element) {
        // placement under the Crunchyroll top bar: :host([data-bcr-view]) in style.css
        element.setAttribute(VIEW_ATTR, channel)
        // WXT's container is a plain div in the shadow root: give it the height of the host so the list scrolls inside
        container.style.height = '100%'
        const app = createApp(CrApp, {
          initialTab,
          companion: companion ?? null,
          onNative: () => {
            nativeOn = location.pathname
            unmount()
            showReopen(true)
          },
        })
        app.mount(container)
        return app
      },
      onRemove(app) {
        app?.unmount()
      },
    })
    // the user may have left the page while the UI was being created
    if (mountedOn !== path) return
    // another extension built on this package already shows its view
    if (document.querySelector(`[${VIEW_ATTR}]:not([${VIEW_ATTR}="${channel}"])`)) {
      mountedOn = null
      return
    }
    ui = created
    ui.mount()
    // the native page keeps rendering behind: freeze its scroll
    document.documentElement.style.overflow = 'hidden'
  }

  /** `path`: where the page is going (the Navigation API fires before `location` changes). */
  const sync = (path: string) => {
    if (!host.isValid()) return
    const route = crViewRoute(path)
    if (nativeOn && nativeOn !== path) nativeOn = null
    if (!route || nativeOn) {
      unmount()
      showReopen(!!route)
      return
    }
    showReopen(false)
    if (mountedOn === path) return
    mount(path, route.kind === 'list' ? { kind: 'list', id: route.id } : { kind: 'watchlist' })
  }

  host.onNavigate(sync)
  sync(location.pathname)
}

import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'wxt'

export default defineConfig({
  srcDir: 'src',
  // visible folder: macOS file pickers hide ".output" when loading the unpacked extension
  outDir: 'dist',
  modules: ['@wxt-dev/module-vue', '@wxt-dev/auto-icons'],
  autoIcons: {
    baseIconPath: 'assets/icon.svg',
    developmentIndicator: false,
  },
  manifest: {
    name: 'Better Crunchyroll',
    description:
      'Watchlist, Crunchylists et historique de Crunchyroll, en mieux : langue audio, notes Crunchyroll et AniList, glisser-déposer, actions groupées, pépites trouvées par ton IA.',
    // storage: display preferences and the AniList cache. No server of ours: Crunchyroll calls go through crunchyroll.com
    // with the user's own session; AniList only receives titles and years of the shows on screen (can be turned off).
    permissions: ['storage'],
    // public key only: pins the extension id (adnnfdahfhaedcemnnigjpfpmjhcabin), also when loaded unpacked, so that
    // companion extensions (PROTOCOL.md) can reach it
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA1eZKHnfQuJa27VrqGiomh5NA2UecnQgfFlZGuZO/funWvUnSz8JHv4QOQnWhKY1Ii2SP49Wd79TPdNIP8wszwCpIpzb4nhrN6Lss9IIk43oGUkEg/PHg6EsydiJf2EDY6RlC+rgMRdNhXsQVED+QkZEQ4DLzZXUkbSiv+xNsBio4fuOPWa/L0ELDeJDy1oN2uacTnnX350MN1boMoHq/0clHSRV/sV7e2wPy3oD2jvcpg8/pncnf/1050mxfyWdNNFgXN5FtBsmXKsuykHD1t1KmBroraSeEmuN+T+uDg/iQ9ABX/sKob9n6fqjqapav/o3ZmOfs/bNnkICiWCHgBQIDAQAB',
    host_permissions: ['https://www.crunchyroll.com/*', 'https://graphql.anilist.co/*'],
  },
  vite: () => ({
    plugins: [tailwindcss()],
  }),
})

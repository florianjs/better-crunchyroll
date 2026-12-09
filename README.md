<p align="center">
  <img src="docs/banner-en.jpg" alt="Better Crunchyroll" width="100%">
</p>

<p align="center">
  A Chrome extension that makes the Watchlist, Crunchylists and history of crunchyroll.com actually usable.
</p>

## Before / after

| Before                      | After                     |
| --------------------------- | ------------------------- |
| ![Before](docs/before.jpg)  | ![After](docs/after.jpg)  |

## What it adds

- 🎙 **Your audio language** (from your profile), dubbed-only filter in one click
- ⭐ **Crunchyroll + AniList ratings**, color-coded, all over the site
- 📺 **Two histories**: by episode or by show
- ✨ **AI picks**: your own AI (Claude, ChatGPT, Gemini...) finds shows for you and adds them to a Crunchylist
- 🗂 Filters, sorts, drag and drop, bulk actions

| History                         | AI picks                     |
| ------------------------------- | ---------------------------- |
| ![History](docs/history.jpg)    | ![AI picks](docs/picks.jpg)  |

**Ratings on the site's own pages too:**

![Ratings on cards](docs/cards.jpg)

> The interface is in French for now.

## Install

```sh
pnpm install && pnpm build
```

`chrome://extensions` > **Developer mode** > **Load unpacked** > `apps/extension/dist/chrome-mv3`.

## Privacy

No server, no tracking. Your Crunchyroll session never leaves the page. AniList only gets the titles on screen
(can be turned off).

<sub>Companion extensions: [PROTOCOL.md](./PROTOCOL.md). Dev: `pnpm dev`, `pnpm lint && pnpm typecheck && pnpm test`.
Not affiliated with Crunchyroll. Banner: original AI-generated illustration. [MIT](./LICENSE) license.</sub>

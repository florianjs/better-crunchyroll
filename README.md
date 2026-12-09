<p align="center">
  <img src="docs/banner.jpg" alt="Better Crunchyroll" width="100%">
</p>

<p align="center">
  Extension Chrome qui rend la Watchlist, les Crunchylists et l'historique de crunchyroll.com enfin pratiques.
</p>

## Avant / après

| Avant                       | Après                     |
| --------------------------- | ------------------------- |
| ![Avant](docs/before.jpg)   | ![Après](docs/after.jpg)  |

## Ce que ça ajoute

- 🎙 **Ta langue audio** (celle de ton profil), filtre VF en un clic
- ⭐ **Notes Crunchyroll + AniList** colorées, partout sur le site
- 📺 **Deux historiques** : par épisode ou par série
- ✨ **Pépites IA** : ton IA (Claude, ChatGPT, Gemini…) choisit des animés pour toi et les range dans une Crunchylist
- 🗂 Filtres, tris, glisser-déposer, actions groupées

| Historique                         | Pépites IA                     |
| ---------------------------------- | ------------------------------ |
| ![Historique](docs/history.jpg)    | ![Pépites IA](docs/picks.jpg)  |

**Les notes, aussi sur les pages du site :**

![Notes sur les cartes](docs/cards.jpg)

## Installer

```sh
pnpm install && pnpm build
```

`chrome://extensions` > **Mode développeur** > **Charger l'extension non empaquetée** > `apps/extension/dist/chrome-mv3`.

## Vie privée

Aucun serveur, aucun tracking. Ta session Crunchyroll ne quitte jamais la page. AniList ne reçoit que les titres affichés
(désactivable).

<sub>Extensions compagnons : [PROTOCOL.md](./PROTOCOL.md). Dev : `pnpm dev`, `pnpm lint && pnpm typecheck && pnpm test`.
Non affilié à Crunchyroll. Bannière : illustration originale générée par IA. Licence [MIT](./LICENSE).</sub>

# GoldDOS Engine

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/GoldDOS-dark.svg">
    <img src="docs/brand/GoldDOS-light.svg" alt="GoldDOS Engine" width="720">
  </picture>
</p>

GoldDOS is a static browser engine for point-and-click adventures. The Engine supplies the runtime; a separate **Content Project** supplies the game, languages and media.

> [!NOTE]
> GoldDOS Engine is in **beta**. Features may change, and you may encounter bugs.

## Run a game

1. Put a compatible Content Project in `web/content/`, with its `manifest.json` directly in that directory. This path is ignored by Engine Git. An existing Content Project and the Engine can be updated independently.
2. From the Engine checkout, run `python3 -m http.server 8000 --bind 127.0.0.1 --directory web`.
3. Open <http://127.0.0.1:8000/>. The single entry, `web/index.html`, loads `./content/manifest.json`. If there is no package, it reports a load error. Append `?lang=en` to select a language declared by the package.

For deployment, build a **new output directory** with Node 24:

```sh
node tools/release.mjs /path/to/content-project /path/to/new-site
node tools/verify-release.mjs /path/to/new-site
```

Serve that output directory (also supported under a URL prefix). Its inventory lists the runtime and registered package files. Node, npm and Studio are not required on the game server. [Release, updates and rollback](docs/state-and-release.md#play-or-deploy).

## Repository layout

| Path | Purpose |
|---|---|
| `web/` | Production entry, `engine/`, versioned `contracts/` and licensed [vendor libraries](web/vendor/). |
| `dev/` | Development-only [Studio preview bridge](docs/preview-v1.md). Studio supplies configuration and immutable published snapshots. |
| `tools/` | Assemble and verify a release; list a chapter's asset requirements. |
| `tests/` | Engine regressions. Small synthetic inputs in [`tests/fixtures/`](tests/fixtures/) exercise the source without an installed game. |
| `docs/` | Content contracts, integration notes and [verification scope](docs/technical-acceptance.md). |

## Content contracts

Each [installed schema set](web/contracts/) has a JSON Schema and capability catalogue. Pin a specific release in the Content Project manifest.

| Schema set | Authoring guide |
|---|---|
| `1.0.0` | [Package entry, assets, validation and coordinates](docs/m0-contracts.md) |
| `1.1.0` | [Dialogue, ordered actions, layers and HUD](docs/m1-contracts.md) |
| `1.2.0` | [Responsive layout, chapter menu and suspension](docs/game-menu.md) |
| `1.3.0` | [Animation, audio, local models and interactive views](docs/rendering.md) |
| `1.4.0` | [Objectives, rewards, entry profiles and replay](docs/chapters.md) |
| `1.5.0` | [Contextual interactions, inventory, conversations and puzzles](docs/interactions.md) |
| `1.6.0` | [State, local saves, language switching and releases](docs/state-and-release.md) |
| `1.7.0` | [Overlay HUD with stable scene geometry](docs/game-menu.md#keep-the-scene-still-when-buttons-or-messages-appear) |
| `1.8.0` / `1.9.0` | [Content-owned GUI and modal title drawer](docs/game-menu.md#content-owned-menus); [detailed author guide in German](docs/gui-themes.md) |
| `1.10.0` | [Browser title, icons, static link previews and the optional public export URL](docs/web-metadata.md) |

## Verify

```sh
npm test                                         # Node 24; no install or Content Project needed
npm ci --ignore-scripts                          # browser tests only
npx --no-install playwright install chromium firefox webkit
npm run test:browser
PW_BROWSER=firefox npm run test:browser
PW_BROWSER=webkit npm run test:browser
```

Browser tests launch a temporary loopback site and use the real production entry. No test pages or fixtures are installed under `web/`.

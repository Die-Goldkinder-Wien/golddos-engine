# GoldDOS Engine

A statically deployable browser adventure engine with playable reference packages.

**Combined demo:** *Nachtschicht: Der Weg des Kometen* joins the station, signal workshop, night mail and observatory into one bilingual, five-chapter adventure with local saves. [Build and play it](docs/state-and-release.md#play-or-deploy). [Requirement coverage and acceptance evidence](docs/technical-acceptance.md).

**Menü selbst gestalten:** [Anleitung für das Content-Projekt](docs/gui-themes.md) · [Nachtschicht-CSS](examples/nightshift/ui/theme.css) · [Buttons, Untermenüs und Reihenfolge](examples/nightshift/game.json).

## Game content and Engine fixtures

| Directory (relative to this checkout) | Owner and purpose |
|---|---|
| `web/content/` | Ignored by Engine Git. An independent Content Project checkout supplies the actual game's `manifest.json`, definitions and media. |
| [`web/content-test/`](web/content-test/) | Tracked by the Engine. M0 conformance is at the root, Waystation in `adventure/`, Signalwerkstatt in `workshop/`, the two-chapter Probeauftrag in `probeauftrag/` and the inventory adventure in `sternwarte/`. |

From the Engine repository root, clone a compatible Content Project directly into the reserved directory. For example:

```sh
git clone git@github.com:philippklinz/golddos-content-wl.git web/content/
```

The two repositories have their own `.git/` directories and can be updated independently:

```sh
git pull --ff-only                 # Engine
git -C web/content pull --ff-only  # Content Project
```

**Studio M2 integration tests:** copy from `<engine>/web/content-test/` for M0 or `<engine>/web/content-test/adventure/` for M1. Never use a developer's `web/content/` checkout as a disposable fixture. Engine tests and demos run without a Content Project installed.

## Play

Serve **`web/`** as an ordinary static site. For example, from this checkout:

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory web
```

- **[Game](http://127.0.0.1:8000/)** — `index.html` loads `./content/manifest.json`. If that package is missing, the page reports a load error; it never falls back to a demo.
- **[M0: Conformance fixture](http://127.0.0.1:8000/conformance.html)** — operate the switch in Raum A, then follow the exit to Raum B.
- **[M1: Waystation](http://127.0.0.1:8000/adventure.html)** — talk to the information desk. Decline or request access, finish the dialogue and try the gate. Returning to the desk offers a different choice after admission.
- **[Signalwerkstatt](http://127.0.0.1:8000/rendering.html)** — speak to Mira, watch the lamp signal, inspect the prism and enter its mark at the console. Without WebGL, the front/back images reveal exactly the same clue.
- **[Probeauftrag: Die letzte Rohrpost](http://127.0.0.1:8000/probeauftrag.html)** — collect a capsule in the night archive and send it to the observatory. Try switching chapters, finding the optional postmark, or replaying after delivery. [Chapter II](http://127.0.0.1:8000/probeauftrag.html?chapter=chapter:delivery) also works as an independent entry.
- **[Nachtschicht an der Sternwarte](http://127.0.0.1:8000/sternwarte.html)** — look for a comet negative, mount it and project it onto the dome. The menu offers inventory, contextual actions and optional hints.

Choose **Spiel starten** or **Kapitel wählen** on the title screen. Scenes fill the available browser window. Drag to pan on a narrow screen, or use the keyboard-accessible action buttons. Open **Spielmenü** (also available inside a dialogue) or press **P** to pause. **Fortsetzen** returns to the exact scene, dialogue line and choices. In Probeauftrag, switching chapters keeps the current checkpoint for this session; restart and replay request confirmation. The menu also offers native fullscreen when supported.

The same directory works under a URL prefix. Deployment needs no npm, build, database, CDN or Studio.

## Shared contracts and preview

- [`web/contracts/1.0.0/`](web/contracts/1.0.0/) — versioned JSON Schema and capability catalogue.
- [`web/contracts/1.1.0/`](web/contracts/1.1.0/) and [Studio handoff](docs/m1-contracts.md) — dialogue, action sequences, layers and HUD configuration.
- [`web/contracts/1.2.0/`](web/contracts/1.2.0/) and [menu / viewport handoff](docs/game-menu.md) — responsive HUD configuration, titles, chapter navigation and scene suspension.
- [`web/contracts/1.3.0/`](web/contracts/1.3.0/) and [rendering handoff](docs/rendering.md) — sprite states, sound/effect cues, parallel presentation, local GLB models and interactive views.
- [`web/contracts/1.4.0/`](web/contracts/1.4.0/) and [chapter handoff](docs/chapters.md) — objectives, rewards, entry profiles, re-entry and replay.
- [`web/contracts/1.5.0/`](web/contracts/1.5.0/) and [interaction handoff](docs/interactions.md) — approach movement, entity instances, contextual verbs, inventory recipes, dialogue history and puzzle guidance.
- [`web/contracts/1.6.0/`](web/contracts/1.6.0/) and [state / release handoff](docs/state-and-release.md) — typed and shared state, save slots, localised messages, live language switching and versioned static releases.
- [`web/contracts/1.7.0/`](web/contracts/1.7.0/) — [opt-in overlay HUD](docs/game-menu.md#keep-the-scene-still-when-buttons-or-messages-appear). Night Shift fills the viewport even when status messages or action buttons appear.
- [`web/contracts/1.8.0/`](web/contracts/1.8.0/) — [one content stylesheet and declarative GUI buttons](docs/gui-themes.md) for the title screen, drawer, HUD, dialogue, inventory and forms.
- [`web/contracts/1.9.0/`](web/contracts/1.9.0/) — [modal title drawer](docs/gui-themes.md#seitenmenü-über-dem-titelbildschirm): `"presentation":"overlay"` keeps the title and its animations in place.
- [`docs/m0-contracts.md`](docs/m0-contracts.md) — package entry, validation, supported semantics, expected trace and requirement references.
- [`docs/preview-v1.md`](docs/preview-v1.md) — same-origin Studio integration, messages, receipts and snapshot publication.
- [`web/vendor/`](web/vendor/) — pinned, licensed runtime libraries and integrity inventory.

For **development only**, Node 24 can serve a paired preview with immutable test revisions:

```sh
node tools/serve-fixture.mjs
# For a paired M1 preview instead of M0:
node tools/serve-fixture.mjs 8000 --adventure
# Or preview the rendering reference:
node tools/serve-fixture.mjs 8000 --workshop
# Or preview the chapter reference:
node tools/serve-fixture.mjs 8000 --probeauftrag
# Or the inventory adventure:
node tools/serve-fixture.mjs 8000 --sternwarte
# Or pair Studio with the five-chapter reference:
node tools/serve-fixture.mjs 8000 --nightshift
```

Open <http://127.0.0.1:8000/gold/dev/> for standalone preview; Studio pairs with a separate tab at that URL using a session fragment. The fixture host binds loopback and provides its own approved origin. For public hosting, serve the runtime and game package without the nested checkout's `.git/` or authoring files.

## Verify

```sh
node --test tests/*.test.js                 # no package installation
npm ci                                      # development only
npx playwright install chromium firefox webkit
npm run test:browser                        # Chromium, production + two-tab preview
PW_BROWSER=firefox npm run test:browser
PW_BROWSER=webkit npm run test:browser
```

Browser tests start and stop their own loopback fixture host. A Linux CI runner may need `playwright install --with-deps`. Playwright and Node are not shipped in the runtime.

## Milestone boundary

Shared runtime code lives under `web/engine/`; the bridge and its schema live under `dev/`. Games without a `saves` declaration remain session-local; the combined adventure enables IndexedDB checkpoints.

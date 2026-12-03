# GoldDOS Engine

A statically deployable browser adventure engine with two playable reference packages.

## Play

Serve **`web/`** as an ordinary static site. For example, from this checkout:

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory web
```

- **[M1: Waystation](http://127.0.0.1:8000/adventure.html)** — talk to the information desk. Decline or request access, finish the dialogue and try the gate. Returning to the desk offers a different choice after admission.
- **[M0: Conformance fixture](http://127.0.0.1:8000/)** — operate the switch in Raum A, then follow the exit to Raum B.

Use the artwork or keyboard-accessible HUD buttons. On a narrow viewport, drag the scene horizontally. The same directory works under a URL prefix. Deployment needs no npm, build, database, CDN or Studio.

## Shared contracts and preview

- [`web/contracts/1.0.0/`](web/contracts/1.0.0/) — versioned JSON Schema and capability catalogue.
- [`web/contracts/1.1.0/`](web/contracts/1.1.0/) and [Studio handoff](docs/m1-contracts.md) — dialogue, action sequences, layers and HUD configuration.
- [`web/content/`](web/content/) — replaceable runtime package and golden R1 fixture.
- [`docs/m0-contracts.md`](docs/m0-contracts.md) — package entry, validation, supported semantics, expected trace and requirement references.
- [`docs/preview-v1.md`](docs/preview-v1.md) — same-origin Studio integration, messages, receipts and snapshot publication.
- [`web/vendor/`](web/vendor/) — the pinned, licensed schema evaluator and integrity inventory.

For **development only**, Node 24 can serve a paired preview with immutable test revisions:

```sh
node tools/serve-fixture.mjs
# For a paired M1 preview instead of M0:
node tools/serve-fixture.mjs 8000 --adventure
```

Open <http://127.0.0.1:8000/gold/dev/> for standalone preview; Studio pairs with a separate tab at that URL using a session fragment. The fixture host binds loopback and provides its own approved origin. Deploy only `web/` for production.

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

Shared runtime code lives under `web/engine/`; the bridge and its schema live under `dev/`. M1 supports ordered and conditional actions, modal dialogue, camera focus and 2D layers. Chapter state is in memory. Inventory, persistent saves, parallel sequences and Three.js rendering are outside this release.

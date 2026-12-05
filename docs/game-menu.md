# Game menus and viewport

**Ab Schema 1.8:** [Menü, HUD und Dialoge im Content-Projekt gestalten](gui-themes.md) – mit Selector-Referenz, eigener Lasche, Buttons, Untermenüs und einem links einfahrenden Menü.

The runtime starts at a localised main menu. Start uses `game.entryChapter`; chapter selection uses the package's registered chapters and enforces `playerAccessible`. An explicit `?chapter=chapter:…` still uses direct entry. Studio preview retains its direct scene/profile entry, with the same renderer, pause menu and viewport as production.

## Content contract

Published schema sets `1.0.0` and `1.1.0` run with default menus. Opt into `schemaSet: "1.2.0"` and Engine API `1.2` for the additional fields. No new gameplay action or preview protocol is needed.

- `game.title` and `chapter.title` are optional localisation keys. Without them the menu uses its standard heading and chapter IDs (or optional text key `chapter.<id>`).
- Existing `game.hud` theme tokens, `controls` and `dialogue` positions continue to work. `layout` sets desktop presentation, `compactLayout` overrides it for windows up to 700 CSS pixels wide or 480 high. Explicit layout fields take precedence over the older positions.
- `title`: `above`, `below`, `hidden`; `controls`: `above`, `below`, `menu`; `status` and `dialogue`: `above` or `below`; `menuSide`: `start` or `end`. `hideControlsWhenBusy` temporarily removes the action strip during exclusive interactions. `controls: "menu"` moves the same accessible interactions into the pause menu.
- `menu.icon` adds a text symbol to the labelled menu opener. `menu.items` selects and orders `chapters`, `restart`, `fullscreen`; Start/Resume always remain available. Chapter switching and restarting do not save prior chapter state.

Example `game.hud`:

```json
{
  "surface": "#193141",
  "accent": "#ffd070",
  "layout": { "controls": "below", "menuSide": "end" },
  "compactLayout": { "controls": "menu", "title": "hidden", "dialogue": "above" },
  "menu": { "icon": "☰", "items": ["chapters", "restart", "fullscreen"] }
}
```

Engine menu labels are static files under `web/engine/locales/` (German and English). A Content Project may supply `engine.menu.<key>` overrides in its normal language tables, e.g. `engine.menu.start`. `?lang=<BCP-47 tag>` selects a declared language on initialisation; the existing package fallback rules apply.

## Keep the scene still when buttons or messages appear

With schema set `1.7.0` and API `1.7`, set this in the **game definition**:

```json
{ "hud": { "layout": { "mode": "overlay" } } }
```

In `overlay` the scene fills the game viewport. The header, actions, status, graphics notice and chapter-completion controls sit on top. Appearing, disappearing or wrapping HUD rows do not rescale the scene or shift its hotspots. The uncovered area still accepts taps and drags. A bottom action strip stays at the bottom, with messages above it. `compactLayout` inherits the mode unless it overrides it; the placement settings and `controls: "menu"` remain available in either mode.

The default `flow` mode (also used by earlier packages) reserves space for the HUD.

## Content-owned menus

From `1.8.0`, `game.hud.stylesheet` points to one package-relative CSS file. `hud.buttons` defines localised buttons and actions; `hud.menu.pages` lists the buttons on each page in order. With `1.9.0`, a custom submenu can declare `"presentation":"overlay"`:

```json
{
  "buttons": {
    "start": {"command":"start"},
    "open": {"page":"options","label":"menu.options"}
  },
  "menu":{"pages":{
    "home":{"buttons":["start","open"]},
    "options":{"presentation":"overlay","title":"menu.options","buttons":[]}
  }}
}
```

Place this under `hud` and add `menu.options` to the content language tables. The drawer uses `[data-ui="menu"]`, `data-state` and `::backdrop`; the title stays mounted. Close, Escape or a backdrop click returns focus to the launcher. Ordinary submenus still navigate in place.

## Behaviour and verification

World coordinates remain fixed. Resizing/rotating recomputes the camera, picking and parallax without re-entering the scene. The native fullscreen option is independent of HUD layout.

The pause menu holds a scene-scoped suspension lease. Scene clicks, dialogue replies, camera motion and dependent action steps are held. Opening or closing a menu is not an event transaction or dialogue cancellation. Restart, chapter selection or a preview reset replace the scene through the usual lifecycle; a rejected destination leaves the current scene available. `engine.suspend()` returns an idempotent release function. The additive `suspended` status flag is available via preview protocol 1.

| PDF requirement | Verification |
|---|---|
| `5.1.1.1` Configurable HUD and menus | `tests/menu.test.js`, `tests/gui-theme.test.js` and `tests/browser.mjs` exercise configuration, chapter access, modal navigation and release compatibility. |
| `5.1.1.2`, `5.1.1.3` Static runtime, localised UI | Production/fixture subdirectory, local menu resources, language fallback and localisation overrides. |
| `5.1.1.5.2–5.1.1.5.5` Adaptive viewport and input | Actual canvas dimensions, desktop and touch input, hit tests after pan and focus before events. |
| `5.1.2.3.5`, `5.1.4.4.1` Suspension and chapter navigation | Nested suspension, blocked/stale operations, return to a live choice, fresh restart and gated chapter selection. |

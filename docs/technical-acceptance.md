# Technical framework §5.1 — implementation and acceptance record

**Status:** playable, automatically verified reference release; final device, accessibility and editorial acceptance still require human playtests. This scope is the Engine PDF (physical pages 1–190, printed pages 23–212). The separate Studio/editor authoring UI mentioned by that document is not embedded in production.

| PDF scope | Implementation and evidence |
|---|---|
| 5.1.1.1 | [GUI contract and targeted verification](#gui-contract-5111): content-owned CSS, configurable buttons, replacement controls and responsive layouts. |
| 5.1.1.2–3 | Static deployment, language-independent references and local vendor files. `menu.test.js`, `contracts.test.js`, `browser.mjs`, `browser-adventure.mjs` and release tests. |
| 5.1.1.4–6 | `render`, `motion`, `models`, `inspection`, `spatial`; actual WebGL and 2D outcomes, responsive viewport and input. `rendering.test.js`, `browser-rendering.mjs`. See [rendering handoff](rendering.md). |
| 5.1.2.1–3 | Package hierarchy, on-demand staging, chapters, completion, scopes, loading recovery and pause leases. `runtime.test.js`, `chapters.test.js`, `browser-chapters.mjs`. |
| 5.1.2.4–6 | Declarative sequences, timing, markers, scope/once, skip and observations; retained/reset/derived state, asset handoff and playable provisional content. `adventure.test.js`, `rendering.test.js`, `chapters.test.js`, `checkpoints.test.js`; [chapter handoff](chapters.md). |
| 5.1.3.1–2 | Contextual verbs, forgiving regions, priority, optional walking/reach, reusable entities and input locks. `interactions.test.js`, `browser-interactions.mjs`. Walkable regions currently use convex rectangles; no obstacle pathfinder is implied. |
| 5.1.3.3–4 | Branches/history, dialogue presentation and inventory slots/stacks, ownership, transformations and explicit scopes. `adventure.test.js`, `interactions.test.js`, `checkpoints.test.js`; [interaction handoff](interactions.md). |
| 5.1.3.5–6 | Stable puzzle refs, alternative conditions, progressive hints, recoverable failures, inspection/application/mini-challenge views, typed forms, retained pages and nested views. Whole-campaign, workshop and observatory browser paths. The validator detects reference/sequence/prerequisite cycles; general puzzle solvability requires authored playthroughs. |
| 5.1.4.1–2 | `state`, `variables`, `inventory`, `journey`; private drafts, conflict checks, actual/supplied separation, post-commit notifications and isolated replay. State, chapter, inventory and checkpoint tests. |
| 5.1.4.3–6 | Optional local slots, autosave, atomic IDB updates, checkpoint staging, invalid-save rejection, chapter selection/replay and inspection. `checkpoints.test.js`, `browser-release.mjs` including reload from the title screen. [Save format and operations](state-and-release.md). |
| 5.1.5.1–3 | Independent Content Project and immutable contracts; explicit registries, reusable definitions, alternative art and per-chapter production manifests. `contracts.test.js`, `chapters.test.js`, `tools/asset-list.mjs`, all prior fixtures. |
| 5.1.5.4–6 | Bilingual assembled package, runtime switching during dialogue, pluralised/typed messages, content/scene budgets, scoped dependency loading, schema/API negotiation, subdirectory-safe export, integrity and rollback. `tools/release.mjs`, `verify-release.mjs`, `checkpoints.test.js`, `browser-release.mjs`. |
| 5.1.6.1 | Resource cache ownership, scene disposal, offscreen culling, adaptive/reduced effects, visibility suspension and metrics. `tools/profile.mjs` and deterministic motion/resource tests. Desktop measurements below; physical mobile results pending. |
| 5.1.6.2–3 | Semantic buttons/dialogs/forms, native keyboard focus, non-hover access, labels, mute/volume, reduced motion, alternatives to colour/audio/3D; allowlisted structured content, CSP, local dependencies and preview-only pairing. Desktop/keyboard, emulated-touch, context loss and isolated release checks. Platform/assistive-technology sign-off below. |
| 5.1.6.4–5 | Structured errors, staged retry, local checkpoint recovery, regression suites and existing GitHub conformance definition. Local mandatory checks include all installed reference contracts, a real production assembly and three browser engines. The team's chosen integration is a feature commit and fast-forward to `main`. |
| 5.1.6.6 | Versioned schemas/catalogues, runnable reference packages, architecture/preview handoffs, [deployment and rollback](state-and-release.md), this evidence map and reproducible acceptance commands. |

## GUI contract (§5.1.1.1)

Evidence for `nightshift-3`, schema set `1.8.0`. This is a focused check of the GUI, not a clause-by-clause acceptance of the rest of the PDF.

| Requirement | Observable result and repeatable check |
|---|---|
| 1 — Placement | `tests/browser-release.mjs` measures the tab at the left edge, the drawer at `(0,0)` and the canvas before opening, at rest and after closing. The existing overlay tests still pick the same world location after an inventory pickup. |
| 2 — Theme | A content-only CSS edit is measured on the title, scene buttons, a particular object, an inventory slot and a newly opened journal. Dialogue choices and form fields use the same shipped sheet. The title image is resolved from the package registry. |
| 3 — Components | The sample replaces the standard opener and defines ordered entries, a settings page and an optional satchel shortcut. Tests reorder title entries in JSON, follow Back through nested pages and invoke a new button through the normal action executor. |
| 4 — Responsive layout | Desktop keyboard and emulated portrait touch tests check panel dimensions and one vs. two menu columns. Rotation, native dialog focus and reduced-motion behavior are exercised in the actual Engine. |
| 5 — Behaviour | `tests/gui-theme.test.js` checks conditions, scene-scoped dependencies, state changes, pause and stale actions. Browser tests check suspended input throughout both transitions, return focus and the duty-token entry appearing after sign-off. |
| §5.1.6.6 — Author handoff | [German guide, copyable recipes, selector/state reference and troubleshooting](gui-themes.md); [editable reference](../examples/nightshift/). `tests/checkpoints.test.js` loads snapshots from each predecessor. A real paired preview accepts a CSS-only refresh, rejects invalid CSS without losing the running scene, and releases sheets and icon URLs on replacement. |

Local GUI release check: **94/94 headless; 31/31 Chromium, 31/31 Firefox, 31/31 WebKit**, no skips. The touch cases use an emulated 390×780 viewport. See the device and assistive-technology sign-off below for the distinction from a physical-device test.

**Title drawer (`nightshift-4`, schema `1.9.0`):** `tests/browser-release.mjs` measures the Start button before opening the drawer, then sends two real clicks/taps to that same screen coordinate. The first dismisses the modal with zero Start activations or scene requests; the second starts the station intro once. The test checks the identity and position of the original title controls, the running cloud animation, the native backdrop and focus restoration. Cases include an empty drawer, reduced motion, an ordinary parent submenu, nested navigation, and a content override for the translated Close button. Run the focused cases with `PW_BROWSER=chromium node --test --test-name-pattern='title overlay' tests/browser-release.mjs` (also `firefox` and `webkit`).

## Reproduce the checks

```sh
(cd web/vendor && sha256sum -c SHA256SUMS)
npm test
npm ci --ignore-scripts
npx --no-install playwright install chromium firefox webkit
PW_BROWSER=chromium npm run test:browser
PW_BROWSER=firefox npm run test:browser
PW_BROWSER=webkit npm run test:browser
node tools/release.mjs --nightshift /tmp/gold-acceptance-v1
node tools/verify-release.mjs /tmp/gold-acceptance-v1
```

Each browser suite includes an uninterrupted route through **all five chapters**, a refused combination/incorrect form input followed by recovery, and a final save/reload preserving all five first completions. A second path switches language during a live conversation. Focused suites exercise actual 3D, forced 2D, corrupted resources, cancellation, chapter switching and preview isolation. Browser-skipped GPU paths or a failed suite are reported distinctly from a pass.

Local run for the `nightshift-1` reference: **85/85 headless checks; 24/24 Chromium, 24/24 Firefox, 24/24 WebKit**. No skipped browser cases in this run. The vendor inventory also passed. This is a local verification record, not a result inferred from a hosted CI run.

## Performance sample and outstanding sign-off

`PW_BROWSER=chromium|firefox|webkit node tools/profile.mjs` (choose one family per invocation); add `--compact` for an emulated 390×780 touch viewport. This uses the real Engine and production-format campaign in a local development host, samples over 2.3 seconds of animation and follows 16 actual doorway transitions. It reports user agent/version, hardware, sample P95 frame interval, chapter startup, scene load, cache size and final live canvas count. Input dispatch time is CPU time to the initial update, not physical input-to-photon latency.

Development sample, Debian 13 x86-64, Intel Core i5-6300U, Node 24.23.0, local static HTTP. All scenarios used the full renderer. After the 16 transitions each had one active scene canvas and six cached active-scene media records.

| Browser / viewport | Cold workshop entry | Animation frame P95 | Slowest sampled doorway |
|---|---:|---:|---:|
| Chromium 159.0.8154.6, 1366×768 | 333 ms | 16.7 ms | 64 ms |
| Firefox 159.0, 1366×768 | 825 ms | 17.2 ms | 29 ms |
| Playwright WebKit 27.2, 1366×768 | 318 ms | 18.0 ms | 82 ms |
| Chromium, emulated touch 390×780 | 371 ms | 16.8 ms | 50 ms |

These are samples, not guarantees for every scene, device or graphics driver. Initial evaluation targets follow the PDF: about 60 fps on a capable desktop, 30 fps on a supported phone. Exact budgets and reference hardware need owner approval before a formal performance sign-off.

On the staged URL:

1. Play through on real Android Chrome, iPhone/iPad Safari, Windows Chrome/Edge/Firefox and macOS Safari/Chrome/Firefox. Record device, OS, browser, viewport/orientation, cold startup, frame stability and control access. Rotate on a dialogue and inspection page and resume after backgrounding.
2. Verify keyboard-only play, zoom/text enlargement, contrast, screen-reader names and focus/reading order with NVDA, VoiceOver or TalkBack. Test the form, local slots, inventory recipe and 2D clue. Muting audio must not remove necessary information.
3. Time a first-time human playthrough including exploration and dialogue. **20 minutes is a pacing goal, not a measured duration.** The automated route deliberately bypasses reading time. Assess puzzle clarity, artwork and readability separately from technical conformance.
4. Record exceptions and the exact `sourceRevision`, `engineDigest` and package revision in the tested export. New incompatible save formats are refused until an explicit, tested migration exists. Formal approval, the real-device matrix and human playtime are not inferred from the Linux Playwright results.

# Engine verification

Run the [verification commands](../README.md#verify) in a clean Engine checkout. The tests generate small, deterministic package documents, menu declarations and solid-colour images. They use no game checkout and no external playthrough archive.

| Area | Evidence in this repository |
|---|---|
| Schema/API negotiation, resource paths, duplicate keys, reference errors and placeholders | `tests/contracts.test.js` runs the loader and stages the declared entry with each installed schema set. |
| Atomic state, chapter completion, inventory, suspension and coordinates | `tests/runtime.test.js`, `tests/state.test.js`, `tests/menu.test.js` check once markers, failed transitions, entry permissions, real-vs-supplied state and dialogue gating. |
| Frame timing, reduced motion and media validation | `tests/rendering.test.js` uses a deterministic clock and invalid media inputs. |
| Local slots and localisation | `tests/checkpoints.test.js` exercises compatible restores, rejection without rewriting a slot, conflicts and translated message parameters. |
| Development preview | `tests/preview.test.js` checks the protocol boundary. `tests/browser.mjs` pairs two real tabs, refreshes the active package and rejects an invalid revision. |
| Static delivery | `tests/release.test.js` checks the public directory layout, builds from a Content Project directory, checks the release inventory and detects a modified file. |
| Web metadata and portability | `tests/web-metadata.test.js` verifies both CLI export modes, escaping, registry images, title fallbacks and generated HTML hashes. `tests/browser.mjs` serves one unchanged release on two independent origins with different prefix depths, decodes the icons, plays a scene, switches languages and checks public share tags with JavaScript disabled. |

## GUI contract (§5.1.1.1)

`tests/gui-theme.test.js` covers author-defined controls, scoped CSS, engine state and diagnostic locations. `tests/browser.mjs` opens the title drawer through the production entry, clicks or taps the obscured Start control twice, checks focus restoration and verifies that the first press only dismisses the modal. Cases exercise keyboard, mouse, emulated touch and reduced motion in Chromium, Firefox and WebKit. Scene picking and stable canvas geometry are also tested.

The [authoring guide](gui-themes.md) describes the public selectors, states and a reproducible drawer. Narrative playthroughs, artwork and device-specific sign-off belong with the Content Project; the Engine checks do not certify a particular game or physical device.

The [historical acceptance record](https://github.com/philippklinz/golddos-engine/blob/d2462f29e7932477bf2072737515739cee55584f/docs/technical-acceptance.md) preserves the earlier campaign results, performance measurements and outstanding device checks with their original revision.

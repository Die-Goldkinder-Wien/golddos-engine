# M1 — adventure gameplay foundations

## What Studio consumes

Pin `schemaSet: "1.1.0"` and request Engine API major 1, minimum minor 1. The published `1.0.0` schemas/catalogue and M0 package still work. Both schema sets are installed locally. Continue to declare exact versions of the capabilities used, including those reachable through choices or completion hooks. `web/contracts/1.1.0/catalogue.json` adds `core:dialogue`, `core:focus` and `core:feedback`; their parameter schemas and outcomes are machine-readable. Export the same JSON the Engine previews.

Preview still uses protocol 1. A development host may set `schemaSet` in its trusted preview `config.json` for the pre-selection handshake (default `1.0.0`). `hello.schemaSets` lists supported releases; after activation, `hello.schemaSet` and the catalogue describe the active package. Inspect replies add `dialogue`, either `null` or the current line, speaker, node ID and eligible choices. Do not treat inspection as a command to advance the story. `reset`/`selectContext` can replace an active conversation. `refresh` requires an idle gameplay checkpoint.

## Authoring model

See the [complete neutral package](../web/content-test/adventure/manifest.json), particularly [`dialogue.json`](../web/content-test/adventure/dialogue.json), [`talk.json`](../web/content-test/adventure/talk.json) and [`cross.json`](../web/content-test/adventure/cross.json).

| Definition | Semantics |
|---|---|
| `speaker` | A reusable speaker identity with a localised `name`. It can represent a person, device or narrator independently of artwork. |
| `dialogue` | `entry` names one of its `nodes`. Each node references a speaker and text key. `next` advances explicitly. Alternatively `choices` provide unique IDs, label keys, optional `when`, `steps` and `next`. No destination means a normal ending. `onComplete` runs only on a normal ending. |
| `event` | Keep M0 `effects`, **or** use nonempty ordered `steps`. Each step supplies `type`, `params` and optional `when`. Conditions read current effective state including staged transaction writes. Steps await player response, camera completion or destination readiness as applicable. |
| `location.layers` | Each decorative rectangle has an asset, top-left position, size, integer draw layer and horizontal parallax multiplier. `0` stays fixed during a pan, `1` tracks world objects. The base background draws first; scenery precedes objects on equal layers. Picking continues to use the original scene-space object geometry. |
| `game.hud` | Set controls and dialogue placement (`above`/`below`), font family token, and six-digit `text`, `surface`, `accent` colours. Semantic HTML, native modal keyboard focus, touch controls and status feedback work with any supported configuration. Dialogue packages provide `engine.next` and `engine.cancel` text keys. |

Validation checks dialogue destinations, unique choice IDs, speaker/asset/text references, usable fallback choices, a structural path to completion, scoped flags and focus targets in the invoking scene. Player-driven dialogue loops are valid. Recursive event/dialogue **invocation** is not. A static path check cannot prove the satisfiability of arbitrary conditional gameplay.

## Execution guarantees

- The outermost event owns one state transaction. Nested events share it; flag changes, chapter completion and once markers commit together on success. Conditions inside the event can read staged changes; other consumers see only committed state. Outside an event, a `set-flag` step commits independently. Cancelling a conversation does not roll back an already committed prior action. Presentation effects are not state writes.
- An interaction awaits the actual Engine's player/renderer signals. `interact()` resolves to `completed`, `skipped`, `active` (transition) or `cancelled`; failures carry diagnostics. A scene accepts only one active interaction. Escape/the cancel button or `engine.cancel()` invalidates the current prompt. Replacing a scene invalidates old callbacks and camera frames.
- `core:focus` names an instance in the active location; the camera fits height and centres/clamps horizontally. Progress waits for the destination frame, even in reduced-motion mode. `core:transition` is terminal for the originating sequence: preflight and decode the destination, commit the enclosing event, then activate it. A failed destination leaves the prior scene usable and its event transaction uncommitted.

## Verification

On Linux with Node 24, **37/37** headless checks passed (22 existing M0 checks, 15 new M1 checks). **6/6** Playwright scenarios passed in each of Chromium 159, Firefox 159 and WebKit 27.2: 18 browser executions total. Commands are in the [README](../README.md#verify).

Coverage includes declining/granting access, repeat conversations, once markers, explicit completion, cancellation/rollback, invalid references, copy-safe scene replacement, a second-tab preview reset and both M0 and M1 static entry points. Canvas pixel assertions distinguish the two parallax layers and verify the desk is visible when dialogue opens and the gate is visible before requesting the destination. Desktop pointer/keyboard and emulated touch taps ran in all three engines; Chromium also exercised a native emulated swipe. Physical mobile devices were not tested.

Requirements: Engine `5.1.2.4.2–5.1.2.4.6`, `5.1.3.3.1–5.1.3.3.5`, `5.1.3.3.7–5.1.3.3.8`, `5.1.4.2.3–5.1.4.2.7`, `5.1.1.1`, `5.1.1.4.1`, `5.1.1.5.2–5.1.1.5.4`; Studio `5.4.1.7`, `5.4.4.3–5.4.4.6`.

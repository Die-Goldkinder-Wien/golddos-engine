# M1 — adventure gameplay foundations

## What Studio consumes

Pin `schemaSet: "1.1.0"` and request Engine API major 1, minimum minor 1. The published `1.0.0` schemas/catalogue and M0 package still work. Both schema sets are installed locally. Continue to declare exact versions of the capabilities used, including those reachable through choices or completion hooks. `web/contracts/1.1.0/catalogue.json` adds `core:dialogue`, `core:focus` and `core:feedback`; their parameter schemas and outcomes are machine-readable. Export the same JSON the Engine previews.

Preview still uses protocol 1. A development host may set `schemaSet` in its trusted preview `config.json` for the pre-selection handshake (default `1.0.0`). `hello.schemaSets` lists supported releases; after activation, `hello.schemaSet` and the catalogue describe the active package. Inspect replies add `dialogue`, either `null` or the current line, speaker, node ID and eligible choices. Do not treat inspection as a command to advance the story. `reset`/`selectContext` can replace an active conversation. `refresh` requires an idle gameplay checkpoint.

## Authoring model

The [schema](../web/contracts/1.1.0/schema.json) defines the document shapes; [the catalogue](../web/contracts/1.1.0/catalogue.json) lists actions and their parameter types.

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

`tests/menu.test.js` checks that focus completion, dialogue replies and cancellation respect suspension. `tests/runtime.test.js` checks once markers, failed transitions and stale callbacks. See the [verification commands](../README.md#verify).

Requirements: Engine `5.1.2.4.2–5.1.2.4.6`, `5.1.3.3.1–5.1.3.3.5`, `5.1.3.3.7–5.1.3.3.8`, `5.1.4.2.3–5.1.4.2.7`, `5.1.1.1`, `5.1.1.4.1`, `5.1.1.5.2–5.1.1.5.4`; Studio `5.4.1.7`, `5.4.4.3–5.4.4.6`.

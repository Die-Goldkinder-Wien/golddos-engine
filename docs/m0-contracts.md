# M0 contract release

The Engine owns schema set `1.0.0`, Engine API `1.0`, the capability catalogue and preview protocol `1`. Versions are independent of Git. Studio consumes release files and validation results without executing a parallel gameplay model. Authoring/approval metadata stays outside runtime definitions.

## What to load

`openPackage(root, { mode, language, expectedRevision })` in `web/engine/content.js` opens an HTTP directory URL ending in `/`. `manifest.json` identifies the package, its version, immutable revision, exact schema set, required API major/minimum minor and exact capability versions. It supplies `entryGame`, `definitions`, `assetRegistry` and `locales`; see [the schema](../web/contracts/1.0.0/schema.json) and [the synthetic package builder used by the tests](../tests/fixtures/package.js). Schema `$id`s identify local resources; they are never fetched online.

Structural validation selects `schema.json#/$defs/<kind>`; typed capability parameters use the descriptor's `parameters.$ref`. A definition ID is unique within `(packageId, kind)`; links use `kind:lowercase-slug`. Instance IDs are local to the scene and do not depend on filenames or labels. Duplicate JSON map keys, unknown fields, wrong kinds, undeclared capabilities, unresolved references, disallowed paths and unsupported versions are rejected.

`openPackage` loads the contract, manifest, registry, selected/default strings and game definition. `entry(chapter, profile, scene)` validates chapter/profile membership. `prepareScene(chapter, ref)` prepares location, event definitions and required media, leaving linked destinations deferred. M0's loading edges are acyclic by type; scene-to-scene exits are links. Definitions are immutable. Repeated resource requests within a package instance share one load. Before activation the browser decodes staged images; on an error it keeps the previous scene.

`resolveAsset(id)` returns the stable ID plus a selected package-relative path and image blob, or a distinguishable development placeholder. V1 supports canonical BCP 47 tags with chosen-language → default → neutral image lookup, stable declaration order within each language, and text-key fallback. M0 treats every used image as required. Unregistered IDs are always errors. `engine.completed` is the required HUD text key for the milestone.

## Gameplay and spatial subset

`createEngine({ mode, presentation })` in `web/engine/runtime.js` creates one independent context. Await `enter(root, {chapter})` to start at a valid player entry point; `?chapter=chapter:one` uses the same checks. Production respects `playerAccessible` (default true). An explicitly isolated preview also accepts a registered profile/scene pair. A profile initialises exactly its declared scene. `interact(instanceId)` dispatches only an eligible action in the active scene; `status()` reports readiness/context/revision. The concrete event and effect vocabulary is in the catalogue. Action return values are `completed`, `skipped` or `active`; rejected operations throw an `EngineError` with a structured diagnostic.

Locations use reference-art units, top-left origin, +X right, +Y down. Instances default to a bottom-centre anchor, scale 1, clockwise rotation of 0°, layer 0, depth = anchor Y, hit priority 0. Scale/rotate about the anchor, then translate. The viewport fits location height, horizontally pans within bounds and centres narrower worlds. Draw by layer, depth, then ASCII instance ID. Pick eligible local rectangles/polygons by hit priority then frontmost draw order. Buttons dispatch the same instance IDs as pointer targets.

## Validation and conformance

`validatePackage(root, { mode })` performs read-only definition, reference and active-chapter dependency preflight without a renderer. Profiles are `production`, `prototype` and `development`. The result includes `scope`, `profile`, check `status` and `diagnostics` (`code`, `category`, `severity`, `message`, plus available `packageId`, `revision`, `file`, `ref`, `pointer`). A JSON Pointer locates the referring field, not the missing target. M0 stops at the first blocker; permitted placeholders return warnings. A passed preflight is not artwork decode, gameplay verification or production approval.

| Executable probe | Expected outcome |
|---|---|
| Fresh A, `armed=false` | Exit disabled. 500×500 viewport, camera left 200: `(400,270)` selects the switch. |
| Switch twice | `event.started(event:arm)` at state sequence 0; `state.committed` and `event.completed` at sequence 1. Earned `armed=true` and once marker commit together. |
| Exit, return, exit | `scene.exited(scene:a)` precedes `scene.active(scene:b)`. Returning preserves state; visiting B never completes the chapter on its own. |
| Finish twice | One `chapter.completed(chapter:one)`; no second completion write. |
| `profile:at-b` | Effective `armed=true`; earned flags/once records empty, completion false, no fabricated switch event. |
| Preview revisions | A label-only refresh preserves state. An invalid active location yields `REF.MISSING`, leaving the prior revision playable. Changed event semantics require an explicit reset. |

`tests/contracts.test.js`, `tests/runtime.test.js`, `tests/preview.test.js` and `tests/browser.mjs` map these probes to Engine `5.1.2.2–5.1.2.4`, `5.1.3.1`, `5.1.4.1.6`, `5.1.4.2.3–5.1.4.2.6`, `5.1.5.2.4–5.1.5.2.6`, `5.1.5.5.3–5.1.5.5.4`, `5.1.6.5.4–5.1.6.5.7` and SDK `5.4.1.7–5.4.1.8`, `5.4.4.5–5.4.4.6`, `5.4.4.13`.

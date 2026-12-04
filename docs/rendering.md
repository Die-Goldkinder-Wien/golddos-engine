# Rendering and interactive views — schema set 1.3.0

Studio can pin `1.3.0` and API `1.3`. Earlier releases and both older reference packages remain available. Interactive preview still invokes the real Engine through protocol 1. Start `node tools/serve-fixture.mjs 8000 --workshop` for a ready-to-pair preview and immutable `workshop-1` snapshot. `inspect` includes the active `view` (ref, page, controls), scene suspension, event trace and `rendering` mode. Modes: `2d`, `full`, `unsupported`, `lost`, `asset`, `failed`, with `:simplified` when sustained low frame rate has reduced optional effects.

## Sprites and effects

An [`animation`](../web/content-test/workshop/clips/wave.json) is a reusable ordered list of timed image-asset frames. Each `ms` is the frame duration. Omit `rect` for whole-image frames, or give `[sourceX, sourceY, width, height]` in physical image pixels for a sprite sheet. Frame bounds are checked against the decoded image before scene activation. Optional `parts` overlay images in listed order: their sizes and top-left pivots are in target-local scene units; rotations are clockwise degrees. This supports simple cutout gestures without a physics/skeleton runtime.

A scene object's `sprite.states` maps author-chosen state IDs (e.g. idle, walk, speak or gesture) to typed animation references. `initial` chooses its base loop. Optional `speaker` and `speaking` use the corresponding pose while that speaker's dialogue line is active. Location layers can attach an `animation` loop independently of parallax. Draw slot, anchor, logical size, depth and interaction region are independent of frame dimensions.

| Action | Completion semantics |
|---|---|
| `core:animate {target,state,mode?}` | `once` plays one cycle and resumes the base state. `hold` keeps its last frame. `loop` selects the base state and returns immediately. Finite cues allow the terminal frame to be painted before continuation. |
| `core:effect {target,style,durationMs,color?}` | A target-local `spark` burst or `fade` pulse. No separate collision/selection object. |
| `core:sound {asset,volume?}` | A browser-playable local cue (e.g. PCM WAV). Wait for `ended`; blocked/unavailable audio produces an accessible notice and permits continuation. Required information still needs a non-audio representation. |
| `core:together {actions}` | Run independent focus, animation, effect and/or sound cues concurrently and join their actual completion signals. One camera and one sound channel per group; one clip and one effect per target. A failed cue cancels its siblings. State changes and navigation remain ordered outside the group. |

Use `core:focus` **before** a critical cue to ensure it is visible. The pause menu freezes animation time, camera and active audio. Scene replacement cancels pending cues, releases GPU/media resources and prevents stale state writes. Reduced-motion mode freezes ambient detail and shows a representative terminal image for finite visual cues. Sustained slow rendering (40 consecutive frames between 45 and 200 ms) freezes decorative loops and particles for that scene and reports the change. Critical cue ordering is preserved.

## 3D and fallback

An object can add `"model":{"asset":"asset:prism","yaw":28,"pitch":-12}` alongside its required `asset` image. It occupies the same draw slot and is selected by the same world region and HUD action as its image. The optional Three.js adapter uses a transparent WebGL2 surface and cached slot images (long edge capped at 512 pixels). Each model is centred and fitted to the author's logical footprint. Model poses and sprite states are alternative representations.

The registry now also accepts `model` and `audio`. This release's model profile is a self-contained, uncompressed **GLB 2.0 mesh** with an embedded binary buffer and optional embedded PNG/JPEG/WebP textures. Core materials and `KHR_materials_unlit` are supported. External URIs, `.gltf` sidecars and decoder-dependent extensions are outside this profile. The loader only consumes registered package resources. Container preflight is headless; full mesh, image and device decoding also require browser verification.

A missing/broken mandatory production asset blocks package preflight. During **play**, unavailable WebGL, context loss or model presentation failure selects the declared image and exposes the reason without restarting the chapter. The rendering status is accessible even after closing the inspection view. View pages with a `model` **must** provide an `image`. Equivalent clues and outcomes are authored as accessible page text/controls, not tests of a 3D angle or GPU capability.

## Interactive views

[`view:prism`](../web/content-test/workshop/prism.json) demonstrates inspection. [`view:console`](../web/content-test/workshop/console.json) is a local simulated control panel and small input challenge with a nested information page. `core:open-view {view}` suspends the world using a scene-owned lease. Each page has localised text, an optional image/model and a list of typed, optionally conditional controls. `next` changes page; `steps` run through the same event/transaction system as other actions. The terminal choice returns to the caller. A page without eligible controls has an explicit completion button. Cancel/Escape cancels the enclosing invocation and preserves prior commits. A nested view invoked by a control can return to the parent's declared next page. Local view navigation starts at `entry` on each new invocation.

Pointer drag, rotation/tilt buttons and zoom controls manipulate only the inspection object. The controls work with keyboard and touch. Scene hits cannot leak through the modal; a second suspension owner (e.g. the menu) prevents a hidden view from accepting input. View outcomes are declarative; Content cannot supply executable minigame scripts.

## Requirement checks

| Engine PDF | Executable evidence |
|---|---|
| `5.1.1.4.1`, `5.1.1.4.2` | Embedded model and fallback share a hit region; real atlas frames, cutout gesture, ambient and speaking state appear in a real browser. |
| `5.1.1.4.3`, `5.1.2.4.3–5.1.2.4.6` | Deterministic clock tests, terminal paint, join after all cues, pause/abort/reduced-motion behaviour and failure rollback. |
| `5.1.1.4.4–5.1.1.4.5` | Inspect/turn/zoom, read the reverse, cancel, reopen, operate the console, try an incorrect answer and complete. Preview reset removes the modal and releases suspension. |
| `5.1.1.6.1–5.1.1.6.6` | Real WebGL2 rendering, forced runtime context loss, initial no-WebGL touch playthrough, corrupt-model reporting, optional-effect reduction and identical required outcomes. |

Headless checks: `tests/rendering.test.js`. Browser checks: `tests/browser-rendering.mjs`, included in the standard Chromium, Firefox and WebKit suites.

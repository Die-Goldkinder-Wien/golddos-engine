# Chapters and scene re-entry — schema set 1.4.0

Pin schema set `1.4.0` and API `1.4` for these fields. Previous schema sets, fixture packages and their start/restart behaviour are retained. The [Probeauftrag](../web/content-test/probeauftrag/) is a short German playthrough of Engine PDF §5.1.2; its chapter rules, characters and UI text are package data.

## What to try

1. Accept Jona's waybill, go to the archive, open drawer three and turn on the reading lamp.
2. Switch to chapter II in the pause menu and back to I. The checkpoint restores the archive, the open drawer, the lamp and the camera. Walk out through the door and back: the drawer stays open but the lamp goes out. Its light reveals an optional old postmark.
3. Take the blue capsule, return to the counter and sign for it. Inspect the objectives and brass token, or continue to chapter II. Route the capsule to the observatory. A wrong route can be corrected.
4. Choose a completed chapter and confirm replay. Current-attempt objectives start afresh. The original completion and its reward do not. Reloading the page starts a **new session**. `?chapter=chapter:delivery` starts chapter II independently.

## State and authoring rules

| Definition | Rule |
|---|---|
| `chapter.objectives` | Map of stable local ID to `{label, optional?}`. `core:achieve {objective}` earns it once per attempt. All non-optional objectives must actually be earned to finish. |
| `chapter.completion` | `{mode:"explicit" \| "automatic", when?, nextChapter?, rewards?}`. Explicit completion runs `core:complete-chapter`; automatic completion is evaluated at commit on earned progress. `when` sees chapter defaults and actual earnings, not a profile overlay or scene locals. `rewards` maps local IDs to text keys; receipt identity is `(chapter, reward)`. |
| `profile.suppliedObjectives`, `profile.flags` | Available to gameplay conditions from entry. Supplied objectives are shown as such in the menu until earned. They do not complete an unplayed chapter, grant rewards or count as earned. |
| `core:objective`, `core:local`, `core:flag` | Compare boolean status. Use `core:all` / `core:any` with `{conditions:[…]}`, `core:not` with `{condition:…}`. Each nested capability must be declared. |
| `scene.locals` | Map of ID to `{initial, restore:"retain" \| "reset"}`. `core:set-local {key,value}` writes in a transaction. A doorway re-entry applies the policy; checkpoint resume preserves both kinds. |
| `object.visibleWhen` / `object.when` | Invisible means absent from scene, hit testing and action lists. Visible but unavailable means drawn dimly and disabled. |
| `scene.entries` | Map of entry name to `{cameraLeft?, positions?:{instance:[x,y]}}` in location units. A profile or transition may specify `entry`; otherwise `defaultEntry` applies. Camera is clamped to the viewport. An explicit doorway point takes precedence over `restoreCamera`; checkpoint resumption restores the actual camera. |
| `scene.onEnter` | Maps `first`, `reentry`, `direct`, `replay`, `restart` or `resume` to an event. Direct, restart and replay fall back to `first`. A menu pause does not reinitialise a scene. Preview refresh does not re-run the introduction. |
| `scene.onObjective` | Event keyed by newly earned objective. Runs after commit, once per earning, while still in the owning scene. No reaction to supplied prerequisites, rolled-back effects or a departed scene. |
| `event.scope` | `once:true` defaults to chapter scope. `"scene"` marks the occurrence separately per scene in the attempt; normal re-entry doesn't clear it. |
| `core:delay {ms}` | Narrative time (0–60,000 ms); suspension freezes the clock. Cancellation removes the timer. Camera, motion and media cues still await their real completion. |

Chapter selection resumes the checkpoint of an unfinished playthrough (including a suspended replay). Restart explicitly discards that attempt. Completion records keep the objectives earned **at first completion**, alongside the unique rewards. Optional discoveries later in a run can still update the active goal list. In-flight views and uncommitted event steps are not checkpointed. Replacement only takes effect once the new scene is ready.

## Inspection, art handoff and checks

`inspect` in the existing development preview returns `chapters`, current `progression` (earned and supplied goals, reward labels and replay mode), `entry` (reason, point, visit count), `loading` and a bounded scene `lifecycle` history. Entry failures have structured diagnostics. No new Studio protocol or production bridge is required.

`node tools/asset-list.mjs web/content-test/probeauftrag chapter:collection` emits JSON for art handoff: registry ID/category, scene and source usage, size or frame/state/timing, mandatory status, resolved file/placeholder and optional author-supplied `production.description` / `status`. Tools can also call `pkg.assetRequirements(chapterRef)` on a development package. Generation is explicit, never a full-chapter preload at play time. Asset metadata is optional; when `status` is supplied, production requires `final` for mandatory references. `production.optional:true` is limited to sound or model enhancements; images providing the baseline representation remain mandatory.

See `tests/chapters.test.js` and `tests/browser-chapters.mjs` for validation locations, separated progress, rollback and retry, scoped restoration, chapter menu, replay and two-tab preview checks.

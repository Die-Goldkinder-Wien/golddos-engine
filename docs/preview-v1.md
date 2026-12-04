# Studio handoff: development preview protocol 1

## Pair and publish

Studio and preview must share an explicitly configured local development **origin**. Serve `dev/` alongside `web/` on that origin. Provide `dev/config.json` with `allowedOrigins`, `packageId` and `defaultRevision`. Publish each successful save as a complete, immutable runtime snapshot at `dev/published/<revision>/manifest.json` and sibling resources. Retain the running snapshot while any preview uses it. No source directory, Git state or arbitrary URL is accepted in a command. The sample host supplies immutable snapshots in memory; Studio need not adopt its implementation.

Studio generates a new UUID v4 (`crypto.randomUUID()`), opens `dev/#session=<uuid>` in its own tab and connects to `golddos.preview.v1.<uuid>` using `BroadcastChannel`. A new paired preview is idle; direct standalone access without `session` plays the configured default revision without a channel. `hello` can be retried until the independent tab is listening. Reconnect using the original session ID. A changed `instanceId` indicates a new tab lifetime and receipt history. Pair one preview instance per session. Development configuration and controls are absent from the `web/` deployment.

## Messages

The request schema is [`dev/contracts/preview-v1.json`](../dev/contracts/preview-v1.json). Example, after a successful handshake:

```json
{
  "type": "request", "protocolVersion": 1,
  "sessionId": "f42522e6-06ae-4a05-9490-af1fdee4bac0", "requestId": "entry-1",
  "operation": "selectContext",
  "payload": {
    "expectedRunningRevision": null, "requestedRevision": "r1",
    "chapter": "chapter:one", "profile": "profile:fresh", "scene": "scene:a"
  }
}
```

| Operation | Payload / semantics |
|---|---|
| `hello` | `{}`. Protocol, instance, Engine API, schema set, installed typed capabilities and current status. |
| `status` | `{}`. Readiness (`idle`, `busy`, `active`), active chapter/profile/scene or null, actual running revision. |
| `selectContext` | Both revision fields, registered chapter and profile, optional matching scene. Activate a fresh isolated context. |
| `refresh` | Both revision fields. Reload the current scene from the candidate snapshot. Preserve committed state only when the gameplay signature agrees. M0 conservatively treats any changed definition as requiring reset. Text tables and images can change without altering the signature. |
| `reset` | Both revision fields. Re-enter the selected chapter and profile from scratch at the profile's initial scene. |
| `inspect` | `{}`. Detached state (effective flags, supplied prerequisites and earned outcomes), most recent 128 lifecycle/event entries, eligible target IDs, active asset choices and recent diagnostics. |

Newer Engine schema sets add objectives, first-completion records, entry reason/point, target regions/actions, inventory provenance, puzzle hints, scoped values and local resource/scene/frame metrics to inspection. `--nightshift` defaults to the bilingual `nightshift-2` snapshot with the overlay HUD; `nightshift-1` is also available by revision. The development context remains isolated from production IndexedDB slots.

Replies contain `type:"response"`, `protocolVersion`, `sessionId`, `instanceId`, `requestId`, `operation`, `outcome:"ok"|"error"`, `requestedRevision`, `runningRevision`, `readiness` and `context`. Successful mutations also include `appliedRevision`. A save or HTTP success is **not** an activation acknowledgement. Update the displayed running revision only from an Engine reply; an old receipt's `appliedRevision` can differ from today's `runningRevision`. Ignore replies from obsolete instances/requests.

On failure the Engine returns `diagnostic`; for example a rejected R3 returns `requestedRevision:"r3"`, `runningRevision:"r2"` and `REF.MISSING` at `/location` in `scenes/a.json`. Incompatible valid edits return `RESET_REQUIRED`. Stale bases, revision mismatch, busy instances, invalid contexts, incompatible protocol and malformed commands have distinct codes. A rejected candidate never advances the running revision.

Use unique request IDs. Exact retries of state-changing requests replay the receipt, never the action. Reusing an ID with a different change is rejected. Receipts cover the current preview instance (up to 1,024 changes; then start a new session). A timeout is indeterminate: ask `status`/`inspect` before issuing another change. No commands execute arbitrary JavaScript or modify files. The wire protocol is integration-tested with a separate controller tab, not a Studio simulation.

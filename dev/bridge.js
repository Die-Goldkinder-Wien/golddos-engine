import { requireThat, diagnostic } from '../web/engine/diagnostics.js';

const mutations = new Set(['selectContext','refresh','reset']);
export const channelName = id => `golddos.preview.v1.${id}`;

/** Attach only from the development entry point, after origin and session pairing. */
export function attachBridge({ channel, origin, sessionId, engine, catalogue, schemaSets = [catalogue.schemaSet], validate, revisionRoot }) {
  const instanceId = crypto.randomUUID(), receipts = new Map(), diagnostics = [];
  function failure(error) {
    const d = diagnostic(error); diagnostics.push(d);
    if (diagnostics.length > 32) diagnostics.shift();
    return { outcome: 'error', diagnostic: d };
  }
  async function run({ operation, payload: p }) {
    const current = engine.status();
    if (operation === 'hello') {
      const release = engine.catalogue() ?? catalogue;
      return { engineApi: release.engineApi, schemaSet: release.schemaSet, schemaSets, capabilities: release.capabilities };
    }
    if (operation === 'status') return {};
    if (operation === 'inspect') {
      const inspection = engine.inspect();
      return { inspection: { ...inspection, diagnostics: [...inspection.diagnostics, ...diagnostics] } };
    }
    requireThat(current.readiness !== 'busy', 'ENGINE.BUSY', 'Engine is busy.');
    requireThat(current.runningRevision === p.expectedRunningRevision, 'REVISION.STALE', 'Request refers to a stale running revision.');
    const root = revisionRoot(p.requestedRevision);
    if (operation === 'refresh') await engine.refresh(root, p.expectedRunningRevision, p.requestedRevision);
    else {
      const ctx = operation === 'reset' ? current.context : p;
      requireThat(ctx, 'PREVIEW.CONTEXT', 'Reset requires an active preview.');
      await engine.enter(root, { revision: p.requestedRevision, chapter: ctx.chapter, profile: ctx.profile,
        scene: operation === 'selectContext' ? p.scene : undefined });
    }
    return { appliedRevision: engine.status().runningRevision };
  }
  channel.onmessage = async ({ data: msg, origin: sender }) => {
    if (sender !== origin || msg?.type !== 'request' || msg.sessionId !== sessionId ||
        typeof msg.requestId !== 'string' || msg.requestId.length > 96) return;
    let result;
    try {
      requireThat(msg.protocolVersion === 1, 'PROTOCOL.VERSION', 'Unsupported preview protocol.');
      requireThat(validate(msg), 'PROTOCOL.INVALID', 'Invalid operation or request payload.');
      if (mutations.has(msg.operation)) {
        const key = msg.requestId, body = JSON.stringify([msg.operation, Object.entries(msg.payload).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)]);
        let receipt = receipts.get(key);
        if (receipt) requireThat(receipt.body === body, 'REQUEST.REUSED', 'Request ID already used for a different mutation.');
        else {
          // Retain receipts across reconnects; never evict a mutation and execute it again.
          requireThat(receipts.size < 1024, 'SESSION.LIMIT', 'Start a new session to issue more mutations.');
          receipt = { body, response: run(msg).then(r => ({ outcome:'ok', ...r }), failure) };
          receipts.set(key, receipt);
        }
        result = await receipt.response;
      } else result = { outcome: 'ok', ...await run(msg) };
    } catch (error) { result = failure(error); }
    channel.postMessage({ type: 'response', protocolVersion: 1, sessionId, instanceId, requestId: msg.requestId,
      operation: msg.operation, requestedRevision: msg.payload?.requestedRevision ?? null, ...result, ...engine.status() });
  };
  return () => { channel.onmessage = null; channel.close(); };
}

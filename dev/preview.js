import { Validator } from '../web/vendor/cfworker-json-schema-4.1.7/index.js';
import { loadContracts, schemaSets } from '../web/contracts/validate.js';
import { createEngine } from '../web/engine/runtime.js';
import { openPackage } from '../web/engine/content.js';
import { createPresentation } from '../web/engine/render.js';
import { requireThat, diagnostic } from '../web/engine/diagnostics.js';
import { attachBridge, channelName } from './bridge.js';

const feedback = document.querySelector('#feedback');
try {
  const json = async file => (await fetch(new URL(file, import.meta.url), { redirect: 'error' })).json();
  const config = await json('./config.json');
  requireThat(config.allowedOrigins.includes(location.origin), 'PREVIEW.ORIGIN', 'Development origin not configured.');
  const sessionId = new URLSearchParams(location.hash.slice(1)).get('session');
  const schema = await json('./contracts/preview-v1.json');
  const validator = new Validator(schema, '2020-12');
  const revisionRoot = revision => {
    requireThat(new RegExp(schema.$defs.revision.pattern).test(revision), 'REVISION.INVALID', 'Invalid revision ID.');
    return new URL(`./published/${revision}/`, import.meta.url);
  };
  const contracts = await loadContracts(config.schemaSet ?? '1.0.0');
  const engine = createEngine({ mode: 'development', language:new URL(location.href).searchParams.get('lang') ?? undefined,
    presentation: createPresentation(document.querySelector('#game'), feedback),
    open: async (root, options) => {
      const pkg = await openPackage(root, options);
      requireThat(pkg.manifest.packageId === config.packageId, 'ENTRY.PACKAGE', 'Package is outside this preview project.');
      return pkg;
    }
  });
  if (sessionId !== null) {
    requireThat(new RegExp(schema.properties.sessionId.pattern).test(sessionId), 'SESSION.INVALID', 'Expected a paired session UUID.');
    const close = attachBridge({ channel: new BroadcastChannel(channelName(sessionId)), origin: location.origin,
      sessionId, engine, catalogue: contracts.catalogue, schemaSets, validate: msg => validator.validate(msg).valid, revisionRoot });
    window.addEventListener('pagehide', close, { once: true });
    document.documentElement.dataset.preview = 'ready';
  } else {
    await engine.enter(revisionRoot(config.defaultRevision), { revision: config.defaultRevision });
  }
} catch (error) { const d = diagnostic(error); feedback.textContent = `${d.code}: ${d.message}`; }

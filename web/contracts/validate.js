import { dereference, validate } from '../vendor/cfworker-json-schema-4.1.7/index.js';
import { EngineError, requireThat } from '../engine/diagnostics.js';

const installed = new Map();
export const schemaSets = Object.freeze(['1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.4.0', '1.5.0', '1.6.0', '1.7.0', '1.8.0', '1.9.0', '1.10.0']);

/** Uses only installed schemas. Content never supplies a schema or a code module. */
export function loadContracts(version = '1.0.0', where) {
  requireThat(schemaSets.includes(version), 'COMPAT.SCHEMA', 'Unsupported schema set.', where);
  const release = new URL(`./${version}/`, import.meta.url);
  if (!installed.has(version)) installed.set(version, Promise.all(['schema.json', 'catalogue.json'].map(async name => {
    const response = await fetch(new URL(name, release), { redirect: 'error' });
    requireThat(response.ok, 'CONTRACT.MISSING', `Missing installed ${name}.`);
    return response.json();
  })).then(([schema, catalogue]) => compileContracts(schema, catalogue))
    .catch(error => { installed.delete(version); throw error; }));
  return installed.get(version);
}

export function compileContracts(schema, catalogue) {
  const lookup = dereference(schema);
  const capabilities = new Map(catalogue.capabilities.map(item => [item.id, item]));
  function check(kind, value, where = {}) {
    requireThat(Object.hasOwn(schema.$defs, kind), 'SCHEMA.KIND', `Unsupported definition ${kind}.`, where);
    const result = validate(value, { $ref: `${schema.$id}#/$defs/${kind}` }, '2020-12', lookup, false);
    if (result.valid) return;
    const leaf = result.errors.filter(e => e.keyword !== '$ref')
      .sort((a, b) => b.instanceLocation.length - a.instanceLocation.length)[0];
    throw new EngineError('SCHEMA.INVALID', leaf?.error ?? `Invalid ${kind}.`, {
      ...where, pointer: (where.pointer ?? '') + (leaf?.instanceLocation.slice(1) ?? '')
    });
  }
  function checkCall(call, kind, where) {
    const descriptor = capabilities.get(call.type);
    requireThat(descriptor?.kind === kind, 'CAPABILITY.UNSUPPORTED', `Unsupported ${kind}: ${call.type}.`, where);
    check(descriptor.parameters.$ref.split('/').at(-1), call.params, { ...where, pointer: `${where.pointer}/params` });
  }
  function compatible(manifest, where) {
    const { requires } = manifest, api = catalogue.engineApi;
    requireThat(manifest.schemaSet === catalogue.schemaSet, 'COMPAT.SCHEMA', 'Unsupported schema set.', { ...where, pointer: '/schemaSet' });
    requireThat(requires.major === api.major && requires.minMinor <= api.minor, 'COMPAT.API', 'Incompatible Engine API.', { ...where, pointer: '/requires' });
    for (const [id, version] of Object.entries(requires.capabilities)) {
      requireThat(capabilities.get(id)?.version === version, 'COMPAT.CAPABILITY', `Missing ${id} v${version}.`, { ...where, pointer: `/requires/capabilities/${id}` });
    }
  }
  return { catalogue, check, checkCall, compatible };
}

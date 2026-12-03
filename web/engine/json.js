import { EngineError } from './diagnostics.js';

/** JSON.parse alone silently overwrites duplicate definition IDs and asset keys. */
export function parseDocument(source, where) {
  let value;
  try { value = JSON.parse(source); }
  catch { throw new EngineError('LOAD.INVALID', 'Invalid JSON document.', where); }
  // Syntax is already valid. Inspect only delimiters and complete string tokens.
  const containers = [];
  for (const [token, string, colon] of source.matchAll(/("(?:\\.|[^"\\])*")(\s*:)?|[{}[\]]/g)) {
    if (string) {
      if (!colon) continue;
      const key = JSON.parse(string), keys = containers.at(-1);
      if (keys.has(key)) throw new EngineError('JSON.DUPLICATE_KEY', `Duplicate property ${key}.`, where);
      keys.add(key);
    } else if (token === '{') containers.push(new Set());
    else if (token === '[') containers.push(null);
    else containers.pop();
  }
  return value;
}

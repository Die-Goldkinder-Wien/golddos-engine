import { readFile } from 'node:fs/promises';
import { compileContracts } from '../web/contracts/validate.js';
import { openPackage } from '../web/engine/content.js';
import { createEngine } from '../web/engine/runtime.js';
import { readFixture } from '../tools/fixture-revisions.mjs';

export const contracts = compileContracts(...await Promise.all(['schema','catalogue'].map(async name =>
  JSON.parse(await readFile(new URL(`../web/contracts/1.0.0/${name}.json`, import.meta.url))))));
export const root = 'https://test.invalid/nested/content-test/';
export const loadedFixture = await readFixture();
export function fixture() { return new Map(loadedFixture); }
export function io(files, requests = []) {
  return { contracts, fetcher: async url => {
    if (!url.href.startsWith(root)) throw new Error('Unapproved origin');
    const path = url.href.slice(root.length);
    requests.push(path);
    return files.has(path) ? new Response(files.get(path)) : new Response(null, {status:404});
  } };
}
export function runtime(files = fixture(), config = {}) {
  return createEngine({ ...config, open: (url, opts) => openPackage(url, { ...io(files), ...opts }) });
}
export const code = expected => error => error.diagnostic?.code === expected;

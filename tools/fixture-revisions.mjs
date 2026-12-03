// Test/development input, never imported by the Engine. Published snapshots do not change.
import { readdir, readFile } from 'node:fs/promises';
const fixture = new URL('../web/content-test/', import.meta.url);

export async function readFixture(dir = fixture, prefix = '', files = new Map()) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const name = prefix + e.name;
    if (e.isDirectory()) await readFixture(new URL(`${e.name}/`, dir), name + '/', files);
    else if (e.isFile()) files.set(name, await readFile(new URL(e.name, dir)));
  }
  return files;
}

export function edit(files, path, change) {
  const data = JSON.parse(files.get(path));
  change(data); files.set(path, Buffer.from(JSON.stringify(data)));
}

export function revisions(r1) {
  const r2 = new Map(r1);
  edit(r2, 'manifest.json', m => { m.revision = 'r2'; });
  edit(r2, 'locales/de.json', t => { t['switch.label'] = 'Schalter aktivieren'; });
  const r3 = new Map(r2);
  edit(r3, 'manifest.json', m => { m.revision = 'r3'; });
  edit(r3, 'scenes/a.json', s => { s.location = 'location:unknown'; });
  const r4 = new Map(r2);
  edit(r4, 'manifest.json', m => { m.revision = 'r4'; });
  edit(r4, 'arm.json', e => { e.once = false; });
  return new Map([['r1', r1], ['r2', r2], ['r3', r3], ['r4', r4]]);
}

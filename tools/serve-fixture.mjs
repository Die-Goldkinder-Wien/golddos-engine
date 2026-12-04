// Read-only loopback host for the executable fixture. Production needs only web/ and static HTTP.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { readFixture, revisions } from './fixture-revisions.mjs';
import {nightshift} from './nightshift.mjs';

const root = new URL('../', import.meta.url);
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', json: 'application/json', wav:'audio/wav', glb:'model/gltf-binary' };
export async function serveFixture(port = 0, { adventure = false, workshop=false, probeauftrag=false,sternwarte=false,campaign=false } = {}) {
  const dir=sternwarte?'sternwarte':probeauftrag?'probeauftrag':workshop?'workshop':adventure?'adventure':null;
  const source=campaign?await nightshift():await readFixture(dir?new URL(`web/content-test/${dir}/`,root):undefined);
  const manifest=JSON.parse(source.get('manifest.json'));
  const saved=dir||campaign?new Map([[manifest.revision,source]]):revisions(source);
  if(campaign)for(const rev of ['nightshift-1','nightshift-2','nightshift-3'])saved.set(rev,await nightshift(rev));
  let origin;
  const server = createServer(async (req, res) => {
    function send(code, body, type = 'text/plain') {
      res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(body);
    }
    if (req.method !== 'GET' || req.headers.host !== new URL(origin).host) return send(403, 'Forbidden');
    let path;
    try { path = new URL(req.url, origin).pathname; }
    catch { return send(400, 'Invalid URL'); }
    if (path === '/gold/') return send(200, '<title>Fixture host</title><a href="web/conformance.html">M0</a> <a href="web/adventure.html">M1</a> <a href="web/rendering.html">Signalwerkstatt</a> <a href="web/probeauftrag.html">Probeauftrag</a> <a href="web/sternwarte.html">Sternwarte</a> <a href="dev/">Preview</a>', 'text/html');
    if (path.endsWith('/')) path += 'index.html';
    const match = /^\/gold\/((?:web|dev)\/[a-zA-Z0-9_/-]+(?:\.[a-zA-Z0-9._/-]+)?)$/.exec(path);
    if (!match || path.split('/').some(s => s === '.' || s === '..')) return send(404, 'Not found');
    try {
      if (path === '/gold/dev/config.json') return send(200, JSON.stringify({
        packageId:manifest.packageId, allowedOrigins:[origin],schemaSet:manifest.schemaSet,defaultRevision:manifest.revision
      }), mime.json);
      const snap = /^dev\/published\/([^/]+)\/(.+)$/.exec(match[1]);
      const body = snap ? saved.get(snap[1])?.get(snap[2]) : await readFile(new URL(match[1], root));
      if (!body) return send(404, 'Not found');
      send(200, body, mime[path.split('.').at(-1)] ?? 'application/octet-stream');
    } catch { send(404, 'Not found'); }
  });
  await new Promise((ok, fail) => server.once('error', fail).listen(port, '127.0.0.1', ok));
  origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, base: `${origin}/gold/`, close: () => new Promise(ok => { server.close(ok); server.closeAllConnections(); }) };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = await serveFixture(Number(process.argv[2] ?? 8000),{adventure:process.argv.includes('--adventure'),workshop:process.argv.includes('--workshop'),probeauftrag:process.argv.includes('--probeauftrag'),sternwarte:process.argv.includes('--sternwarte'),campaign:process.argv.includes('--nightshift')});
  console.log(`M0: ${host.base}web/conformance.html\nM1: ${host.base}web/adventure.html\nSignalwerkstatt: ${host.base}web/rendering.html\nProbeauftrag: ${host.base}web/probeauftrag.html\nSternwarte: ${host.base}web/sternwarte.html\nDevelopment preview: ${host.base}dev/`);
}

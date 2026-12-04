import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, firefox, webkit } from 'playwright';
import { serveFixture } from '../tools/serve-fixture.mjs';

let host, browser;
before(async () => {
  host = await serveFixture();
  browser = await ({ chromium, firefox, webkit }[process.env.PW_BROWSER ?? 'chromium']).launch();
});
after(async () => { await browser?.close(); await host?.close(); });

test('production uses only the external package and reports its absence', async t => {
  const page = await browser.newPage(); t.after(()=>page.close());
  const gameRoot = `${host.base}web/content/`, fixtureRoot = `${host.base}web/content-test/`;
  const fixtureRequests = [];
  page.on('request', req => { if (req.url().startsWith(fixtureRoot)) fixtureRequests.push(req.url()); });
  // Keep this test independent of any developer's checkout, present or absent.
  await page.route(`${gameRoot}**`, route => route.fulfill({ status:404, body:'Not found' }));
  const missing = page.waitForResponse(`${gameRoot}manifest.json`);
  await page.goto(`${host.base}web/`);
  assert.equal((await missing).status(),404);
  await page.getByRole('alert').getByText(/LOAD\.UNAVAILABLE/).waitFor();
  assert.equal(await page.locator('canvas').count(),0);

  // Supply an installed game at its public URLs, using only tracked test resources.
  await page.unroute(`${gameRoot}**`);
  await page.route(`${gameRoot}**`, async route => {
    const relative = route.request().url().slice(gameRoot.length);
    const response = await page.request.get(`${fixtureRoot}adventure/${relative}`);
    await route.fulfill({ response }); await response.dispose();
  });
  await page.reload();
  await page.getByRole('button',{name:'Spiel starten'}).click();
  await page.getByRole('heading',{name:'Wartehalle'}).waitFor();
  assert.deepEqual(fixtureRequests,[], 'The production page must never request the demos');
});

test('M0 fixture in a subdirectory: real pixels, pan vs click, keyboard navigation and no preview transport', async t => {
  const context = await browser.newContext({ viewport: { width:850, height:900 } }); t.after(()=>context.close());
  const foreign = [], errors = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.origin === host.origin) return route.continue();
    foreign.push(url.href); return route.abort();
  });
  await context.addInitScript(() => {
    window.channelAccesses = 0;
    Object.defineProperty(window,'BroadcastChannel',{ get(){ window.channelAccesses++; throw Error('Production opened preview transport'); } });
  });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${host.base}web/conformance.html#session=${randomUUID()}`);
  await page.getByRole('button',{name:'Spiel starten'}).click();
  await page.getByRole('heading',{name:'Raum A'}).waitFor();
  const canvas = page.locator('canvas'), box = await canvas.boundingBox();
  assert.equal(Math.round(box.width),850); assert.ok(box.height>700);
  const s=box.height/500; // original art height; camera left will be 200 scene units
  const exit = page.getByRole('button',{name:'Nach Raum B'});
  assert.equal(await exit.isDisabled(),true);
  await page.mouse.move(box.x+400*s,box.y+270*s); await page.mouse.down();
  await page.mouse.move(box.x+200*s,box.y+270*s,{steps:5}); await page.mouse.up();
  assert.equal(await exit.isDisabled(),true);
  // A known interior pixel verifies that picking and drawing agree on the transformed artwork.
  const pixel = await canvas.evaluate((c,s) => [...c.getContext('2d').getImageData(400*s,250*s,1,1).data],s);
  assert.deepEqual(pixel,[243,188,97,255]);
  await page.mouse.click(box.x+400*s,box.y+270*s);
  await exit.focus(); await page.keyboard.press('Enter'); await page.getByRole('heading',{name:'Raum B'}).waitFor();
  await page.getByRole('button',{name:'Zurück zu Raum A'}).click(); await exit.waitFor();
  assert.equal(await exit.isEnabled(),true);
  await exit.click(); await page.getByRole('button',{name:'Kapitel abschließen'}).click();
  await page.getByRole('status').getByText('Kapitel abgeschlossen.').waitFor();
  assert.deepEqual(errors,[]); assert.deepEqual(foreign,[]);
  assert.equal(await page.evaluate(()=>window.channelAccesses),0);
});

test('phone viewport: touch controls reach the same destination', async t => {
  const context = await browser.newContext({viewport:{width:390,height:780},hasTouch:true});
  t.after(()=>context.close()); const page = await context.newPage();
  await page.goto(`${host.base}web/conformance.html`);
  await page.getByRole('button',{name:'Spiel starten'}).tap();
  await page.getByRole('button',{name:'Schalter betätigen'}).tap();
  await page.setViewportSize({width:780,height:390});
  await page.getByRole('button',{name:'Nach Raum B'}).tap();
  await page.getByRole('heading',{name:'Raum B'}).waitFor();
});

test('paired Studio-style tab: select, inspect, refresh, reject, reset, reconnect, isolated entry', async t => {
  const context = await browser.newContext(); t.after(()=>context.close());
  const studio = await context.newPage(), sessionId = randomUUID();
  await studio.goto(host.base);
  const [preview] = await Promise.all([studio.waitForEvent('popup'),studio.evaluate(url=>window.open(url,'_blank') && true,
    `${host.base}dev/#session=${sessionId}`)]);
  await preview.locator('html[data-preview=ready]').waitFor({state:'attached'});
  const send = (operation, payload = {}, requestId = randomUUID(), protocolVersion = 1) => studio.evaluate(msg => new Promise((ok,fail) => {
    const channel = new BroadcastChannel(`golddos.preview.v1.${msg.sessionId}`);
    const timer = setTimeout(()=>{channel.close();fail(Error(`No preview response for ${msg.operation}`));},5000);
    channel.onmessage = ({data}) => {
      if (data.type !== 'response' || data.sessionId !== msg.sessionId || data.requestId !== msg.requestId) return;
      clearTimeout(timer); channel.close(); ok(data);
    };
    channel.postMessage(msg);
  }), {type:'request',sessionId,requestId,protocolVersion,operation,payload});
  const change = (a,b) => ({expectedRunningRevision:a,requestedRevision:b});
  const hello = await send('hello');
  assert.equal(hello.runningRevision,null); assert.equal(hello.schemaSet,'1.0.0');
  assert.equal((await send('hello',{},randomUUID(),2)).diagnostic.code,'PROTOCOL.VERSION');
  assert.equal((await send('reset',{unexpected:true})).diagnostic.code,'PROTOCOL.INVALID');
  const first = { ...change(null,'r1'),chapter:'chapter:one',scene:'scene:a',profile:'profile:fresh' };
  assert.equal((await send('selectContext',first,'initial')).runningRevision,'r1');
  await preview.getByRole('button',{name:'Schalter betätigen'}).click();
  assert.equal((await send('selectContext',first,'initial')).outcome,'ok');
  assert.equal((await send('inspect')).inspection.state.sequence,1); // duplicate did not reset the scene
  const imageURL = '**/published/r2/assets/switch.svg';
  await preview.route(imageURL, route => route.fulfill({ contentType: 'image/svg+xml', body: 'Unreadable artwork' }));
  const corrupt = await send('refresh',change('r1','r2'));
  assert.equal(corrupt.diagnostic.code,'ASSET.INVALID'); assert.equal(corrupt.runningRevision,'r1');
  await preview.unroute(imageURL);
  const updated = await send('refresh',change('r1','r2'));
  assert.equal(updated.appliedRevision,'r2'); assert.equal(updated.runningRevision,'r2');
  assert.equal(await preview.getByRole('button',{name:'Schalter aktivieren'}).isVisible(),true);
  assert.equal(await preview.getByRole('button',{name:'Nach Raum B'}).isEnabled(),true);
  assert.equal((await send('refresh',change('r1','r3'))).diagnostic.code,'REVISION.STALE');
  const rejected = await send('refresh',change('r2','r3'));
  assert.equal(rejected.requestedRevision,'r3'); assert.equal(rejected.runningRevision,'r2');
  assert.equal(rejected.diagnostic.code,'REF.MISSING'); assert.equal(rejected.diagnostic.pointer,'/location');
  assert.equal(rejected.diagnostic.revision,'r3');
  assert.equal((await send('refresh',change('r2','r4'))).diagnostic.code,'RESET_REQUIRED');
  const current = await send('status'); assert.equal(current.instanceId,hello.instanceId); assert.equal(current.runningRevision,'r2');
  await preview.getByRole('button',{name:'Nach Raum B'}).click(); await preview.getByRole('heading',{name:'Raum B'}).waitFor();
  const reset = await send('reset',change('r2','r4'));
  assert.equal(reset.context.scene,'scene:a'); assert.equal(reset.runningRevision,'r4');
  assert.equal(await preview.getByRole('button',{name:'Nach Raum B'}).isDisabled(),true);
  const direct = await send('selectContext',{ ...change('r4','r1'),chapter:'chapter:one',scene:'scene:b',profile:'profile:at-b' });
  assert.equal(direct.context.scene,'scene:b');
  const inspection = (await send('inspect')).inspection;
  assert.deepEqual(inspection.state.earned,{flags:{},once:[],completed:false});
  assert.equal(inspection.state.effectiveFlags.armed,true);
  assert.deepEqual(inspection.events.map(e=>e.type),['scene.active']);
  const production=await context.newPage(); await production.goto(`${host.base}web/conformance.html`);
  await production.getByRole('button',{name:'Spiel starten'}).click();
  await production.getByRole('heading',{name:'Raum A'}).waitFor();
  assert.equal(await production.getByRole('button',{name:'Nach Raum B'}).isDisabled(),true);
});

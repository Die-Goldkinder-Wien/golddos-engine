import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium,firefox,webkit} from 'playwright';
import {serveFixture} from '../tools/serve-fixture.mjs';

let host,browser;
before(async()=>{host=await serveFixture(0,{probeauftrag:true});browser=await ({chromium,firefox,webkit}[process.env.PW_BROWSER??'chromium']).launch();});
after(async()=>{await browser?.close();await host?.close();});
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
async function setup(t,options={}){
  const c=await browser.newContext({reducedMotion:'reduce',...options});t.after(()=>c.close());
  const p=await c.newPage(),errors=[];p.setDefaultTimeout(7500);
  p.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));return p;
}
async function pause(p,name){await button(p,'Spielmenü').click();await button(p.getByRole('dialog',{name:'Spiel pausiert'}),name).click();}
async function start(p){await p.goto(`${host.base}web/probeauftrag.html`);await button(p,'Spiel starten').click();}

test('play both chapters, suspend a checkpoint, earn an optional goal, replay without a second reward',async t=>{
  const p=await setup(t);await start(p);
  await button(p,'Jona ansprechen').click();await button(p,'Laufzettel annehmen').click();await button(p,'Weiter').click();
  await button(p,'Ins Nachtarchiv').click();await button(p,'Fach drei öffnen').click();await button(p,'Leselampe einschalten').click();
  await pause(p,'Kapitel wählen');await button(p,'II · Zustellung · Nicht begonnen').click();
  await pause(p,'Kapitelziele');await p.getByText('Frachtbrief prüfen · Für den Einstieg vorgegeben · Optional').waitFor();
  await p.keyboard.press('Escape');await button(p,'Kapitel wählen').click();await button(p,'I · Abholung · In Arbeit').click();
  await button(p,'Poststempel abpausen').waitFor();await button(p,'Zum Postschalter').click();await button(p,'Ins Nachtarchiv').click();
  assert.equal(await button(p,'Fach drei öffnen').count(),0);
  assert.equal(await button(p,'Poststempel abpausen').count(),0);
  await button(p,'Leselampe einschalten').click();await button(p,'Poststempel abpausen').click();
  await button(p,'Blaue Kapsel nehmen').click();await button(p,'Zum Postschalter').click();await button(p,'Abholung quittieren').click();
  await p.getByText('Belohnung: Messingmarke der Nachtpost').waitFor();
  await button(p,'Nächstes Kapitel').click();await button(p,'Rohrpost einstellen').click();
  await button(p,'Grüne Linie · Gewächshaus').click();await button(p,'Rad zurückdrehen').click();
  await button(p,'Blaue Linie · Sternwarte').click();await button(p,'Kapsel abschicken').click();
  await p.getByText('Belohnung: Dankkarte der Sternwarte').waitFor();
  const finish=p.locator('.chapter-finish');
  await button(finish,'Kapitel wählen').click();
  await button(p,'I · Abholung · Abgeschlossen').click();
  await p.getByText(/Dein erster Abschluss/).waitFor();await button(p,'Zurück').click();
  await button(p,'I · Abholung · Abgeschlossen').click();await button(p,'Kapitel wiederholen').click();
  await pause(p,'Kapitelziele');await p.getByText('Kometenaufnahme finden · Offen · Pflichtziel').waitFor();
  assert.equal(await p.getByText('Belohnung: Messingmarke der Nachtpost').count(),1);
});

test('direct later chapter on a phone does not mark its predecessor complete',async t=>{
  const p=await setup(t,{viewport:{width:390,height:780},hasTouch:true});
  await p.goto(`${host.base}web/probeauftrag.html?chapter=chapter:delivery`);
  await button(p,'Spielmenü').tap();await button(p,'Kapitel wählen').tap();
  await button(p,'I · Abholung · Nicht begonnen').waitFor();await button(p,'II · Zustellung · In Arbeit').tap();
  await button(p,'Rohrpost einstellen').tap();await button(p,'Blaue Linie · Sternwarte').tap();await button(p,'Kapsel abschicken').tap();
  await p.getByText('Belohnung: Dankkarte der Sternwarte').waitFor();
});

test('slow unavailable destination reports loading, retains previous scene and recovers on retry',async t=>{
  const p=await setup(t);await start(p);
  const pattern='**/probeauftrag/scenes/archive.json',seen=Promise.withResolvers(),release=Promise.withResolvers();
  await p.route(pattern,async r=>{seen.resolve();await release.promise;await r.fulfill({status:503,body:''});});
  await button(p,'Ins Nachtarchiv').click();await seen.promise;
  await p.getByText('Wird geladen …',{exact:true}).waitFor();release.resolve();
  await p.locator('#feedback').filter({hasText:'LOAD.UNAVAILABLE'}).waitFor();await p.getByRole('heading',{name:'Am Postschalter'}).waitFor();
  await p.unroute(pattern);await button(p,'Ins Nachtarchiv').click();await p.getByRole('heading',{name:'Im Nachtarchiv'}).waitFor();
  assert.equal(await p.locator('#feedback').textContent(),'');
});

test('paired Studio entry inspects supplied and earned objectives on the actual Engine',async t=>{
  const p=await setup(t), studio=await p.context().newPage(),sessionId=randomUUID();
  await studio.goto(host.base);await p.goto(`${host.base}dev/#session=${sessionId}`);await p.locator('[data-preview=ready]').waitFor({state:'attached'});
  const send=(operation,payload={})=>studio.evaluate(msg=>new Promise((resolve,reject)=>{
    const channel=new BroadcastChannel(`golddos.preview.v1.${msg.sessionId}`);
    const timer=setTimeout(()=>{channel.close();reject(Error('Missing Engine response'));},6000);
    channel.onmessage=({data})=>{if(data.requestId!==msg.requestId)return;clearTimeout(timer);channel.close();resolve(data);};
    channel.postMessage(msg);
  }),{type:'request',protocolVersion:1,sessionId,requestId:randomUUID(),operation,payload});
  assert.equal((await send('hello')).schemaSet,'1.4.0');
  const result=await send('selectContext',{chapter:'chapter:delivery',profile:'profile:evening',expectedRunningRevision:null,requestedRevision:'post-1'});
  assert.equal(result.outcome,'ok');const before=(await send('inspect')).inspection;
  assert.equal(before.entry.reason,'direct');assert.deepEqual(before.state.objectives,{earned:[],supplied:['waybill']});
  await button(p,'Frachtbrief gegenlesen').click();const after=(await send('inspect')).inspection;
  assert.deepEqual(after.state.objectives.earned,['waybill']);assert.equal(after.chapters['chapter:collection'].status,'not-started');
});

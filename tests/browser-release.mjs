import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join,extname} from 'node:path';
import {chromium,firefox,webkit} from 'playwright';
import {nightshift} from '../tools/nightshift.mjs';
import {buildRelease} from '../tools/release.mjs';

let dir,browser,server,url;
const button=(p,name)=>p.getByRole('button',{name,exact:true});
before(async()=>{
  dir=await mkdtemp(join(tmpdir(),'gold-static-'));const site=join(dir,'site');await buildRelease(await nightshift(),site);
  const {sha256}=JSON.parse(await readFile(join(site,'release.json')));
  const types={'.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css','.svg':'image/svg+xml','.wav':'audio/wav','.glb':'model/gltf-binary'};
  server=createServer(async(req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname,key=path.slice('/staged/'.length)||'index.html';
    if(!path.startsWith('/staged/')||!Object.hasOwn(sha256,key)){res.writeHead(404);res.end();return;}
    res.setHeader('Content-Type',types[extname(key)]??'application/octet-stream');res.end(await readFile(join(site,key)));
  });
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));url=`http://127.0.0.1:${server.address().port}/staged/`;
  browser=await ({chromium,firefox,webkit}[process.env.PW_BROWSER??'chromium']).launch();
});
after(async()=>{await browser?.close();if(server)await new Promise(ok=>{server.close(ok);server.closeAllConnections();});await rm(dir,{recursive:true,force:true});});
async function setup(t,opts={}){
  const c=await browser.newContext({reducedMotion:'reduce',...opts});t.after(()=>c.close());const p=await c.newPage(),errors=[];
  p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));return p;
}
for(const device of ['desktop','phone'])test(`overlay HUD (${device}): messages, buttons, dialogs and chapter completion keep the scene anchored`,async t=>{
  const phone=device==='phone',viewport=phone?{width:390,height:780}:{width:1280,height:720};
  const p=await setup(t,{viewport,hasTouch:phone,deviceScaleFactor:phone?2:1});
  const press=b=>phone?b.tap():b.click(),click=name=>press(button(p,name));
  await p.goto(url+'?chapter=chapter:sky-observatory');await click('Ins Fotolabor');
  await p.getByRole('heading',{name:'Im Fotolabor'}).waitFor();
  const canvas=p.locator('.game-hud > canvas');
  const geometry=()=>canvas.evaluate(c=>{
    const r=c.getBoundingClientRect();return [r.x,r.y,r.width,r.height,c.width,c.height];
  });
  const start=await geometry();
  assert.deepEqual(start,[0,0,viewport.width,viewport.height,viewport.width*(phone?2:1),viewport.height*(phone?2:1)]);
  assert.equal(await p.getByRole('status').textContent(),'');
  // The door's world coordinate is measured before the controls and message change.
  const s=start[3]/420,door={x:Math.max(0,(start[2]-900*s)/2)+111*s,y:260*s};
  await click('Negativ einstecken');await p.getByRole('status').filter({hasText:'Das Negativ steckt'}).waitFor();
  assert.equal(await button(p,'Negativ einstecken').count(),0);assert.deepEqual(await geometry(),start);
  assert.equal(await p.evaluate(({x,y})=>document.elementFromPoint(x,y)===document.querySelector('.game-hud > canvas'),door),true);
  if(phone)await p.touchscreen.tap(door.x,door.y);else await p.mouse.click(door.x,door.y);
  await p.getByRole('heading',{name:'Unter der Kuppel'}).waitFor();
  await click('Spielmenü');await click('Kapitel wählen');await click('IV · Zustellung · Nicht begonnen');
  await click('Rohrpost einstellen');await p.getByRole('dialog',{name:'Weichenrad'}).waitFor();
  assert.deepEqual(await geometry(),start);
  await click('Blaue Linie · Sternwarte');await click('Kapsel abschicken');
  await p.getByText('Belohnung: Dankkarte der Sternwarte').waitFor();
  assert.deepEqual(await geometry(),start);await click('Nächstes Kapitel');await button(p,'Ida ansprechen').waitFor();
});
test('compact HUD can switch from flow to overlay on rotation without stealing menu focus or scene input',async t=>{
  const p=await setup(t,{viewport:{width:1280,height:720},hasTouch:true});
  await p.route('**/definitions/game/nightshift.json',async route=>{
    const g=await (await route.fetch()).json();delete g.hud.layout;
    g.hud.compactLayout={mode:'overlay',controls:'menu',title:'below',status:'above'};await route.fulfill({json:g});
  });
  await p.goto(url+'?chapter=chapter:sky-observatory');
  const canvas=p.locator('.game-hud > canvas');await button(p,'Ins Fotolabor').waitFor();
  assert.ok((await canvas.boundingBox()).height<720);
  await button(p,'Spielmenü').click();await p.setViewportSize({width:390,height:780});
  await p.getByRole('dialog',{name:'Spiel pausiert'}).waitFor();
  await button(p,'Fortsetzen').tap();await p.locator('.game-hud nav').waitFor({state:'hidden'});
  assert.deepEqual(await canvas.boundingBox(),{x:0,y:0,width:390,height:780});
  await button(p,'Spielmenü').tap();await button(p,'Aktionen').tap();await button(p,'Ins Fotolabor').tap();
  await p.getByRole('heading',{name:'Im Fotolabor'}).waitFor();
  await p.setViewportSize({width:1280,height:720});await button(p,'Negativ einstecken').waitFor();
  assert.ok((await canvas.boundingBox()).height<720);
});
test('assembled static application reloads a real IndexedDB checkpoint from the title screen',async t=>{
  const p=await setup(t);await p.goto(url+'?chapter=chapter:sky-observatory');
  await p.waitForFunction(()=>[...document.fonts].some(f=>f.family.startsWith('GoldDOSFace')&&f.status==='loaded'));
  await button(p,'Ins Fotolabor').click();await button(p,'Negativ einstecken').click();await button(p,'Spielmenü').click();
  await button(p,'Spielstände').click();await button(p,'Spielstand A · Leer').click();await button(p,'Speichern').click();
  await p.getByText('Spielstand gespeichert.').waitFor();
  await p.goto(url);await button(p,'Spielstände').click();await button(p,'Spielstand A · Belegt').click();await button(p,'Laden').click();
  await p.getByRole('heading',{name:'Im Fotolabor'}).waitFor();assert.equal(await button(p,'Negativ einstecken').count(),0);
  await button(p,'Spielmenü').click();await button(p,'Inventar').click();await button(p,'Kometennegativ × 1').waitFor();
  await button(p,'Zurück').click();await button(p,'Spielstände').click();await button(p,'Spielstand A · Belegt').click();await button(p,'Löschen').click();
  await p.getByText('Diesen lokalen Spielstand löschen?').waitFor();await button(p,'Löschen').click();await button(p,'Spielstand A · Leer').waitFor();
});
test('change language during dialogue keeps the logical node, choices and transaction; subsequent lines and chapters stay translated',async t=>{
  const p=await setup(t);await p.goto(url);await button(p,'Spiel starten').click();await button(p,'An der Auskunft fragen').click();
  const d=p.getByRole('dialog',{name:'Auskunft'});await button(d,'Weiter').click();await button(d,'Spielmenü').click();
  await button(p,'Sprache').click();await button(p,'English').click();
  const en=p.getByRole('dialog',{name:'Station clerk'});await en.getByText('Would you like to go to the platform?').waitFor();
  await button(en,'Please open the gate.').click();await en.getByText('The passage on the right leads to the platform.').waitFor();
  await button(en,'Continue').click();await button(p,'Go to the platform').click();await button(p,'Take the train to the workshop').click();
  await p.getByText('Your shift log now contains 1 entry.').waitFor();await button(p,'Next chapter').click();await button(p,'Inspect the prism').waitFor();
});
test('cold start fetches no later chapters, models or Studio and storage rejection leaves a playable in-memory game',async t=>{
  const p=await setup(t),requests=[];p.on('request',r=>requests.push(r.url()));
  await p.addInitScript(()=>Object.defineProperty(window,'indexedDB',{get(){throw new DOMException('Unavailable','SecurityError');}}));
  await p.goto(url);await button(p,'Spiel starten').click();await p.locator('#feedback').filter({hasText:'SAVE.UNAVAILABLE'}).waitFor();
  assert.ok(requests.filter(u=>/^https?:/.test(u)).every(u=>u.startsWith(url)));
  assert.ok(!requests.some(u=>/\/dev\/|three\.module|\.glb|definitions\/scene\/(sky|post|shop)-/.test(u)));
  await button(p,'An der Auskunft fragen').click();await button(p,'Weiter').click();await button(p,'Bitte den Durchgang öffnen.').click();await button(p,'Weiter').click();
  await button(p,'Zum Bahnsteig').click();await p.getByRole('heading',{name:'Bahnsteig'}).waitFor();
});
test('one continuous release playthrough: station → workshop → archive → dispatch → observatory, including final reload',async t=>{
  const p=await setup(t);await p.goto(url);const click=n=>button(p,n).click();
  // The actual WebGL path has dedicated coverage. This run proves the compiled campaign is finishable in 2D.
  await p.addInitScript(()=>{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...a){return t==='webgl2'?null:get.call(this,t,...a);};});
  await p.reload();await click('Spiel starten');await click('An der Auskunft fragen');await click('Weiter');await click('Bitte den Durchgang öffnen.');await click('Weiter');
  await click('Zum Bahnsteig');await click('Zug zur Signalwerkstatt nehmen');await click('Nächstes Kapitel');
  await click('Mira ansprechen');await click('Weiter');await click('Prisma untersuchen');await p.locator('.inspection-media').click();await click('Zeichen merken');
  await click('Signal bestätigen');await p.getByRole('textbox',{name:'Anzahl der Impulse'}).fill('3');await click('Eingabe prüfen');await click('Erneut versuchen');
  await p.getByRole('textbox',{name:'Anzahl der Impulse'}).fill('2');await click('Eingabe prüfen');await click('Signal senden');await click('Nächstes Kapitel');
  await click('Jona ansprechen');await click('Laufzettel annehmen');await click('Weiter');await click('Ins Nachtarchiv');await click('Fach drei öffnen');
  await click('Blaue Kapsel nehmen');await click('Zum Postschalter');await click('Abholung quittieren');await click('Nächstes Kapitel');
  await click('Rohrpost einstellen');await click('Blaue Linie · Sternwarte');await click('Kapsel abschicken');await click('Nächstes Kapitel');
  await click('Ins Fotolabor');await click('Negativ einstecken');await click('Spielmenü');await click('Inventar');await click('Kometennegativ × 1');await click('Kombinieren mit …');
  await click('Dienstmarke');await p.getByText('Diese Gegenstände passen hier nicht zusammen.').waitFor();
  await click('Leerer Diarahmen · Dia rahmen');await click('Zur Kuppel');await click('Spielmenü');await click('Inventar');await click('Gerahmtes Dia × 1');
  await click('Dia in den Projektor schieben');await click('Projektor einschalten');await p.getByText('Belohnung: Erster Abzug des Nachtbildes').waitFor();
  await click('Spielmenü');await click('Spielstände');await click('Spielstand B · Leer');await click('Speichern');await p.getByText('Spielstand gespeichert.').waitFor();
  await p.reload();await click('Spielstände');await click('Spielstand B · Belegt');await click('Laden');await p.getByText('Belohnung: Erster Abzug des Nachtbildes').waitFor();
  await p.locator('.chapter-finish').getByRole('button',{name:'Kapitel wählen'}).click();
  assert.equal(await p.getByRole('dialog',{name:'Kapitel wählen'}).getByRole('button',{name:/Abgeschlossen$/}).count(),5);
});

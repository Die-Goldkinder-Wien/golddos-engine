import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {serveFixture} from '../tools/serve-fixture.mjs';

let host,browser;
before(async()=>{host=await serveFixture(0,{sternwarte:true});browser=await ({chromium,firefox,webkit}[process.env.PW_BROWSER??'chromium']).launch();});
after(async()=>{await browser?.close();await host?.close();});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
for(const device of ['keyboard','touch'])test(`real ${device} interaction: combine a slide, approach its target and solve the projection`,async t=>{
  const c=await browser.newContext(device==='touch'?{hasTouch:true,viewport:{width:390,height:780},reducedMotion:'reduce'}:{viewport:{width:1250,height:720}});
  t.after(()=>c.close());const p=await c.newPage(),errors=[];p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
  const press=async name=>{const b=button(p,name);if(device==='touch')await b.tap();else{await b.focus();await b.press('Enter');}};
  const menu=async name=>{await press('Spielmenü');await press(name);};
  await p.goto(`${host.base}web/sternwarte.html`);await press('Spiel starten');
  await menu('Hinweise');await press('Ein Bild an die Kuppel werfen');await press('Nächster Hinweis');await p.getByText(/^Geh ins Fotolabor und nimm/).waitFor();
  await press('Zurück');await press('Zurück');await press('Fortsetzen');
  await menu('Weitere Aktionen');await press('Randnotiz entziffern');await p.getByRole('status').filter({hasText:'Marmelade'}).waitFor();
  await press('Projektor einschalten');await p.getByText('Die Lampe leuchtet, aber im Strahlengang fehlt ein Dia.').waitFor();
  await press('Ins Fotolabor');await press('Negativ einstecken');await p.getByRole('status').filter({hasText:'Das Negativ steckt'}).waitFor();
  await menu('Inventar');await press('Kometennegativ × 1');await press('Kombinieren mit …');await press('Leerer Diarahmen · Dia rahmen');
  await p.getByRole('status').filter({hasText:'Messingrahmen schnappt'}).waitFor();
  await press('Zur Kuppel');await menu('Inventar');await press('Gerahmtes Dia × 1');await press('Dia in den Projektor schieben');
  await p.getByRole('status').filter({hasText:'Das Dia rastet ein'}).waitFor();await press('Projektor einschalten');
  await p.getByText('Belohnung: Erster Abzug des Nachtbildes').waitFor();assert.deepEqual(errors,[]);
});
test('clicking the world and reopening a scene instance of the same book restores its authored page',async t=>{
  const p=await browser.newPage({viewport:{width:1400,height:720},reducedMotion:'reduce'});t.after(()=>p.close());p.setDefaultTimeout(7500);
  await p.goto(`${host.base}web/sternwarte.html`);await button(p,'Spiel starten').click();
  const canvas=p.locator('.game-hud > canvas'),r=await canvas.boundingBox(),s=r.height/420;
  const x=r.x+Math.max(0,(r.width-900*s)/2)+373*s,y=r.y+265*s;
  await p.mouse.move(x,y);await p.waitForFunction(()=>document.querySelector('.game-hud > canvas').title==='Beobachtungsbuch lesen');
  await p.mouse.click(x,y);await button(p,'Zur Skizze blättern').click();await button(p,'Buch zuklappen').click();
  await button(p,'Ins Fotolabor').click();await button(p,'Laborkopie lesen').click();await button(p,'Buch zuklappen').waitFor();
});

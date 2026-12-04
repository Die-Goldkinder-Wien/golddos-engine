import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join,extname} from 'node:path';
import {chromium,firefox,webkit} from 'playwright';
import {nightshift} from '../tools/nightshift.mjs';
import {buildRelease} from '../tools/release.mjs';
import {serveFixture} from '../tools/serve-fixture.mjs';
import {randomUUID} from 'node:crypto';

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
for(const touch of [false,true])for(const reduced of [false,true]){
  test(`title overlay (${touch?'touch':'mouse'}, ${reduced?'reduced motion, empty page':'animated'}): first press dismisses, second starts the intro`,async t=>{
    const viewport=touch?{width:390,height:780}:{width:1280,height:720};
    const p=await setup(t,{viewport,hasTouch:touch,reducedMotion:reduced?'reduce':'no-preference'});
    if(reduced)await p.route('**/definitions/game/nightshift.json',async route=>{
      const g=await (await route.fetch()).json();g.hud.menu.pages.drawer.buttons=[];await route.fulfill({json:g});
    });
    const requests=[];p.on('request',r=>{if(r.url().includes('/definitions/scene/'))requests.push(r.url());});
    await p.goto(url+(touch?'?lang=en':''));
    const home=p.locator('[data-ui=home-menu]'),burger=home.locator('[data-id=hamburger]'),start=home.locator('[data-command=start]');
    const drawer=p.locator('[data-ui=home] [data-ui=menu]'),close=button(drawer,touch?'Close':'Schließen');
    const press=loc=>touch?loc.tap():loc.click(),at=(x,y)=>touch?p.touchscreen.tap(x,y):p.mouse.click(x,y);
    await start.waitFor();
    const box=await start.boundingBox(),heading=await home.getByRole('heading').boundingBox();
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await start.evaluate(b=>{
      const card=b.closest('[data-ui=home-menu]'),screen=card.parentElement,cloud=screen.getAnimations()[0];
      window.observed={b,card,title:card.querySelector('h1'),cloud,t:cloud?.currentTime,starts:0};
      b.addEventListener('click',()=>window.observed.starts++);
    });
    await press(burger);await close.waitFor();
    await drawer.evaluate(d=>Promise.all(d.getAnimations().map(a=>a.finished)));
    const rect=await drawer.boundingBox();assert.equal(rect.x,0);assert.equal(rect.height,viewport.height);assert.ok(x>rect.x+rect.width);
    assert.equal(await drawer.evaluate(d=>d.matches(':modal')&&d.dataset.state==='open'),true);
    if(!reduced)assert.equal(await home.evaluate(async card=>{
      const animation=window.observed.cloud,at=animation.currentTime;
      await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
      return card.parentElement.getAnimations().includes(animation)&&animation.playState==='running'&&animation.currentTime>at;
    }),true,'Clouds are still moving while the modal is open');
    assert.match(await drawer.evaluate(d=>getComputedStyle(d,'::backdrop').backgroundColor),/rgba\(6, 25, 34,/);
    assert.deepEqual(await start.boundingBox(),box);assert.deepEqual(await home.locator('h1').boundingBox(),heading);
    assert.equal(await drawer.evaluate((d,{x,y})=>document.elementFromPoint(x,y)===d,{x,y}),true);
    await press(drawer.getByRole('heading'));await at(rect.x+rect.width/2,rect.y+rect.height-18);
    assert.equal(await drawer.getAttribute('data-state'),'open','Heading and empty drawer space are not the backdrop');
    if(reduced)assert.equal(await drawer.getByRole('button').count(),1);
    await close.focus();await p.keyboard.press('Tab');
    assert.equal(await drawer.evaluate(d=>document.activeElement===d.querySelector('button')),true);
    await p.keyboard.press('Shift+Tab');assert.equal(await close.evaluate(b=>b===document.activeElement),true);
    await drawer.evaluate((d,{x,y})=>new MutationObserver((changes,observer)=>{
      if(d.dataset.state==='closing')window.observed.closing=d.matches(':modal')&&document.elementFromPoint(x,y)===d;
      if(d.dataset.state==='closed')observer.disconnect();
    }).observe(d,{attributes:true,attributeFilter:['data-state']}),{x,y});
    await at(x,y);await drawer.waitFor({state:'hidden'});
    if(!reduced)assert.equal(await p.evaluate(()=>window.observed.closing),true,'The closing transition still shields Start');
    assert.deepEqual(await start.boundingBox(),box);assert.deepEqual(await home.getByRole('heading').boundingBox(),heading);
    assert.equal(await burger.evaluate(b=>b===document.activeElement&&b.getAttribute('aria-expanded')==='false'),true);
    assert.equal(await start.evaluate((b,reduced)=>{
      const v=window.observed,card=b.closest('[data-ui=home-menu]'),cloud=card.parentElement.getAnimations()[0];
      return v.starts===0&&v.b===b&&v.card===card&&v.title===card.querySelector('h1')&&
        (reduced?!cloud:cloud===v.cloud&&cloud.currentTime>v.t&&cloud.playState==='running');
    },reduced),true,'Original title, Start and cloud animation survive the whole interaction');
    assert.deepEqual(requests,[]);await at(x,y);
    await p.getByRole('status').filter({hasText:touch?'Your courier shift':'Dein Botendienst'}).waitFor();
    assert.equal(await p.evaluate(()=>window.observed.starts),1);
    assert.equal(requests.filter(u=>u.endsWith('/station-entrance.json')).length,1);
  });
}

test('title overlay: Escape and localised Close restore a nested launcher; ordinary submenus still use the card',async t=>{
  const p=await setup(t);
  await p.route('**/definitions/game/nightshift.json',async route=>{
    const g=await (await route.fetch()).json();
    g.hud.buttons.index={label:'ui.settings',page:'index'};g.hud.menu.pages.index={buttons:['hamburger']};
    g.hud.menu.pages.home.buttons=['dienstbeginn','index'];await route.fulfill({json:g});
  });
  await p.route('**/content/locales/de.json',async route=>{
    const res=await route.fetch(),table=await res.json();table['engine.menu.close']='Pult zuklappen';await route.fulfill({json:table});
  });
  await p.goto(url);const card=p.locator('[data-ui=home-menu]'),dialog=p.locator('dialog[data-ui=menu]');
  await button(card,'Einstellungen').click();assert.equal(await card.getAttribute('data-page'),'index');
  const burger=card.locator('[data-id=hamburger]');await burger.focus();await p.keyboard.press('Enter');
  assert.equal(await burger.getAttribute('aria-haspopup'),'dialog');assert.equal(await burger.getAttribute('aria-expanded'),'true');
  await button(dialog,'Kapitel wählen').click();await button(dialog,'Zurück').click();await dialog.getByRole('heading',{name:'Schichtpult'}).waitFor();
  await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  assert.equal(await burger.evaluate(b=>b===document.activeElement),true);
  await p.keyboard.press('Space');await button(dialog,'Pult zuklappen').click();await dialog.waitFor({state:'hidden'});
  assert.equal(await burger.evaluate(b=>b===document.activeElement),true);assert.equal(await card.getAttribute('data-page'),'index');
  await p.keyboard.press('Escape');await button(card,'Spiel starten').waitFor();
});
for(const device of ['keyboard','touch'])test(`content drawer (${device}): edge tab, modal animation, stable viewport and return focus`,async t=>{
  const phone=device==='touch',viewport=phone?{width:390,height:780}:{width:1280,height:720};
  const p=await setup(t,{viewport,hasTouch:phone,reducedMotion:'no-preference'});await p.goto(url+'?chapter=chapter:sky-observatory');
  const tab=p.locator('[data-ui=shortcuts] [data-id=lasche]'),menu=p.locator('[data-ui=menu]'),canvas=p.locator('[data-ui=viewport]');
  const press=async b=>{if(phone)await b.tap();else{await b.focus();await p.keyboard.press('Enter');}};
  const box=await tab.boundingBox();assert.equal(box.x,0);assert.ok(box.y>0&&box.y+box.height<viewport.height&&box.width>=44);
  assert.deepEqual(await canvas.boundingBox(),{x:0,y:0,...viewport});
  // Sample on the same native click as the state change, before a slow test host can finish the transition.
  await p.evaluate(()=>{window.travel=[];document.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if(!['lasche','weiter'].includes(b?.dataset.id))return;
    const d=document.querySelector('[data-ui=menu]'),panel=d.closest('.gd-ui');
    const a=d.getAnimations().find(a=>a.transitionProperty==='transform');
    window.travel.push({id:b.dataset.id,state:d.dataset.state,paused:panel.dataset.paused,modal:d.matches(':modal'),
      moving:!!a&&a.effect.getKeyframes().length>=2,sceneBlocked:document.elementFromPoint(innerWidth-2,innerHeight/2)!==panel.querySelector('[data-ui=viewport]')});
  });});
  await press(tab);await menu.evaluate(d=>Promise.all(d.getAnimations().map(a=>a.finished)));
  assert.deepEqual(await menu.boundingBox(),{x:0,y:0,width:phone?352:384,height:viewport.height});
  assert.deepEqual(await canvas.boundingBox(),{x:0,y:0,...viewport});
  assert.equal(await menu.evaluate(d=>getComputedStyle(d.querySelector('[data-ui=menu-items]')).gridTemplateColumns.split(' ').length),phone?2:1);
  assert.equal(await menu.locator('[data-id=marke]').count(),0);
  assert.equal(await menu.locator('[data-id=weiter]').evaluate(e=>e===document.activeElement),true);
  await press(button(menu,'Einstellungen'));await press(button(menu,'Sprache'));await p.keyboard.press('Escape');
  await menu.locator('[data-id=sprache]').waitFor();await press(button(menu,'Zurück'));
  await press(button(menu,'Fortsetzen'));await menu.waitFor({state:'hidden'});
  assert.deepEqual(await p.evaluate(()=>window.travel),['lasche','weiter'].map((id,i)=>({
    id,state:i?'closing':'open',paused:'true',modal:true,moving:true,sceneBlocked:true})));
  assert.equal(await tab.evaluate(e=>document.activeElement===e&&e.getAttribute('aria-expanded')==='false'),true);
  assert.deepEqual(await canvas.boundingBox(),{x:0,y:0,...viewport});
  await p.emulateMedia({reducedMotion:'reduce'});await press(tab);await press(button(menu,'Fortsetzen'));
  assert.deepEqual(await p.evaluate(()=>window.travel.slice(2).map(s=>[s.state,s.moving,s.paused])),[['open',false,'true'],['closed',false,'false']]);
});

test('one content CSS edit styles title and late controls, scoped conditions replace HUD buttons only on the applicable scene',async t=>{
  const p=await setup(t);
  await p.route('**/ui/theme.css',async route=>{
    const res=await route.fetch();await route.fulfill({response:res,body:(await res.text())+`
      button { letter-spacing:1px }
      [data-ui=actions] button { letter-spacing:2px }
      [data-ui=actions] [data-id=film] { letter-spacing:3px }
      [data-ui=actions] { order:10 }
      [data-page=inventory] [data-id=film] { letter-spacing:4px }`});
  });
  await p.route('**/definitions/game/nightshift.json',async route=>{
    const g=await (await route.fetch()).json(),scene={chapter:'chapter:sky-observatory',scene:'scene:sky-lab'};
    g.hud.buttons.buch={...g.hud.buttons.dienstbuch,...scene,enabledWhen:{type:'core:item',params:{slot:'film'}}};
    g.hud.shortcuts.push('buch');
    g.hud.components.title={visibleWhen:{type:'core:value',params:{scope:'global',key:'entries',value:0}}};
    g.hud.menu.pages.home.buttons=['fahrplan','dienstbeginn','ablage'];
    await route.fulfill({json:g});
  });
  await p.route('**/definitions/event/sky-collect.json',async route=>{
    const e=await (await route.fetch()).json();e.steps.push({type:'core:add',params:{scope:'global',key:'entries',amount:1}});
    await route.fulfill({json:e});
  });
  const spacing=b=>b.evaluate(e=>getComputedStyle(e).letterSpacing);
  await p.goto(url);const home=p.locator('[data-ui=home-menu]');await button(home,'Spiel starten').waitFor();
  assert.deepEqual(await home.locator('button').evaluateAll(bs=>bs.map(b=>b.dataset.id)),['fahrplan','dienstbeginn','ablage']);
  assert.equal(await spacing(button(home,'Spiel starten')),'1px');
  assert.match(await home.locator('[data-ui=menu-heading]').evaluate(e=>getComputedStyle(e,'::before').backgroundImage),/blob:/);
  assert.equal(await p.evaluate(()=>{const b=document.createElement('button');document.body.append(b);const s=getComputedStyle(b).letterSpacing;b.remove();return s;}),'normal');
  await button(home,'Kapitel wählen').click();await button(home,'V · Erstes Licht · Nicht begonnen').click();
  const shortcut=p.locator('[data-ui=shortcuts] [data-id=buch]'),world=p.locator('[data-ui=actions]');
  assert.equal(await shortcut.isHidden(),true);await button(world,'Ins Fotolabor').click();await shortcut.waitFor();
  assert.equal(await shortcut.isDisabled(),true);assert.equal(await spacing(button(world,'Zur Kuppel')),'2px');
  assert.equal(await spacing(button(world,'Negativ einstecken')),'3px');assert.equal(await world.evaluate(e=>getComputedStyle(e).order),'10');
  await button(world,'Negativ einstecken').click();await p.locator('[data-ui=scene-title]').waitFor({state:'hidden'});
  await shortcut.click();const view=p.getByRole('dialog',{name:'Dienstbuch'});
  assert.equal(await view.getAttribute('data-id'),'view:shift-journal');assert.equal(await spacing(button(view,'Buch zuklappen')),'1px');
  await button(view,'Buch zuklappen').click();await button(p,'Rucksack').click();
  assert.equal(await spacing(button(p.getByRole('dialog',{name:'Inventar'}),'Kometennegativ × 1')),'4px');
});

test('preview replaces CSS and image URLs on refresh, preserves the active scene on invalid CSS, and disposes the theme on legacy reset',async t=>{
  const host=await serveFixture(0,{campaign:true});t.after(()=>host.close());const p=await setup(t),sessionId=randomUUID();
  await p.addInitScript(()=>{window.revoked=[];const revoke=URL.revokeObjectURL.bind(URL);URL.revokeObjectURL=u=>{window.revoked.push(u);revoke(u);};});
  await p.route('**/published/skin-*/**',async route=>{
    const u=route.request().url(),revision=/\/published\/([^/]+)\//.exec(u)[1],res=await p.request.get(u.replace(revision,'nightshift-3'));
    if(u.endsWith('/manifest.json')){const m=await res.json();m.revision=revision;await route.fulfill({json:m});}
    else if(u.endsWith('/ui/theme.css'))await route.fulfill({response:res,body:revision==='skin-valid'?'.gd-ui button {letter-spacing:5px}':'.gd-ui {color #fff}'});
    else await route.fulfill({response:res});
    await res.dispose();
  });
  await p.goto(host.base+`dev/#session=${sessionId}`);await p.locator('html[data-preview=ready]').waitFor({state:'attached'});
  const send=(operation,payload)=>p.evaluate(msg=>new Promise((resolve,reject)=>{
    const chan=new BroadcastChannel(`golddos.preview.v1.${msg.sessionId}`);
    const timeout=setTimeout(()=>{chan.close();reject(Error('Preview response missing'));},7500);
    chan.onmessage=({data})=>{if(data.type==='response'&&data.requestId===msg.requestId){clearTimeout(timeout);chan.close();resolve(data);}};
    chan.postMessage(msg);
  }),{type:'request',sessionId,requestId:randomUUID(),protocolVersion:1,operation,payload});
  const change=(expectedRunningRevision,requestedRevision)=>({expectedRunningRevision,requestedRevision});
  assert.equal((await send('selectContext',{...change(null,'nightshift-3'),chapter:'chapter:sky-observatory',profile:'profile:sky-night',scene:'scene:sky-dome'})).outcome,'ok');
  await button(p,'Ins Fotolabor').click();await button(p,'Negativ einstecken').click();
  const tab=p.locator('[data-id=lasche]'),icon=()=>tab.locator('img').getAttribute('src'),old=await icon();
  assert.equal((await send('refresh',change('nightshift-3','skin-invalid'))).diagnostic.code,'HUD.CSS');
  assert.equal(await icon(),old);assert.equal(await p.evaluate(src=>window.revoked.includes(src),old),false);
  const ok=await send('refresh',change('nightshift-3','skin-valid'));assert.equal(ok.context.scene,'scene:sky-lab');assert.equal(ok.outcome,'ok');
  assert.equal(await button(p,'Negativ einstecken').count(),0);assert.equal(await tab.evaluate(e=>getComputedStyle(e).letterSpacing),'5px');
  const current=await icon();assert.notEqual(current,old);
  assert.deepEqual(await p.evaluate(src=>[window.revoked.includes(src),document.adoptedStyleSheets.length],old),[true,1]);
  assert.equal((await send('reset',change('skin-valid','nightshift-2'))).outcome,'ok');
  await button(p,'Spielmenü').click();await p.getByRole('dialog',{name:'Spiel pausiert'}).waitFor();
  assert.deepEqual(await p.evaluate(src=>[window.revoked.includes(src),document.adoptedStyleSheets.length],current),[true,0]);
});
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
  await p.getByRole('dialog',{name:'Schichtpult'}).waitFor();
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
  await p.goto(url);await button(p,'Spielmenü').click();await button(p,'Spielstände').click();await button(p,'Spielstand A · Belegt').click();await button(p,'Laden').click();
  await p.getByRole('heading',{name:'Im Fotolabor'}).waitFor();assert.equal(await button(p,'Negativ einstecken').count(),0);
  await button(p,'Spielmenü').click();await button(p.getByRole('dialog',{name:'Schichtpult'}),'Rucksack').click();await button(p,'Kometennegativ × 1').waitFor();
  await button(p,'Zurück').click();await button(p,'Spielstände').click();await button(p,'Spielstand A · Belegt').click();await button(p,'Löschen').click();
  await p.getByText('Diesen lokalen Spielstand löschen?').waitFor();await button(p,'Löschen').click();await button(p,'Spielstand A · Leer').waitFor();
});
test('change language during dialogue keeps the logical node, choices and transaction; subsequent lines and chapters stay translated',async t=>{
  const p=await setup(t);await p.goto(url);await button(p,'Spiel starten').click();await button(p,'An der Auskunft fragen').click();
  const d=p.getByRole('dialog',{name:'Auskunft'});await button(d,'Weiter').click();
  assert.equal(await button(d,'Bitte den Durchgang öffnen.').evaluate(b=>getComputedStyle(b).borderRadius),'24px');
  const old=await p.locator('[data-id=lasche] img').getAttribute('src');await button(d,'Spielmenü').click();
  await button(p,'Einstellungen').click();await button(p,'Sprache').click();await button(p,'English').click();
  const en=p.getByRole('dialog',{name:'Station clerk'});await en.getByText('Would you like to go to the platform?').waitFor();
  assert.notEqual(await p.locator('[data-id=lasche] img').getAttribute('src'),old);
  assert.equal(await p.evaluate(()=>document.adoptedStyleSheets.length),1);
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
  await click('Zum Bahnsteig');await click('Zug zur Signalwerkstatt nehmen');await click('Spielmenü');await click('Dienstmarke zeigen');
  await p.getByRole('status').getByText(/Stationsstempel/).waitFor();await click('Nächstes Kapitel');
  await click('Mira ansprechen');await click('Weiter');await click('Prisma untersuchen');await p.locator('.inspection-media').click();await click('Zeichen merken');
  await click('Signal bestätigen');const field=p.getByRole('textbox',{name:'Anzahl der Impulse'});
  assert.equal(await field.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 241, 206)');
  await field.fill('3');await click('Eingabe prüfen');await click('Erneut versuchen');
  await p.getByRole('textbox',{name:'Anzahl der Impulse'}).fill('2');await click('Eingabe prüfen');await click('Signal senden');await click('Nächstes Kapitel');
  await click('Jona ansprechen');await click('Laufzettel annehmen');await click('Weiter');await click('Ins Nachtarchiv');await click('Fach drei öffnen');
  await click('Blaue Kapsel nehmen');await click('Zum Postschalter');await click('Abholung quittieren');await click('Nächstes Kapitel');
  await click('Rohrpost einstellen');await click('Blaue Linie · Sternwarte');await click('Kapsel abschicken');await click('Nächstes Kapitel');
  await click('Ins Fotolabor');await click('Negativ einstecken');await click('Rucksack');await click('Kometennegativ × 1');await click('Kombinieren mit …');
  await click('Dienstmarke');await p.getByText('Diese Gegenstände passen hier nicht zusammen.').waitFor();
  await click('Leerer Diarahmen · Dia rahmen');await click('Zur Kuppel');await click('Rucksack');await click('Gerahmtes Dia × 1');
  await click('Dia in den Projektor schieben');await click('Projektor einschalten');await p.getByText('Belohnung: Erster Abzug des Nachtbildes').waitFor();
  await click('Spielmenü');await click('Spielstände');await click('Spielstand B · Leer');await click('Speichern');await p.getByText('Spielstand gespeichert.').waitFor();
  await p.reload();await click('Spielmenü');await click('Spielstände');await click('Spielstand B · Belegt');await click('Laden');await p.getByText('Belohnung: Erster Abzug des Nachtbildes').waitFor();
  await p.locator('.chapter-finish').getByRole('button',{name:'Kapitel wählen'}).click();
  assert.equal(await p.getByRole('dialog',{name:'Kapitel wählen'}).getByRole('button',{name:/Abgeschlossen$/}).count(),5);
});

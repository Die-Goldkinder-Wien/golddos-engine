import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, firefox, webkit } from 'playwright';
import { serveFixture } from '../tools/serve-fixture.mjs';

const family = process.env.PW_BROWSER ?? 'chromium', viewport = {width:532,height:900};
let host, browser;
before(async()=>{ host=await serveFixture(0,{adventure:true}); browser=await ({chromium,firefox,webkit}[family]).launch(); });
after(async()=>{await browser?.close(); await host?.close();});
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const rgb=(canvas,x,y)=>canvas.evaluate((c,[x,y])=>[...c.getContext('2d').getImageData(x,y,1,1).data].slice(0,3),[x,y]);
async function open(t,opts={}) {
  const ctx=await browser.newContext({viewport,...opts}); t.after(()=>ctx.close());
  const page=await ctx.newPage(), errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  t.after(()=>assert.deepEqual(errors,[]));
  await page.goto(`${host.base}web/adventure.html`);
  await button(page,'Spiel starten').click();
  await page.getByRole('heading',{name:'Wartehalle'}).waitFor();
  return page;
}

test('real scene: parallax pan, camera before dialogue, conditional choice, visible gate before transition',async t=>{
  const page=await open(t), canvas=page.locator('canvas'), box=await canvas.boundingBox();
  const s=box.height/500;
  const talk=button(page,'An der Auskunft fragen'), gate=button(page,'Zum Bahnsteig');
  assert.equal(await gate.isDisabled(),true);
  assert.ok((await talk.boundingBox()).y < box.y,'Content placed controls above the viewport');
  assert.equal(await page.locator('.game-hud').evaluate(p=>getComputedStyle(p).backgroundColor),'rgb(38, 53, 74)');
  assert.deepEqual(await rgb(canvas,280*s,125*s),[112,214,177]);
  await page.mouse.move(box.x+box.width-10,box.y+270*s);await page.mouse.down();
  await page.mouse.move(box.x+box.width-10-200*s,box.y+270*s,{steps:5});await page.mouse.up();
  assert.deepEqual(await rgb(canvas,230*s,125*s),[112,214,177],'far layer moved 50 units');
  assert.deepEqual(await rgb(canvas,80*s,185*s),[112,214,177],'near layer moved 200 units');
  assert.equal(await page.getByRole('dialog').count(),0);
  // Sample the painted scene at the first possible dialogue presentation, not after a delay.
  await page.evaluate(()=>{
    const dialog=document.querySelector('dialog'), canvas=document.querySelector('canvas');
    const observer=new MutationObserver(()=>{
      if(!dialog.open)return;
      window.firstDialoguePixel=[...canvas.getContext('2d').getImageData(canvas.width/2,255*canvas.height/500,1,1).data].slice(0,3);observer.disconnect();
    });
    observer.observe(dialog,{attributes:true,attributeFilter:['open']});
  });
  await talk.focus();await page.keyboard.press('Enter');
  const panel=page.getByRole('dialog',{name:'Auskunft'});await panel.waitFor();
  assert.deepEqual(await page.evaluate(()=>window.firstDialoguePixel),[243,188,97],'desk visible before its first line');
  await page.keyboard.press('Enter'); await panel.getByText('Möchten Sie zum Bahnsteig?').waitFor();
  assert.equal(await button(panel,'Ich bleibe hier.').isVisible(),true);
  await button(panel,'Bitte den Durchgang öffnen.').click();
  await panel.getByText('Der Durchgang rechts führt zum Bahnsteig.').waitFor();
  await button(panel,'Weiter').click();
  await page.getByRole('status').getByText('Der Durchgang ist jetzt offen.').waitFor();
  assert.equal(await gate.isEnabled(),true);
  // The target scene cannot load until focus has drawn its destination and signalled completion.
  const requested=Promise.withResolvers(), resume=Promise.withResolvers();
  await page.route('**/platform.json',async route=>{requested.resolve();await resume.promise;await route.continue();});
  try {
    await gate.click();await requested.promise;
    const b=await canvas.boundingBox(), scale=b.height/500;
    const left=Math.min(1060-b.width/(2*scale),1200-b.width/scale);
    assert.deepEqual(await rgb(canvas,(1045-left)*scale,240*scale),[72,138,131],'gate in viewport before transition begins');
  } finally { resume.resolve(); }
  await page.getByRole('heading',{name:'Bahnsteig'}).waitFor();
  await button(page,'Zurück zur Halle').click();await talk.click();await button(panel,'Weiter').click();
  assert.equal(await button(panel,'Wo ist der offene Durchgang?').isVisible(),true);
  assert.equal(await button(panel,'Bitte den Durchgang öffnen.').count(),0);
  await page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
  assert.equal(await gate.isEnabled(),true);
});

test('emulated touch: pan or focus, tap the transformed world target, decline and cancel',async t=>{
  const page=await open(t,{hasTouch:true,reducedMotion:'reduce'}), canvas=page.locator('canvas'), box=await canvas.boundingBox();
  const s=box.height/500;
  const tap=(x,y)=>page.touchscreen.tap(box.x+x,box.y+y);
  const panel=page.getByRole('dialog',{name:'Auskunft'});
  if(family==='chromium') {
    const cdp=await page.context().newCDPSession(page);
    for(let i=0;i<3;i++){
      for(const [type,delta] of [['touchStart',0],['touchMove',100],['touchMove',200],['touchEnd',null]]){
        await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:delta===null?[]:[{x:box.x+box.width-12-delta*s,y:box.y+270*s}]});
      }
    }
    assert.equal(await panel.count(),0,'swipe never fired the target');
    assert.deepEqual(await rgb(canvas,220*s,255*s),[243,188,97]);await tap(220*s,270*s);
  } else {
    await button(page,'An der Auskunft fragen').tap();await button(panel,'Gespräch abbrechen').tap();
    await tap(box.width/2,270*s);
  }
  await button(panel,'Weiter').tap();await button(panel,'Ich bleibe hier.').tap();
  await panel.getByText('Sie können jederzeit wiederkommen.').waitFor();await button(panel,'Weiter').tap();
  assert.equal(await button(page,'Zum Bahnsteig').isDisabled(),true);
  await tap(box.width/2,270*s);await button(panel,'Gespräch abbrechen').tap();
  assert.equal(await button(page,'An der Auskunft fragen').isEnabled(),true);
});

test('Studio v1 opens the M1 package in a separate tab and resets an active dialogue',async t=>{
  const ctx=await browser.newContext({viewport});t.after(()=>ctx.close());
  const studio=await ctx.newPage();await studio.goto(host.base);const sessionId=randomUUID();
  const [preview]=await Promise.all([studio.waitForEvent('popup'),studio.evaluate(url=>!!open(url,'_blank'),`${host.base}dev/#session=${sessionId}`)]);
  await preview.locator('html[data-preview=ready]').waitFor({state:'attached'});
  const send=(operation,payload={})=>studio.evaluate(msg=>new Promise((resolve,reject)=>{
    const bc=new BroadcastChannel(`golddos.preview.v1.${msg.sessionId}`);
    const timer=setTimeout(()=>{bc.close();reject(Error('Missing Engine reply'));},5000);
    bc.onmessage=({data})=>{if(data.requestId===msg.requestId){clearTimeout(timer);bc.close();resolve(data);}};
    bc.postMessage(msg);
  }),{sessionId,type:'request',protocolVersion:1,requestId:randomUUID(),operation,payload});
  const hello=await send('hello');assert.equal(hello.schemaSet,'1.1.0');
  assert.ok(hello.schemaSets.includes('1.0.0'));assert.ok(hello.capabilities.some(c=>c.id==='core:dialogue'));
  const sel=await send('selectContext',{chapter:'chapter:passage',profile:'profile:arrival',requestedRevision:'station-1',expectedRunningRevision:null});
  assert.equal(sel.runningRevision,'station-1');
  await button(preview,'An der Auskunft fragen').click();await preview.getByRole('dialog').waitFor();
  assert.equal((await send('inspect')).inspection.dialogue.node,'hello');
  const reply=await send('reset',{requestedRevision:'station-1',expectedRunningRevision:'station-1'});
  assert.equal(reply.outcome,'ok');assert.equal(reply.runningRevision,'station-1');
  assert.equal(await preview.getByRole('dialog').count(),0);
  assert.equal((await send('inspect')).inspection.state.sequence,0);
});

test('pause a choice, rotate, resume the same dialogue, then restart explicitly',async t=>{
  const page=await open(t,{hasTouch:true,viewport:{width:1366,height:768}});
  const canvas=page.locator('canvas'), talk=button(page,'An der Auskunft fragen'), gate=button(page,'Zum Bahnsteig');
  const full=await canvas.boundingBox();
  assert.equal(Math.round(full.width),1366);assert.ok(full.height>620,'scene occupies the usable browser area');
  await talk.click();
  const line=page.getByRole('dialog',{name:'Auskunft'});await button(line,'Weiter').click();
  await button(line,'Spielmenü').click();
  const pause=page.getByRole('dialog',{name:'Spiel pausiert'});await pause.waitFor();
  await page.setViewportSize({width:390,height:844});
  const portrait=await canvas.boundingBox();assert.equal(Math.round(portrait.width),390);assert.ok(portrait.height>600);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
  await button(pause,'Fortsetzen').tap();
  await line.getByText('Möchten Sie zum Bahnsteig?').waitFor();
  await button(line,'Bitte den Durchgang öffnen.').tap();await button(line,'Weiter').tap();
  assert.equal(await gate.isEnabled(),true);
  await page.keyboard.press('p');await button(pause,'Kapitel neu starten').tap();
  await button(page.getByRole('dialog',{name:'Kapitel neu starten'}),'Zurück').tap();
  await button(pause,'Fortsetzen').tap();assert.equal(await gate.isEnabled(),true);
  await page.keyboard.press('Escape');await button(pause,'Kapitel neu starten').tap();
  await button(page.getByRole('dialog',{name:'Kapitel neu starten'}),'Neu beginnen').tap();
  await talk.waitFor();assert.equal(await gate.isDisabled(),true);
});

test('1.2 HUD: localised titles, restricted chapter picker, responsive actions menu and direct entry',async t=>{
  const ctx=await browser.newContext({viewport:{width:1180,height:800}});t.after(()=>ctx.close());
  const page=await ctx.newPage(), base=`${host.base}web/content-test/adventure/`;
  // Disposable package changes; the published M0 and M1 fixtures remain valid.
  const modify=(name,edit)=>page.route(`${base}${name}`,async route=>{
    const r=await route.fetch(), data=await r.json();edit(data);await route.fulfill({json:data});
  });
  await modify('manifest.json',m=>{m.schemaSet='1.2.0';m.requires.minMinor=2;m.definitions['chapter:locked']='locked.json';});
  await modify('game.json',g=>{g.title='game.title';g.chapters.push('chapter:locked');g.hud.menu={icon:'☰',items:['restart','chapters']};
    g.hud.compactLayout={controls:'menu',title:'hidden',menuSide:'start'};});
  await modify('chapter.json',c=>{c.title='chapter.title';});
  await modify('de.json',s=>Object.assign(s,{'game.title':'Die Station','chapter.title':'Ankunft','engine.menu.start':'Reise beginnen'}));
  await page.route(`${base}locked.json`,async route=>{
    const c=await (await page.request.get(`${base}chapter.json`)).json();
    await route.fulfill({json:{...c,id:'locked',title:'scene.platform',playerAccessible:false}});
  });
  await page.goto(`${host.base}web/adventure.html`);
  await page.getByRole('heading',{name:'Die Station'}).waitFor();
  assert.equal(await page.locator('canvas').count(),0);
  await button(page,'Kapitel wählen').click();assert.equal(await button(page,'Bahnsteig').isDisabled(),true);
  await button(page,'Ankunft').click();await page.getByRole('heading',{name:'Wartehalle'}).waitFor();
  await page.setViewportSize({width:390,height:780});
  await page.locator('nav').waitFor({state:'hidden'});
  await button(page,'Spielmenü').click();await button(page,'Aktionen').click();
  await button(page,'An der Auskunft fragen').click();await page.getByRole('dialog',{name:'Auskunft'}).waitFor();
  await page.goto(`${host.base}web/adventure.html?chapter=chapter%3Alocked`);
  await page.getByRole('alert').getByText(/ENTRY\./).waitFor();
  await page.goto(`${host.base}web/adventure.html?chapter=chapter%3Apassage`);
  await page.locator('canvas').waitFor();assert.equal(await page.getByRole('button',{name:'Reise beginnen'}).count(),0);
});

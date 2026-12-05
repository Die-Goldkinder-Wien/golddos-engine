import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium,firefox,webkit} from 'playwright';
import {testHost} from './support/host.js';

let host,browser,url;
const button=(p,name)=>p.getByRole('button',{name,exact:true});
before(async()=>{
  host=await testHost();url=host.base+'web/';
  browser=await ({chromium,firefox,webkit}[process.env.PW_BROWSER??'chromium']).launch();
});
after(async()=>{await browser?.close();await host?.close();});
async function setup(t,opts={}){
  const c=await browser.newContext(opts);t.after(()=>c.close());const p=await c.newPage(),errors=[];
  p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
  return p;
}
test('production reports an absent Content Project and starts when it is supplied',async t=>{
  const p=await setup(t),requests=[];p.on('request',r=>requests.push(r.url()));
  await p.route(url+'content/**',route=>route.fulfill({status:404,body:'Not found'}));
  await p.goto(url);await p.getByRole('alert').getByText(/LOAD\.UNAVAILABLE/).waitFor();
  assert.deepEqual(requests.filter(u=>u.endsWith('/manifest.json')),[url+'content/manifest.json']);
  assert.equal(await p.locator('canvas').count(),0);
  await p.unroute(url+'content/**');await p.reload();await button(p,'Start game').click();
  await p.getByRole('heading',{name:'Scene A'}).waitFor();
});
for(const touch of [false,true])for(const reduced of [false,true])
test(`title overlay consumes the first ${touch?'tap':'click'} on Start (${reduced?'reduced motion':'animated'})`,async t=>{
  const viewport=touch?{width:390,height:780}:{width:1280,height:720};
  const p=await setup(t,{viewport,hasTouch:touch,reducedMotion:reduced?'reduce':'no-preference'}),scenes=[];
  p.on('request',r=>{if(r.url().includes('/content/scenes/'))scenes.push(r.url());});
  await p.goto(url);const home=p.locator('[data-ui=home-menu]'),start=home.locator('[data-command=start]'),open=button(home,'Menu');
  const dialog=p.locator('[data-ui=home] dialog'),press=el=>touch?el.tap():el.click(),at=(x,y)=>touch?p.touchscreen.tap(x,y):p.mouse.click(x,y);
  await start.waitFor();const bounds=await start.boundingBox(),x=bounds.x+bounds.width/2,y=bounds.y+bounds.height/2;
  await start.evaluate(b=>{window.original={start:b,motion:b.closest('.gd-ui').getAnimations()[0],clicks:0};
    b.addEventListener('click',()=>window.original.clicks++);});
  await press(open);const close=button(dialog,'Close');await close.waitFor();await dialog.evaluate(d=>Promise.all(d.getAnimations().map(a=>a.finished)));
  assert.equal(await dialog.evaluate((d,{x,y})=>d.matches(':modal')&&document.elementFromPoint(x,y)===d,{x,y}),true);
  await press(dialog.getByRole('heading'));await close.focus();await p.keyboard.press('Tab');await p.keyboard.press('Shift+Tab');
  assert.equal(await close.evaluate(b=>document.activeElement===b),true);
  if(!reduced)assert.equal(await home.evaluate(async el=>{
    const a=window.original.motion,time=a.currentTime;await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
    return el.parentElement.getAnimations()[0]===a&&a.currentTime>time;
  }),true);
  await at(x,y);await dialog.waitFor({state:'hidden'});
  assert.equal(await open.evaluate(b=>b===document.activeElement&&b.getAttribute('aria-expanded')==='false'),true);
  assert.equal(await start.evaluate(b=>b===window.original.start&&window.original.clicks===0),true);
  assert.deepEqual(await start.boundingBox(),bounds);assert.deepEqual(scenes,[]);
  await at(x,y);await p.getByRole('heading',{name:'Scene A'}).waitFor();
  assert.equal(await p.evaluate(()=>window.original.clicks),1);assert.deepEqual(scenes,[url+'content/scenes/a.json']);
});
test('localised Close and Escape restore focus to the launcher',async t=>{
  const p=await setup(t,{reducedMotion:'reduce'});
  await p.route(url+'content/locales/en.json',async r=>{const strings=await (await r.fetch()).json();
    strings['engine.menu.close']='Dismiss panel';await r.fulfill({json:strings});});
  await p.goto(url);const open=button(p,'Menu');await open.focus();await p.keyboard.press('Enter');
  const d=p.getByRole('dialog',{name:'Menu'});await button(d,'Dismiss panel').click();await d.waitFor({state:'hidden'});
  assert.equal(await open.evaluate(b=>b===document.activeElement),true);
  await p.keyboard.press('Space');await d.waitFor();await p.keyboard.press('Escape');await d.waitFor({state:'hidden'});
  assert.equal(await open.evaluate(b=>b===document.activeElement),true);
});
test('overlay preserves canvas geometry, actual picking and committed gating across a scene change',async t=>{
  const viewport={width:500,height:500},p=await setup(t,{viewport,reducedMotion:'reduce'});
  await p.goto(url+'?chapter=chapter:one');const canvas=p.locator('[data-ui=viewport]'),exit=button(p,'Go to B');
  await exit.waitFor();assert.equal(await exit.isDisabled(),true);
  await p.mouse.move(400,270);await p.mouse.down();await p.mouse.move(200,270,{steps:5});await p.mouse.up();
  assert.deepEqual(await canvas.evaluate(c=>[...c.getContext('2d').getImageData(400,270,1,1).data]),[243,188,97,255]);
  await p.mouse.click(400,270);await exit.focus();await p.keyboard.press('Enter');await p.getByRole('heading',{name:'Scene B'}).waitFor();
  assert.deepEqual(await canvas.boundingBox(),{x:0,y:0,...viewport});
  await button(p,'Return to A').click();assert.equal(await exit.isEnabled(),true);
});
test('paired preview refreshes text, rejects bad references and keeps state separate from production',async t=>{
  const p=await setup(t),sessionId=randomUUID();await p.goto(url);
  const preview=await p.context().newPage();await preview.goto(`${host.base}dev/#session=${sessionId}`);
  await preview.locator('html[data-preview=ready]').waitFor({state:'attached'});
  const send=(operation,payload={})=>p.evaluate(msg=>new Promise((resolve,reject)=>{
    const chan=new BroadcastChannel(`golddos.preview.v1.${msg.sessionId}`);
    const timer=setTimeout(()=>{chan.close();reject(Error('Missing preview response'));},7500);
    chan.onmessage=({data})=>{if(data.type==='response'&&data.requestId===msg.requestId){clearTimeout(timer);chan.close();resolve(data);}};
    chan.postMessage(msg);
  }),{type:'request',sessionId,requestId:randomUUID(),protocolVersion:1,operation,payload});
  const change=(expectedRunningRevision,requestedRevision)=>({expectedRunningRevision,requestedRevision});
  assert.equal((await send('hello')).schemaSet,'1.9.0');
  assert.equal((await send('selectContext',{...change(null,'r1'),chapter:'chapter:one',scene:'scene:a',profile:'profile:fresh'})).outcome,'ok');
  await button(preview,'Activate').click();assert.equal((await send('refresh',change('r1','r2'))).outcome,'ok');
  await button(preview,'Revised label').waitFor();
  const bad=await send('refresh',change('r2','r3'));assert.equal(bad.runningRevision,'r2');assert.equal(bad.diagnostic.code,'REF.MISSING');
  assert.equal(await button(preview,'Go to B').isEnabled(),true);
  await button(p,'Start game').click();assert.equal(await button(p,'Go to B').isDisabled(),true);
});

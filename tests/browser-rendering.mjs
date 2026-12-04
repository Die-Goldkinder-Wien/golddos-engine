import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium,firefox,webkit} from 'playwright';
import {serveFixture} from '../tools/serve-fixture.mjs';

const family=process.env.PW_BROWSER??'chromium';
let host,browser;
before(async()=>{
  host=await serveFixture(0,{workshop:true});
  browser=await ({chromium,firefox,webkit}[family]).launch(family==='chromium'?{args:['--enable-unsafe-swiftshader']}:{});
});
after(async()=>{await browser?.close();await host?.close();});
const button=(p,name)=>p.getByRole('button',{name,exact:true});
async function setup(t, options={}) {
  const ctx=await browser.newContext({viewport:{width:1366,height:720},...options});
  t.after(()=>ctx.close());
  const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));t.after(()=>assert.deepEqual(errors,[]));
  return p;
}
async function start(p){
  await p.goto(`${host.base}web/rendering.html`);await button(p,'Spiel starten').click();
  await p.getByRole('heading',{name:'Am Werktisch'}).waitFor();
}

test('real sprite atlas, articulated gesture, parallel lamp/sound cue, speaking state and pause',async t=>{
  const p=await setup(t);
  // Observe actual draws and media events; forward every call to its real browser implementation.
  await p.addInitScript(()=>{
    const log=window.presentationLog={arms:0,mouth:0,pulse:0,audio:0,ended:0,denied:0};
    const draw=CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage=function(...args){
      const [image,x]=args;
      if(image instanceof HTMLImageElement){
        if(image.naturalWidth===47)log.arms++;
        if(image.naturalWidth===192&&x===128)log.mouth++;
        if(image.naturalWidth===120&&x===80)log.pulse++;
      }
      return draw.apply(this,args);
    };
    const play=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(...args){
      log.audio++;this.addEventListener('ended',()=>log.ended++,{once:true});
      const result=play.apply(this,args);result.catch(()=>log.denied++);return result;
    };
  });
  await start(p);await button(p,'Mira ansprechen').click();
  await p.waitForFunction(()=>window.presentationLog.arms>0);
  const line=p.getByRole('dialog',{name:'Mira'});await line.waitFor();
  await p.waitForFunction(()=>window.presentationLog.mouth>0);
  const log=await p.evaluate(()=>window.presentationLog);
  assert.ok(log.arms>0&&log.pulse>0&&log.audio>0);assert.ok(log.ended>0||log.denied>0,'audio outcome precedes the dialogue');
  await button(line,'Spielmenü').click();
  const pause=p.getByRole('dialog',{name:'Spiel pausiert'});await pause.waitFor();
  const during=await p.evaluate(async()=>{
    const next=()=>new Promise(requestAnimationFrame);await next();
    const canvas=document.querySelector('.game-hud > canvas'), a=canvas.toDataURL();for(let i=0;i<5;i++)await next();
    return canvas.toDataURL()===a;
  });
  assert.equal(during,true);await button(pause,'Fortsetzen').click();await button(line,'Weiter').click();
});

function glProbe(disable) {
  const original=HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext=function(type,...args) {
    if(type==='webgl2'&&disable)return null;
    const answer=original.call(this,type,...args);
    if(type==='webgl2')window.testGL=answer;return answer;
  };
}
async function inspectViaCanvas(p) {
  const c=p.locator('.game-hud > canvas'), b=await c.boundingBox(),s=b.height/450;
  const pad=Math.max(0,(b.width-900*s)/2);
  await p.mouse.click(b.x+pad+585*s,b.y+245*s);
  const view=p.getByRole('dialog',{name:'Das Prisma'});await view.waitFor();return view;
}
const capture=c=>c.evaluate(el=>el.toDataURL());
async function mark(view,p) {
  await button(view,'Markierung ansehen').click();
  await view.getByText('Zwei goldene Striche:',{exact:false}).waitFor();await button(view,'Zeichen merken').click();
  const finish=button(p,'Signal bestätigen');assert.equal(await finish.isEnabled(),true);
  await finish.click();
  const consoleView=p.getByRole('dialog',{name:'Signalpult'});
  await button(consoleView,'Anleitung lesen').click();
  await button(p.getByRole('dialog',{name:'Kurzanleitung'}),'Ansicht schließen').click();
  await button(consoleView,'Ein Impuls').click();await button(consoleView,'Erneut versuchen').click();
  await button(consoleView,'Zwei Impulse').click();await button(consoleView,'Signal senden').click();
  await p.getByText('Das Signal leuchtet. Kapitel abgeschlossen.',{exact:true}).waitFor();
}
test('embedded Three.js model uses the world hit region; rotation, zoom and live context loss preserve the clue',async t=>{
  const p=await setup(t,{reducedMotion:'reduce'});await p.addInitScript(glProbe,false);await start(p);
  const mode=await p.locator('.game-hud').getAttribute('data-render-mode');
  if(mode==='unsupported'&&!await p.evaluate(()=>window.testGL)){t.skip('Browser environment has no WebGL2; separate 2D gameplay check still runs');return;}
  assert.equal(mode,'full');
  const view=await inspectViaCanvas(p), c=view.locator('.inspection-media');
  assert.equal(await c.getAttribute('data-mode'),'3d');
  const original=await capture(c);
  await button(view,'Rechts drehen').focus();await p.keyboard.press('Enter');assert.notEqual(await capture(c),original);
  const turned=await capture(c);await button(view,'Vergrößern').click();assert.notEqual(await capture(c),turned);
  const canLose=await p.evaluate(()=>{const ext=window.testGL.getExtension('WEBGL_lose_context');if(ext)ext.loseContext();return !!ext;});
  assert.equal(canLose,true,'reference browser must support the context-loss probe');
  await p.waitForFunction(()=>document.querySelector('.inspection-media')?.dataset.mode==='2d');
  assert.equal(await p.locator('.game-hud').getAttribute('data-render-mode'),'lost');
  await view.getByText(/3D-Kontext verloren/).waitFor();
  await mark(view,p);
});
test('no WebGL: touch player inspects both faces, cancels cleanly and reaches the same completion',async t=>{
  const p=await setup(t,{viewport:{width:390,height:780},hasTouch:true,reducedMotion:'reduce'});
  const vendor=[];p.on('request',r=>{if(r.url().includes('/vendor/three-'))vendor.push(r.url());});
  await p.addInitScript(glProbe,true);await start(p);
  assert.equal(await p.locator('.game-hud').getAttribute('data-render-mode'),'unsupported');
  await button(p,'Prisma untersuchen').tap();
  const view=p.getByRole('dialog',{name:'Das Prisma'});await view.waitFor();
  const c=view.locator('.inspection-media');assert.equal(await c.getAttribute('data-mode'),'2d');
  const img=await capture(c);await button(view,'Vergrößern').tap();assert.notEqual(await capture(c),img);
  await button(view,'Abbrechen').tap();assert.equal(await button(p,'Signal bestätigen').isDisabled(),true);
  await button(p,'Prisma untersuchen').tap();await mark(view,p);assert.deepEqual(vendor,[]);
});
test('paired preview reports the actual renderer, inspects the open page and resets without an orphaned modal',async t=>{
  const p=await setup(t), studio=await p.context().newPage(),sessionId=randomUUID();
  await studio.goto(host.base);await p.goto(`${host.base}dev/#session=${sessionId}`);
  await p.locator('[data-preview=ready]').waitFor({state:'attached'});
  const send=(operation,payload={})=>studio.evaluate(msg=>new Promise((resolve,reject)=>{
    const bc=new BroadcastChannel(`golddos.preview.v1.${msg.sessionId}`);
    const timer=setTimeout(()=>{bc.close();reject(Error('Missing preview reply'));},8000);
    bc.onmessage=({data})=>{if(data.requestId!==msg.requestId)return;clearTimeout(timer);bc.close();resolve(data);};
    bc.postMessage(msg);
  }),{type:'request',protocolVersion:1,sessionId,requestId:randomUUID(),operation,payload});
  assert.equal((await send('hello')).schemaSet,'1.3.0');
  const saved={expectedRunningRevision:null,requestedRevision:'workshop-1',chapter:'chapter:light',profile:'profile:arrival'};
  assert.equal((await send('selectContext',saved)).outcome,'ok');
  await button(p,'Prisma untersuchen').click();await p.getByRole('dialog',{name:'Das Prisma'}).waitFor();
  const inspection=(await send('inspect')).inspection;assert.equal(inspection.view.page,'front');assert.equal(inspection.suspended,true);
  assert.ok(['full','unsupported','failed'].includes(inspection.rendering));
  assert.equal((await send('reset',{expectedRunningRevision:'workshop-1',requestedRevision:'workshop-1'})).outcome,'ok');
  assert.equal(await p.getByRole('dialog').count(),0);
  assert.equal((await send('inspect')).inspection.view,null);assert.equal(await button(p,'Signal bestätigen').isDisabled(),true);
});

// Real Engine lifecycle/animation sample. No analytics, uploads, credentials or shipped debug globals.
import {cpus,platform,arch} from 'node:os';
import {chromium,firefox,webkit} from 'playwright';
import {serveFixture} from './serve-fixture.mjs';
const family=process.env.PW_BROWSER??'chromium',compact=process.argv.includes('--compact');
const host=await serveFixture(0,{campaign:true});
let browser;
try{
  browser=await ({chromium,firefox,webkit}[family]).launch(family==='chromium'?{args:['--enable-unsafe-swiftshader']}:{});
  const viewport=compact?{width:390,height:780}:{width:1366,height:768};
  const page=await browser.newPage({viewport,hasTouch:compact});
  await page.goto(host.base);
  const result=await page.evaluate(async base=>{
    const [{createEngine},{createPresentation}]=await Promise.all([import(base+'web/engine/runtime.js'),import(base+'web/engine/render.js')]);
    const css=document.createElement('link');css.rel='stylesheet';css.href=base+'web/engine/style.css';
    await new Promise((ok,fail)=>{css.onload=ok;css.onerror=fail;document.head.append(css);});
    const game=document.createElement('main'),feedback=document.createElement('p');game.id='game';feedback.id='feedback';document.body.replaceChildren(game,feedback);
    const config=await (await fetch(base+'dev/config.json')).json();
    const e=createEngine({mode:'development',presentation:createPresentation(game,feedback)}), root=base+`dev/published/${config.defaultRevision}/`;
    const before=performance.now();await e.enter(root,{chapter:'chapter:shop-light'});const startup=performance.now()-before;
    await new Promise(ok=>{const t=performance.now();function frame(n){if(n-t>=2300)ok();else requestAnimationFrame(frame);}requestAnimationFrame(frame);});
    const animated=e.inspect();await e.enter(root,{chapter:'chapter:sky-observatory'});
    await new Promise(requestAnimationFrame);const visits=[];
    for(let i=0;i<8;i++){await e.interact('lab');visits.push(e.inspect().metrics.transitionMs);await e.interact('dome');visits.push(e.inspect().metrics.transitionMs);}
    const final=e.inspect();
    return {userAgent:navigator.userAgent,coldChapterMs:startup,renderMode:animated.rendering,animated:animated.metrics,
      transitions:visits.length,maxTransitionMs:Math.max(...visits),final:final.metrics,activeCanvases:game.querySelectorAll('canvas').length,diagnostics:final.diagnostics};
  },host.base);
  console.log(JSON.stringify({profile:compact?'emulated touch viewport':'desktop headless',family,browser:browser.version(),
    platform:platform()+'/'+arch(),cpu:cpus()[0]?.model,viewport,...result},null,2));
}finally{await browser?.close();await host.close();}

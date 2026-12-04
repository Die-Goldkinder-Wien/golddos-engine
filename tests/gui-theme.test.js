import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileContracts} from '../web/contracts/validate.js';
import {compileTheme} from '../web/engine/theme-css.js';
import {openPackage,validatePackage} from '../web/engine/content.js';
import {createEngine} from '../web/engine/runtime.js';
import {nightshift} from '../tools/nightshift.mjs';
import {edit} from '../tools/fixture-revisions.mjs';
import {root,io,code} from './helpers.js';

async function contract(v){return compileContracts(...await Promise.all(['schema','catalogue'].map(async name=>
  JSON.parse(await readFile(new URL(`../web/contracts/${v}/${name}.json`,import.meta.url))))));}
const v18=await contract('1.8.0'),source=await nightshift('nightshift-3'),game='definitions/game/nightshift.json';
const options=(files,requests)=>({...io(files,requests),contracts:v18});
const loc={file:'ui/test.css',ref:'game:test',pointer:'/hud/stylesheet'};
const tick=()=>new Promise(setImmediate);
test('1.9 opts individual submenus into overlays; ordinary pages remain valid and 1.8 retains its contract',async()=>{
  const v19=await contract('1.9.0'),files=await nightshift('nightshift-4');
  const pkg=await openPackage(root,{...io(files),contracts:v19}),g=structuredClone(pkg.game);
  g.hud.menu.pages.drawer.buttons=[]; // The Engine supplies Close; no dummy action required.
  v19.check('game',g);
  v19.check('game',JSON.parse(source.get(game)));
  const old=JSON.parse(source.get(game));old.hud.menu.pages.pult.presentation='overlay';
  assert.throws(()=>v18.check('game',old),code('SCHEMA.INVALID'));
  for(const [id,value,err] of [['drawer','popup','SCHEMA.INVALID'],['home','overlay','HUD.PAGE'],['pause','overlay','HUD.PAGE']]){
    const invalid=new Map(files);edit(invalid,game,g=>{g.hud.menu.pages[id].presentation=value;});
    await assert.rejects(openPackage(root,{...io(invalid),contracts:v19}),e=>
      code(err)(e)&&e.diagnostic.pointer===`/hud/menu/pages/${id}/presentation`);
  }
});
test('an authored GUI is opt-in: earlier packages remain unthemed; 1.8 fetches only the registered sheet and applicable resources',async()=>{
  const prior=await contract('1.7.0'),files=await nightshift('nightshift-2'),old=JSON.parse(files.get(game));
  assert.throws(()=>prior.check('game',JSON.parse(source.get(game))),code('SCHEMA.INVALID'));
  v18.check('game',old);
  const requests=[],base=await openPackage(root,{...io(files,requests),contracts:prior});
  assert.ok(!base.skin&&!base.guiImages.length);assert.equal(requests.some(p=>p.endsWith('.css')),false);
  requests.length=0;const pkg=await openPackage(root,options(source,requests));
  assert.deepEqual(requests.filter(p=>p.endsWith('.css')),['ui/theme.css']);
  assert.equal(requests.some(p=>p.startsWith('definitions/scene/')),false);
  assert.deepEqual(pkg.guiImages.slice().sort(),['asset:ui-bag','asset:ui-journal','asset:ui-ticket']);
});

test('one theme can be mounted twice with independent keyframes and registry images; button IDs remain literal',()=>{
  const css=`@keyframes gd-wave { from {opacity:0} to {opacity:1} }
    @media (min-width:40rem) { .gd-ui [data-id=gd-wave] {animation:gd-wave 1s; background:url("asset:bag")} }`;
  const seen=new Set(),skin=compileTheme(css,loc,id=>seen.add(id));assert.deepEqual([...seen],['asset:bag']);
  const a=skin.render('one',new Map([['asset:bag','blob:one']])),b=skin.render('two',new Map([['asset:bag','blob:two']]));
  for(const [text,scope] of [[a,'one'],[b,'two']]){
    assert.ok(text.includes('@layer gd-content')&&text.includes('@scope'));
    assert.ok(text.includes(`@keyframes ${scope}-gd-wave`)&&text.includes(`animation:${scope}-gd-wave`)&&text.includes(`[data-id=gd-wave]`));
    assert.ok(text.includes(`blob:${scope}`)&&!text.includes('asset:bag'));
  }
});
test('CSS preflight diagnoses invalid syntax, document-wide registrations, unregistered resources and size with author locations',async()=>{
  for(const css of ['.gd-ui { color #fff }','@import "layout.css";','@font-face {font-family:x;src:url("font.woff2")}',
    '.gd-ui {background:url(ui/bag.svg)}','.gd-ui {background:image-set("bag.png" 1x)}','.gd-ui button {color:blue !important}']){
    assert.throws(()=>compileTheme(css,loc,()=>{}),e=>e.diagnostic?.code==='HUD.CSS'&&e.diagnostic.file===loc.file&&e.diagnostic.line===1);
  }
  assert.throws(()=>compileTheme(' '.repeat(131073),loc,()=>{}),code('HUD.CSS_SIZE'));
  for(const [asset,c] of [['no-such-image','REF.MISSING'],['shift-font','ASSET.TYPE']]){
    const files=new Map(source);files.set('ui/theme.css',Buffer.from(`/* art */\n.gd-ui {background:url("asset:${asset}")}`));
    await assert.rejects(openPackage(root,options(files)),e=>code(c)(e)&&e.diagnostic.file==='ui/theme.css'&&e.diagnostic.line===2);
  }
  const files=new Map(source);files.delete('ui/theme.css');
  await assert.rejects(openPackage(root,options(files)),e=>code('LOAD.UNAVAILABLE')(e)&&e.diagnostic.file==='ui/theme.css');
});

test('invalid buttons, conditions, unreachable exits and cyclic submenus fail package preflight at the author field',async()=>{
  for(const [change,c,path] of [
    [h=>{h.shortcuts=['absent'];},'HUD.BUTTON','/hud/shortcuts/0'],
    [h=>{h.shortcuts=['weiter'];},'HUD.SHORTCUT','/hud/shortcuts/0'],
    [h=>{h.buttons.weiter.action=h.buttons.dienstbuch.action;},'SCHEMA.INVALID','/hud/buttons/weiter'],
    [h=>{h.buttons.dienstbuch.label='unknown.label';},'LOCALE.MISSING','/hud/buttons/dienstbuch/label'],
    [h=>{h.buttons.lasche.icon='asset:shift-font';},'ASSET.TYPE','/hud/buttons/lasche/icon'],
    [h=>{h.buttons.einstellungen.page='absent';},'HUD.PAGE','/hud/buttons/einstellungen/page'],
    [h=>{h.menu.pages.pult.buttons.push('einstellungen');},'HUD.CYCLE','/hud/buttons/einstellungen/page'],
    [h=>{h.menu.pages.root={buttons:[]};},'HUD.PAGE','/hud/menu/pages/root'],
    [h=>{h.menu.pages.pause.buttons=['dienstbuch'];},'HUD.EXIT','/hud/menu/pages/pause/buttons'],
    [h=>{h.buttons.dienstbeginn.visibleWhen=h.buttons.marke.visibleWhen;},'HUD.EXIT','/hud/menu/pages/home/buttons'],
    [h=>{h.buttons.marke.visibleWhen.params.key='absent';},'STATE.UNKNOWN','/hud/buttons/marke/visibleWhen/params/key'],
    [h=>{h.buttons.marke.chapter='chapter:station-passage';h.buttons.marke.scene='scene:sky-lab';},'REF.MEMBERSHIP','/hud/buttons/marke/scene'],
    [h=>{h.buttons.marke.scene='scene:sky-lab';},'SCHEMA.INVALID','/hud/buttons/marke'],
    [h=>{h.stylesheet='../theme.css';},'SCHEMA.INVALID','/hud/stylesheet'],
  ]){
    const files=new Map(source);edit(files,game,g=>change(g.hud));
    const [d]=(await validatePackage(root,options(files))).diagnostics;
    assert.equal(d?.code,c,path);assert.equal(d.file,game);assert.ok(d.pointer.startsWith(path),d.pointer);
  }
  const files=new Map(source);edit(files,'manifest.json',m=>{delete m.requires.capabilities['core:value'];});
  await assert.rejects(openPackage(root,options(files)),e=>code('CAPABILITY.UNDECLARED')(e)&&e.diagnostic.pointer==='/hud/buttons/marke/visibleWhen');
});

test('a scene-local button contributes action dependencies only in its declared context, including the asset handoff',async()=>{
  const files=new Map(source);
  edit(files,game,g=>{g.hud.buttons.bell={label:'ui.open',chapter:'chapter:sky-observatory',scene:'scene:sky-lab',
    visibleWhen:{type:'core:flag',params:{key:'picked',value:true}},action:{type:'core:sound',params:{asset:'asset:shop-chime'}}};});
  const pkg=await openPackage(root,options(files)),{chapter}=await pkg.entry('chapter:sky-observatory');
  const dome=await pkg.prepareScene(chapter,'scene:sky-dome'),lab=await pkg.prepareScene(chapter,'scene:sky-lab');
  assert.ok(!dome.media.has('asset:shop-chime')&&lab.media.has('asset:shop-chime'));
  const {assets}=await pkg.assetRequirements('chapter:sky-observatory');
  assert.deepEqual(assets.find(a=>a.id==='asset:shop-chime').uses,[{scene:'scene:sky-lab',source:'game:nightshift/hud/buttons/bell/action',role:'cue'}]);
  assert.ok(assets.find(a=>a.id==='asset:ui-bag').uses.some(u=>u.role==='gui-image'));
  assert.equal((await validatePackage(root,options(files))).status,'passed');
});

test('conditional controls observe committed state; direct dispatch enforces scope, disabled state, pause and scene lifetime',async()=>{
  const files=new Map(source);edit(files,game,g=>{
    delete g.saves;
    g.hud.buttons.collect={label:'ui.bag',chapter:'chapter:sky-observatory',scene:'scene:sky-lab',
      visibleWhen:{type:'core:flag',params:{key:'picked',value:false}},action:{type:'core:run-event',params:{event:'event:sky-collect'}}};
    g.hud.buttons.proof={label:'ui.badge',chapter:'chapter:sky-observatory',enabledWhen:{type:'core:item',params:{slot:'film'}},action:{type:'core:feedback',params:{text:'shift.badge'}}};
    g.hud.components.status={visibleWhen:{type:'core:item',params:{slot:'badge'}}};
  });
  let c,state,message;const e=createEngine({open:(url,o)=>openPackage(url,{...options(files),...o}),presentation:{
    async prepare(){return{show(s,_dispatch,cmd){c=cmd;state=s;},update:s=>{state=s;},dispose(){},feedback:s=>{message=s;}};}
  }});
  await e.enter(root,{chapter:'chapter:sky-observatory'});await tick();
  assert.equal(c.guiButton('collect').visible,false);assert.equal(state.gui.components.status,false);
  assert.throws(()=>c.guiAction('collect'),code('ACTION.UNAVAILABLE'));await e.interact('lab');
  assert.equal(c.guiButton('collect').enabled,true);assert.equal(c.guiButton('proof').enabled,false);
  assert.throws(()=>c.guiAction('proof'),code('ACTION.UNAVAILABLE'));
  const resume=e.suspend();assert.throws(()=>c.guiAction('collect'),code('SCENE.SUSPENDED'));resume();
  await c.guiAction('collect');assert.equal(state.gui.buttons.collect.visible,false);assert.equal(state.gui.buttons.proof.enabled,true);
  assert.throws(()=>c.guiAction('collect'),code('ACTION.UNAVAILABLE'));await c.guiAction('proof');assert.match(message,/Stationsstempel/);
  const old=c;await e.interact('dome');assert.throws(()=>old.guiAction('proof'),code('ACTION.STALE'));
  assert.equal(e.inspect().inventory.filter(i=>i.slot==='film')[0].count,1);
});

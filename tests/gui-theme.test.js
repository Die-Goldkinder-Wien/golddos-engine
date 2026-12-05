import test from 'node:test';
import assert from 'node:assert/strict';
import {compileTheme} from '../web/engine/theme-css.js';
import {openPackage,validatePackage} from '../web/engine/content.js';
import {createEngine} from '../web/engine/runtime.js';
import {uiFixture} from './fixtures/ui.js';
import {root,io,code,pin,fixture,edit} from './helpers.js';

const v19=await pin('1.9.0'),v18=await pin('1.8.0'),source=uiFixture();
const options=(files,requests)=>({...io(files,requests),contracts:v19}),loc={file:'ui.css',ref:'game:test',pointer:'/hud/stylesheet'};
test('only 1.9 submenus may opt into modal presentation; empty drawers are valid',async()=>{
  assert.equal((await validatePackage(root,options(source))).status,'passed');
  v19.check('game',JSON.parse(uiFixture('1.8.0').get('game.json')));
  assert.throws(()=>v18.check('game',JSON.parse(source.get('game.json'))),code('SCHEMA.INVALID'));
  for(const [id,value,err] of [['drawer','popup','SCHEMA.INVALID'],['home','overlay','HUD.PAGE'],['pause','overlay','HUD.PAGE']]){
    const files=new Map(source);edit(files,'game.json',g=>{g.hud.menu.pages[id].presentation=value;});
    await assert.rejects(openPackage(root,options(files)),e=>code(err)(e)&&e.diagnostic.pointer===`/hud/menu/pages/${id}/presentation`);
  }
});
test('CSS is opt-in and resolving the title theme does not load a scene',async()=>{
  const requests=[],plain=fixture('1.9.0'),base=await openPackage(root,options(plain,requests));
  assert.ok(!base.skin&&!base.guiImages.length);assert.equal(requests.some(p=>p.endsWith('.css')),false);
  requests.length=0;const pkg=await openPackage(root,options(source,requests));
  assert.deepEqual(requests.filter(p=>p.endsWith('.css')),['ui.css']);assert.deepEqual(pkg.guiImages,['asset:plane']);
  assert.equal(requests.some(p=>p.startsWith('scenes/')),false);
});
test('mounts isolate keyframes and image URLs without renaming button IDs',()=>{
  const css=`@keyframes gd-wave {from {opacity:0} to {opacity:1}}
    @media (min-width:40rem) { .gd-ui [data-id=gd-wave] {animation:gd-wave 1s; background:url("asset:plane")} }`;
  const seen=new Set(),skin=compileTheme(css,loc,id=>seen.add(id));assert.deepEqual([...seen],['asset:plane']);
  for(const scope of ['one','two']){
    const sheet=skin.render(scope,new Map([['asset:plane',`blob:${scope}`]]));
    for(const text of ['@layer gd-content','@scope',`@keyframes ${scope}-gd-wave`,`animation:${scope}-gd-wave`,'[data-id=gd-wave]',`blob:${scope}`])
      assert.ok(sheet.includes(text));
  }
});
test('CSS preflight diagnoses invalid syntax, resources and size with author locations',async()=>{
  for(const css of ['.gd-ui { color #fff }','@import "layout.css";','@font-face {font-family:x;src:url("font.woff2")}',
    '.gd-ui {background:url(ui/icon.svg)}','.gd-ui {background:image-set("one.png" 1x)}','.gd-ui button {color:blue !important}']){
    assert.throws(()=>compileTheme(css,loc,()=>{}),e=>code('HUD.CSS')(e)&&e.diagnostic.file===loc.file&&e.diagnostic.line===1);
  }
  assert.throws(()=>compileTheme(' '.repeat(131073),loc,()=>{}),code('HUD.CSS_SIZE'));
  for(const [id,err] of [['missing','REF.MISSING'],['sound','ASSET.TYPE']]){
    const files=new Map(source);edit(files,'assets.json',r=>{r['asset:sound']={category:'audio',variants:[]};});
    files.set('ui.css',`/* art */\n.gd-ui {background:url("asset:${id}")}`);
    await assert.rejects(openPackage(root,options(files)),e=>code(err)(e)&&e.diagnostic.file==='ui.css'&&e.diagnostic.line===2);
  }
  const files=new Map(source);files.delete('ui.css');
  await assert.rejects(openPackage(root,options(files)),e=>code('LOAD.UNAVAILABLE')(e)&&e.diagnostic.file==='ui.css');
});
test('invalid button references, conditions, unreachable exits and submenu cycles fail preflight at the author field',async()=>{
  for(const [change,err,path] of [
    [h=>{h.shortcuts=['absent'];},'HUD.BUTTON','/hud/shortcuts/0'],
    [h=>{h.shortcuts=['resume'];},'HUD.SHORTCUT','/hud/shortcuts/0'],
    [h=>{h.buttons.resume.action=h.buttons.active.action;},'SCHEMA.INVALID','/hud/buttons/resume'],
    [h=>{h.buttons.active.label='unknown.label';},'LOCALE.MISSING','/hud/buttons/active/label'],
    [h=>{h.buttons.open.page='absent';},'HUD.PAGE','/hud/buttons/open/page'],
    [h=>{h.menu.pages.drawer.buttons.push('open');},'HUD.CYCLE','/hud/buttons/open/page'],
    [h=>{h.menu.pages.root={buttons:[]};},'HUD.PAGE','/hud/menu/pages/root'],
    [h=>{h.menu.pages.pause.buttons=['active'];},'HUD.EXIT','/hud/menu/pages/pause/buttons'],
    [h=>{h.buttons.start.visibleWhen=h.buttons.active.visibleWhen;},'HUD.EXIT','/hud/menu/pages/home/buttons'],
    [h=>{h.buttons.active.visibleWhen.params.key='absent';},'STATE.UNKNOWN','/hud/buttons/active/visibleWhen/params/key'],
    [h=>{h.buttons.active.scene='scene:b';},'SCHEMA.INVALID','/hud/buttons/active'],
    [h=>{h.stylesheet='../theme.css';},'SCHEMA.INVALID','/hud/stylesheet']
  ]){
    const files=new Map(source);edit(files,'game.json',g=>change(g.hud));const [d]=(await validatePackage(root,options(files))).diagnostics;
    assert.equal(d.code,err,path);assert.equal(d.file,'game.json');assert.ok(d.pointer.startsWith(path),d.pointer);
  }
  const files=new Map(source);edit(files,'manifest.json',m=>{delete m.requires.capabilities['core:feedback'];});
  await assert.rejects(openPackage(root,options(files)),e=>code('CAPABILITY.UNDECLARED')(e)&&e.diagnostic.pointer==='/hud/buttons/active/action');
});
test('GUI actions enforce visibility, enabled state, pause ownership and scene lifetime',async()=>{
  const files=new Map(source);edit(files,'game.json',g=>{g.hud.buttons.proof={...g.hud.buttons.active,scene:'scene:a',chapter:'chapter:one'};
    const b=g.hud.buttons.proof;b.enabledWhen=b.visibleWhen;delete b.visibleWhen;});
  let c,message;const e=createEngine({open:(url,o)=>openPackage(url,{...options(files),...o}),presentation:{
    async prepare(){return{show(_s,_dispatch,cmd){c=cmd;},update(){},dispose(){},feedback:s=>{message=s;}};}
  }});
  await e.enter(root);assert.equal(c.guiButton('active').visible,false);assert.equal(c.guiButton('proof').enabled,false);
  for(const id of ['active','proof'])assert.throws(()=>c.guiAction(id),code('ACTION.UNAVAILABLE'));
  await e.interact('switch');assert.equal(c.guiButton('active').visible,true);assert.equal(c.guiButton('proof').enabled,true);
  const resume=e.suspend();assert.throws(()=>c.guiAction('proof'),code('SCENE.SUSPENDED'));resume();
  await c.guiAction('proof');assert.equal(message,'Active');
  const previous=c;await e.interact('exit');assert.throws(()=>previous.guiAction('active'),code('ACTION.STALE'));
  assert.equal(c.guiButton('proof').visible,false);
});
test('only the declaring scene stages a button view and reports its image in the asset list',async()=>{
  const files=new Map(source);
  edit(files,'game.json',g=>{g.hud.buttons.inspect={chapter:'chapter:one',scene:'scene:b',label:'menu',
    action:{type:'core:open-view',params:{view:'view:test'}}};});
  edit(files,'manifest.json',m=>{m.requires.capabilities['core:open-view']=1;m.definitions['view:test']='view.json';});
  edit(files,'assets.json',r=>{r['asset:detail']={category:'image',variants:[{path:'detail.svg'}]};});
  files.set('detail.svg',files.get('assets/plane.svg'));
  files.set('view.json',JSON.stringify({kind:'view',id:'test',title:'menu',entry:'first',pages:{first:{text:'active',image:'asset:detail'}}}));
  const pkg=await openPackage(root,options(files)),{chapter}=await pkg.entry();
  const a=await pkg.prepareScene(chapter,'scene:a'),b=await pkg.prepareScene(chapter,'scene:b');
  assert.ok(!a.library.has('view:test')&&!a.media.has('asset:detail'));
  assert.ok(b.library.has('view:test')&&b.media.has('asset:detail'));
  const {assets}=await pkg.assetRequirements('chapter:one');
  assert.deepEqual(assets.find(row=>row.id==='asset:detail').uses,[{scene:'scene:b',source:'view:test/first',role:'view-image'}]);
});

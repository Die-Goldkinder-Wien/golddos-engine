import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readFixture,edit} from '../tools/fixture-revisions.mjs';
import {compileContracts} from '../web/contracts/validate.js';
import {openPackage,validatePackage} from '../web/engine/content.js';
import {createEngine} from '../web/engine/runtime.js';
import {frameAt,sceneMotion} from '../web/engine/motion.js';
import {root,io,code} from './helpers.js';

const workshop=await readFixture(new URL('../web/content-test/workshop/',import.meta.url));
const contracts=compileContracts(...await Promise.all(['schema','catalogue'].map(async name=>
  JSON.parse(await readFile(new URL(`../web/contracts/1.3.0/${name}.json`,import.meta.url))))));
const options=files=>({...io(files),contracts});
const deferred=()=>Promise.withResolvers();

test('workshop preflights all referenced frames, cutout parts, GLB, cue and alternative view pages',async()=>{
  assert.equal((await validatePackage(root,options(workshop))).status,'passed');
  const pkg=await openPackage(root,options(workshop)),{chapter}=await pkg.entry();
  const prepared=await pkg.prepareScene(chapter,'scene:bench');
  for(const id of ['sleeve','prism','chime','back','figure'])assert.ok(prepared.media.has(`asset:${id}`));
  assert.equal(prepared.library.get('view:prism').entry,'front');
});
for(const [name,file,change,code,pointer] of [
  ['missing sprite state','scene.json',s=>{s.objects[0].sprite.initial='absent';},'SPRITE.STATE','/objects/0/sprite/initial'],
  ['bad atlas rectangle','clips/wave.json',c=>{c.frames[0].rect[2]=0;},'SCHEMA.INVALID','/frames/0/rect/2'],
  ['missing cutout','clips/wave.json',c=>{c.frames[0].parts[0].asset='asset:missing';},'REF.MISSING','/frames/0/parts/0/asset'],
  ['wrong fallback category','scene.json',s=>{s.objects[1].asset='asset:prism';},'ASSET.TYPE','/objects/1/asset'],
  ['invalid animation cue','show.json',e=>{e.steps[1].params.state='unknown';},'SPRITE.STATE','/steps/1/params/state'],
  ['conflicting parallel cues','show.json',e=>{e.steps[3].params.actions.push(e.steps[3].params.actions[0]);},'SEQUENCE.CONFLICT','/steps/3/params/actions/3'],
  ['invalid nested cue','show.json',e=>{e.steps[3].params.actions[0].params.target='not-here';},'ANIMATION.TARGET','/steps/3/params/actions/0/params/target'],
  ['unknown view link','prism.json',d=>{d.pages.front.controls[0].next='absent';},'REF.MISSING','/pages/front/controls/0/next'],
  ['duplicate hotspot','prism.json',d=>{d.pages.front.controls.push(d.pages.front.controls[0]);},'ID.DUPLICATE','/pages/front/controls/1/id']
])test(`validation locates ${name}`,async()=>{
  const files=new Map(workshop);edit(files,file,change);const r=await validatePackage(root,options(files));
  assert.equal(r.status,'failed');assert.equal(r.diagnostics[0].code,code);assert.equal(r.diagnostics[0].pointer,pointer);
});
test('release preflight blocks a corrupt model; execution reports it and retains the actual 2D assets',async()=>{
  const files=new Map(workshop);files.set('assets/prism.glb',Buffer.from('bad model'));
  const report=await validatePackage(root,options(files));assert.equal(report.diagnostics[0].code,'MODEL.INVALID');
  const pkg=await openPackage(root,options(files)),{chapter}=await pkg.entry(),s=await pkg.prepareScene(chapter,'scene:bench');
  assert.ok(s.media.get('asset:prism').unavailable);assert.ok(s.media.get('asset:front').blob.size);
  assert.equal(pkg.diagnostics()[0].severity,'warning');
});

function clock(){
  const frames=new Map();let id=0;
  return {request(fn){frames.set(++id,fn);return id;},unschedule(key){frames.delete(key);},
    get pending(){return frames.size;},tick(time){const work=[...frames.values()];frames.clear();for(const f of work)f(time);}};
}
test('sprite player: precise frame boundaries, terminal paint, pause, independent ambient/speech, cancellation and reduced motion',async()=>{
  const frames=[{ms:30,asset:'a'},{ms:50,asset:'b'}];
  assert.equal(frameAt(frames,30,true).asset,'b');assert.equal(frameAt(frames,80,true).asset,'a');
  const obj={id:'actor',sprite:{initial:'idle',speaker:'speaker:a',speaking:'speaking',states:{idle:'idle',speaking:'speak',wave:'wave'}}};
  const library=new Map([['idle',{frames:[{ms:10,asset:'idle'}]}],['wave',{frames}],['speak',{frames:[{ms:100,asset:'mouth'}]}]]);
  const c=clock(),painted=[];let reduce=false;
  const motion=sceneMotion({scene:{objects:[obj]},location:{},library},()=>painted.push(motion.frame(obj).asset),
    {request:c.request,unschedule:c.unschedule,reduced:()=>reduce});
  motion.show();assert.equal(c.pending,0,'static scene has no idle RAF');
  const ac=new AbortController(), run=motion.animate({target:'actor',state:'wave',mode:'hold'},ac.signal);
  c.tick(100);c.tick(131);assert.equal(painted.at(-1),'b');
  motion.pause(true);assert.equal(c.pending,0);c.tick(5000);motion.pause(false);
  c.tick(5010);c.tick(5061);assert.equal(c.pending,1,'hold terminal frame through a paint');
  c.tick(5077);await run;assert.equal(painted.at(-1),'b');assert.equal(c.pending,0);
  motion.speaking('speaker:a');assert.equal(painted.at(-1),'mouth');motion.speaking(null);assert.equal(painted.at(-1),'b');
  const pending=motion.animate({target:'actor',state:'wave'},ac.signal);ac.abort();await assert.rejects(pending);
  c.tick(5093);assert.equal(c.pending,0);
  reduce=true;
  const short=motion.animate({target:'actor',state:'wave'},new AbortController().signal);
  c.tick(5100);c.tick(5116);await short;assert.ok(painted.includes('b'));motion.dispose();
});
test('sustained slow frames simplify ambient animation without preventing authored completion',async()=>{
  const c=clock(), obj={id:'a',sprite:{initial:'idle',states:{idle:'clip'}}};let notices=0;
  const m=sceneMotion({scene:{objects:[obj]},location:{},library:new Map([['clip',{frames:[{ms:50,asset:'a'},{ms:50,asset:'b'}]}]])},
    ()=>{},{request:c.request,unschedule:c.unschedule,reduced:()=>false,onSimplified(){notices++;}});
  m.show();for(let i=0;i<45;i++)c.tick(i*60);
  assert.equal(notices,1);assert.equal(c.pending,0);
  const job=m.animate({target:'a',state:'idle'},new AbortController().signal);
  for(let i=0;i<6;i++)c.tick(3000+i*50);await job;m.dispose();
});

async function engine(files, methods) {
  const e=createEngine({open:(url,opts)=>openPackage(url,{...options(files),...opts}),presentation:{async prepare(){
    return {show(){},update(){},dispose(){},focus:async()=>{},...methods};
  }}});
  await e.enter(root);return e;
}
test('the sequence waits for the real gesture and all parallel cues before showing a line',async()=>{
  const wave=deferred(),start=deferred(),pulse=deferred(),spark=deferred(),chime=deferred(),all=deferred(),line=deferred(),seen=[];
  function cue(name,d){seen.push(name);if(seen.length===3)all.resolve();return d.promise;}
  const e=await engine(workshop,{animate:p=>{if(p.target==='keeper'){start.resolve();return wave.promise;}return cue('pulse',pulse);},
    effect:()=>cue('spark',spark),sound:()=>cue('chime',chime),dialogue:(l,fn)=>{if(l)line.resolve(fn);}});
  const run=e.interact('keeper');await start.promise;assert.deepEqual(seen,[]);wave.resolve();await all.promise;
  assert.equal(e.inspect().dialogue,null);pulse.resolve();spark.resolve();await new Promise(setImmediate);assert.equal(e.inspect().dialogue,null);
  chime.resolve();(await line.promise)(null);assert.equal(await run,'completed');
  assert.equal(e.inspect().events.filter(x=>x.type==='animate.completed').length,2);
});
test('a failed parallel cue aborts sibling presentation and does not commit its event',async()=>{
  const files=new Map(workshop);
  edit(files,'show.json',e=>{e.once=true;e.steps=[{type:'core:set-flag',params:{key:'marked',value:true}},e.steps[3]];});
  const stopped=[];
  const wait=name=>(_p,s)=>new Promise((_,no)=>s.addEventListener('abort',()=>{stopped.push(name);no(s.reason);},{once:true}));
  const e=await engine(files,{animate:wait('sprite'),effect:wait('effect'),sound(){throw Error('Failed cue');}});
  await assert.rejects(e.interact('keeper'),/Failed cue/);
  assert.deepEqual(stopped,['sprite','effect']);assert.deepEqual(e.inspect().state.earned,{flags:{},once:[],completed:false});
});
test('view navigation suspends only the scene, respects another pause owner and isolates stale callbacks',async()=>{
  let page=deferred();const e=await engine(workshop,{effect(){},inspection:(model,answer,cancel)=>{if(model)page.resolve({model,answer,cancel});}});
  const run=e.interact('prism');let ui=await page.promise;
  assert.equal(e.status().suspended,true);assert.equal(ui.model.page,'front');
  await assert.rejects(e.interact('keeper'),code('SCENE.SUSPENDED'));
  const resume=e.suspend();assert.equal(ui.answer('reverse'),false);resume();
  assert.equal(ui.answer('not-a-choice'),false);page=deferred();ui.answer('reverse');ui=await page.promise;
  assert.equal(ui.model.page,'back');ui.answer('note');await run;
  assert.equal(e.status().suspended,false);assert.equal(e.inspect().state.effectiveFlags.marked,true);
  page=deferred();const other=e.interact('prism');ui=await page.promise;
  await e.enter(root);assert.equal(await other,'cancelled');assert.equal(ui.answer('reverse'),false);assert.equal(e.inspect().view,null);
  assert.equal(e.inspect().state.effectiveFlags.marked,false);
});

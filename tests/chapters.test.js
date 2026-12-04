import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readFixture,edit} from '../tools/fixture-revisions.mjs';
import {compileContracts} from '../web/contracts/validate.js';
import {openPackage,validatePackage} from '../web/engine/content.js';
import {createEngine} from '../web/engine/runtime.js';
import {sceneSuspension} from '../web/engine/suspension.js';
import {createState} from '../web/engine/state.js';
import {io,root,code} from './helpers.js';

const contracts=compileContracts(...await Promise.all(['schema','catalogue'].map(async name=>
  JSON.parse(await readFile(new URL(`../web/contracts/1.4.0/${name}.json`,import.meta.url))))));
const post=await readFixture(new URL('../web/content-test/probeauftrag/',import.meta.url));
const opts=files=>({...io(files),contracts});
const call=(type,params)=>({type:`core:${type}`,params});

function harness(files=post,options={}) {
  const h={messages:[],loading:[]};
  const presentation={async prepare(pkg,prepared){
    let left=prepared.cameraLeft;
    return {
      show(s,_,menu){h.menu=menu;h.frame=s;h.move=x=>{left=x;};h.prepared=prepared;},
      update(s){h.frame=s;},dispose(){},cameraLeft:()=>left,loading(v){h.loading.push(v);},
      feedback(m){h.messages.push(m);},dialogue(_,respond){h.respond=respond;},inspection(_,respond){h.respond=respond;}
    };
  }};
  h.e=createEngine({presentation,open:(url,o)=>openPackage(url,{...opts(files),...options,...o})});
  // Entry hooks start after activation and may await a conversation. These fixture intros only emit feedback.
  h.settle=async()=>{await new Promise(setImmediate);assert.equal(h.frame.locked,false);};
  h.click=async id=>{await h.e.interact(id);await h.settle();};
  h.enter=async arg=>{await h.e.enter(root,arg);await h.settle();};
  h.select=async ref=>{await h.menu.select(`chapter:${ref}`);await h.settle();};
  return h;
}

test('all Probeauftrag profiles, objectives, hooks and production art preflight',async()=>{
  const report=await validatePackage(root,opts(post));
  assert.deepEqual(report.diagnostics,[]);assert.equal(report.status,'passed');
});
test('chapter handoff lists provisional and missing assets with scene uses; only production blocks unfinished art',async()=>{
  const files=new Map(post);
  edit(files,'assets.json',r=>{r['asset:capsule'].production.status='review';r['asset:lamp'].variants=[];});
  const pkg=await openPackage(root,{...opts(files),mode:'prototype'}), {assets}=await pkg.assetRequirements('chapter:collection');
  const capsule=assets.find(a=>a.id==='asset:capsule');assert.equal(capsule.status,'review');
  assert.equal(capsule.mandatory,true);assert.equal(capsule.resolution,'file');
  assert.deepEqual(capsule.uses,[{scene:'scene:archive',source:'scene:archive/capsule',role:'object',width:87,height:39}]);
  assert.equal(assets.find(a=>a.id==='asset:lamp').resolution,'placeholder');
  edit(files,'assets.json',r=>{r['asset:lamp'].variants=[{path:'art/lamp.svg'}];});
  assert.equal((await validatePackage(root,opts(files))).diagnostics[0].code,'ASSET.UNFINISHED');
});
for(const [file,change,expected,pointer] of [
  ['chapters/collection.json',c=>{c.completion.nextChapter='scene:archive';},'REF.TYPE','/completion/nextChapter'],
  ['chapters/collection.json',c=>{c.completion.when=call('local',{key:'lamp-on',value:true});},'SCENE.LOCAL','/completion/when/params/key'],
  ['scenes/archive.json',s=>{s.onObjective.missing='event:slip';},'OBJECTIVE.UNKNOWN','/onObjective/missing'],
  ['scenes/archive.json',s=>{s.objects[3].visibleWhen.params.conditions[0].params.key='absent';},'SCENE.LOCAL','/objects/3/visibleWhen/params/conditions/0/params/key'],
  ['scenes/counter.json',s=>{s.objects[2].action.params.entry='absent';},'ENTRY.POINT','/objects/2/action/params/entry'],
  ['scenes/counter.json',s=>{s.entries.street.positions={absent:[5,5]};},'ENTRY.TARGET','/entries/street/positions/absent'],
  ['profiles/evening.json',p=>{p.suppliedObjectives=['absent'];},'OBJECTIVE.UNKNOWN','/suppliedObjectives/0']
])test(`preflight reports ${file}${pointer} before play`,async()=>{
  const files=new Map(post);edit(files,file,change);
  const [d]=(await validatePackage(root,opts(files))).diagnostics;
  assert.deepEqual([d.code,d.file,d.pointer],[expected,file,pointer]);
});

test('required objectives and completion predicates read earned state, not the entry profile',()=>{
  const c={flags:{filed:false},objectives:{a:{},b:{optional:true}},completion:{mode:'automatic',when:call('flag',{key:'filed',value:true})}};
  const s=createState(c,{flags:{filed:true},suppliedObjectives:['a']});
  assert.ok(s.allows(call('objective',{objective:'a',value:true})));
  assert.throws(()=>s.complete(),code('CHAPTER.INCOMPLETE'));
  let t=s.begin();t.achieve('a');t.commit();assert.equal(s.completed,false);
  t=s.begin();t.set({key:'filed',value:true});t.commit();assert.equal(s.completed,true);
  assert.deepEqual(s.inspect().objectives,{supplied:['a'],earned:['a']});
  assert.equal(s.begin().achieve('a'),false);
});

test('re-entry restores individual locals and camera; switching restores even temporary locals until leaving the scene',async()=>{
  const h=harness();await h.enter();
  const talk=h.e.interact('clerk');await new Promise(setImmediate);h.respond('take');
  await new Promise(setImmediate);h.respond(null);await talk;
  await h.click('archive');assert.equal(h.e.inspect().entry.reason,'first');
  await h.click('drawer');await h.click('lamp');h.move(330);
  assert.ok(h.frame.visible.includes('stamp'));
  await h.select('delivery');assert.equal(h.e.inspect().entry.reason,'direct');
  await h.select('collection');assert.equal(h.e.inspect().entry.reason,'resume');
  assert.deepEqual(h.e.inspect().state.locals,{'drawer-open':true,'lamp-on':true});assert.equal(h.prepared.cameraLeft,330);
  const old=h.menu;await h.click('counter');assert.equal(h.e.inspect().entry.point,'from-archive');
  assert.equal(h.prepared.scene.objects[0].x,415);
  assert.throws(()=>old.suspend(),code('ACTION.STALE'));
  await h.click('archive');assert.deepEqual(h.e.inspect().entry,{point:'aisle',reason:'reentry',visits:2});
  assert.equal(h.prepared.cameraLeft,330);assert.ok(h.frame.visible.includes('capsule'));
  await assert.rejects(h.e.interact('stamp'),code('ACTION.UNAVAILABLE'));
  assert.deepEqual(h.e.inspect().state.locals,{'drawer-open':true,'lamp-on':false});
  await h.click('capsule');await h.click('counter');await h.click('handover');
  const record={status:'completed',objectives:['slip','capsule'],rewards:['token']};
  assert.deepEqual(h.e.inspect().chapters['chapter:collection'],record);
  await h.click('handover');assert.equal(h.e.inspect().events.filter(e=>e.type==='reward.granted').length,1);
  await h.select('collection');assert.equal(h.e.inspect().entry.reason,'replay');assert.equal(h.e.inspect().state.earned.completed,false);
  assert.deepEqual(h.e.inspect().chapters['chapter:collection'],record);assert.equal(h.frame.visible.includes('handover'),false);
  assert.equal(h.prepared.scene.objects[0].x,255,'entry placements did not mutate the definition');
});

test('direct chapter II, automatic completion and replay produce exactly one original record',async()=>{
  const h=harness();await h.enter({chapter:'chapter:delivery'});
  const send=async()=>{
    const job=h.e.interact('tube');await new Promise(setImmediate);h.respond('blue');
    await new Promise(setImmediate);h.respond('send');await job;await h.settle();
  };
  assert.equal(h.e.inspect().chapters['chapter:collection'].status,'not-started');
  assert.deepEqual(h.e.inspect().state.objectives,{earned:[],supplied:['waybill']});
  await send();const original=h.e.inspect().chapters['chapter:delivery'];
  assert.deepEqual(original,{status:'completed',objectives:['sent'],rewards:['reply']});
  await h.select('delivery');await h.click('book');await h.select('collection');await h.select('delivery');
  assert.deepEqual(h.e.inspect().state.objectives.earned,['waybill']);assert.equal(h.e.inspect().progression.attempt,'replay');
  await send();assert.deepEqual(h.e.inspect().chapters['chapter:delivery'],original);
  assert.equal(h.e.inspect().events.filter(e=>e.type==='reward.granted').length,0);
});

test('staged chapter effects and once markers roll back on a slow failed transition; same action retries',async()=>{
  const files=new Map(post), fetch=opts(files).fetcher, release=Promise.withResolvers(), shown=Promise.withResolvers();
  edit(files,'events/drawer.json',e=>{e.once=true;e.steps=[call('achieve',{objective:'slip'}),call('transition',{scene:'scene:archive'})];});
  edit(files,'scenes/counter.json',s=>{s.objects[2].action=call('run-event',{event:'event:drawer'});});
  let blocked=true;
  const h=harness(files,{fetcher:async(...args)=>{
    if(blocked && args[0].pathname.endsWith('/scenes/archive.json')){shown.resolve();await release.promise;return new Response(null,{status:404});}
    return fetch(...args);
  }});
  await h.enter();const pending=h.e.interact('archive');await shown.promise;
  assert.equal(h.e.status().loading,'scene:archive');assert.equal(h.e.status().context.scene,'scene:counter');
  await assert.rejects(h.e.interact('archive'),code('ENGINE.BUSY'));
  await new Promise(resolve=>setTimeout(resolve,200));assert.equal(h.loading.at(-1),true);
  release.resolve();await assert.rejects(pending,code('LOAD.UNAVAILABLE'));assert.equal(h.loading.at(-1),false);
  assert.deepEqual(h.e.inspect().state.objectives.earned,[]);assert.ok(!h.e.inspect().state.earned.once.includes('event:drawer'));
  blocked=false;await h.click('archive');assert.deepEqual(h.e.inspect().state.objectives.earned,['slip']);
  assert.equal(h.e.status().context.scene,'scene:archive');
});

test('delays count scene time, wait for the last pause owner, and cancel all timer work',async()=>{
  let now=0,timer;
  const gate=sceneSuspension(()=>{},{now:()=>now,set:(cb,ms)=>(timer={cb,ms}),clear:id=>{if(timer===id)timer=undefined;}});
  const signal=new AbortController(), delay=gate.delay(100,signal.signal);
  now=40;const a=gate.acquire(), b=gate.acquire();assert.equal(timer,undefined);
  now=500;a();assert.equal(timer,undefined);b();assert.equal(timer.ms,60);timer.cb();await delay;
  const waiting=gate.delay(50,signal.signal);signal.abort();await assert.rejects(waiting);assert.equal(timer,undefined);
});

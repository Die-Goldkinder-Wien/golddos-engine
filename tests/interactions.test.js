import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readFixture,edit} from '../tools/fixture-revisions.mjs';
import {compileContracts} from '../web/contracts/validate.js';
import {openPackage,validatePackage} from '../web/engine/content.js';
import {createEngine} from '../web/engine/runtime.js';
import {createState} from '../web/engine/state.js';
import {pick} from '../web/engine/spatial.js';
import {root,io,code} from './helpers.js';

const contracts=compileContracts(...await Promise.all(['schema','catalogue'].map(async name=>
  JSON.parse(await readFile(new URL(`../web/contracts/1.5.0/${name}.json`,import.meta.url))))));
const sky=await readFixture(new URL('../web/content-test/sternwarte/',import.meta.url));
const opts=files=>({...io(files),contracts});
const tick=()=>new Promise(setImmediate);
async function play(files=sky,extras={}){
  const h={};
  h.e=createEngine({open:(url,o)=>openPackage(url,{...opts(files),...o}),presentation:{async prepare(){
    return {show(_,_dispatch,c){h.c=c;},update(){},dispose(){},approach:async()=>{},
      feedback(m){h.msg=m;},dialogue(_,respond){h.answer=respond;},inspection(_,respond){h.answer=respond;},...extras};
  }}});await h.e.enter(root);await tick();return h;
}

test('references, dependencies, walker bounds and mandatory branches are validated before playing',async()=>{
  assert.equal((await validatePackage(root,opts(sky))).status,'passed');
  for(const [file,change,error,pointer] of [
    ['dome.json',s=>{s.objects[1].entity='entity:missing';},'REF.MISSING','/objects/1/entity'],
    ['lab.json',s=>{s.objects[1].approach={point:[1,1]};},'WALK.ACTOR','/objects/1/approach/point'],
    ['dome.json',s=>{s.objects[0].approach.point=[0,0];},'WALK.BOUNDS','/objects/0/approach/point'],
    ['chapter.json',c=>{c.inventory.recipes[0].a='bad';},'ITEM.SLOT','/inventory/recipes/0/a'],
    ['insert.json',e=>{e.steps[1].params.state='bad';},'ITEM.STATE','/steps/1/params/state'],
    ['dialogue.json',d=>{d.nodes.hidden={...d.nodes.again,mandatory:true};},'DIALOGUE.UNREACHABLE','/nodes/hidden'],
    ['projection.json',p=>{p.success=[{type:'core:solve',params:{puzzle:'puzzle:projection'}}];},'SEQUENCE.CYCLE','/success/0'],
    ['projection.json',p=>{p.when={type:'core:solved',params:{puzzle:'puzzle:projection'}};},'PUZZLE.CYCLE','/when']
  ]){
    const files=new Map(sky);edit(files,file,change);const [d]=(await validatePackage(root,opts(files))).diagnostics;
    assert.deepEqual([d.code,d.pointer],[error,pointer]);
  }
});

test('ready-to-use supplied frame, authored hint stages, combination, target transfer and once-only puzzle',async()=>{
  const h=await play(),e=h.e;
  assert.equal(h.c.inventory()[0].supplied,1);assert.deepEqual(h.c.hints()[0].hints,['hint.first','hint.find']);
  assert.equal(await e.interact('machine'),'incomplete');assert.equal(e.inspect().state.earned.completed,false);
  await e.interact('lab');assert.ok(h.c.targets().some(t=>t.entity==='entity:log'&&t.id==='register'));
  await e.interact('film');await assert.rejects(e.interact('film'),code('ACTION.UNAVAILABLE'));
  assert.deepEqual(h.c.hints()[0].hints,['hint.mount']);await assert.rejects(h.c.use('film',9),code('ITEM.COMBINATION'));
  await h.c.use('frame',0);assert.deepEqual(h.c.inventory().map(i=>[i.slot,i.count,i.earned,i.targets.length]),[['slide',1,1,0]]);
  await e.interact('dome');await assert.rejects(h.c.verb('machine','unknown'),code('ACTION.UNAVAILABLE'));
  await h.c.verb('machine','insert');assert.deepEqual(h.c.inventory(),[]);assert.deepEqual(h.c.hints()[0].hints,['hint.project']);
  await e.interact('machine');assert.equal(await e.interact('machine'),'skipped');
  assert.deepEqual(h.c.hints(),[]);assert.deepEqual(e.inspect().chapters['chapter:observatory'].rewards,['print']);
  assert.deepEqual(e.inspect().events.filter(e=>e.type==='puzzle.completed').map(e=>e.ref),['puzzle:projection']);
});

test('failed inventory operations and cancellation roll back both quantities and their scene changes',async()=>{
  const files=new Map(sky);
  edit(files,'collect.json',e=>{e.steps.push({type:'core:take',params:{slot:'frame',count:2}});});
  const h=await play(files);await h.e.interact('lab');const before=h.e.inspect().state;
  await assert.rejects(h.e.interact('film'),code('ITEM.MISSING'));assert.deepEqual(h.e.inspect().state,before);
  const other=new Map(sky);edit(other,'collect.json',e=>{e.steps.push({type:'core:dialogue',params:{dialogue:'dialogue:astronomer'}});});
  const p=await play(other);await p.e.interact('lab');
  const job=p.e.interact('film');await tick();p.e.cancel();assert.equal(await job,'cancelled');
  assert.equal(p.c.inventory().some(i=>i.slot==='film'),false);assert.equal(p.e.inspect().state.effectiveFlags.picked,false);
});

test('approach completion gates conversation, repeated input is rejected, and cancelled conversations leave no history',async()=>{
  const arrived=Promise.withResolvers(),started=Promise.withResolvers(),h=await play(sky,{approach:()=>{started.resolve();return arrived.promise;}});
  const job=h.e.interact('ida');await started.promise;assert.equal(h.e.inspect().dialogue,null);
  await assert.rejects(h.e.interact('ida'),code('ENGINE.BUSY'));
  const release=h.e.suspend();arrived.resolve();await tick();assert.equal(h.e.inspect().dialogue,null);release();
  await tick();assert.equal(h.e.inspect().dialogue.node,'hello');h.answer(null);await tick();h.e.cancel();await job;
  assert.ok(!h.e.inspect().state.earned.once.includes('dialogue:astronomer/hello'));
  const again=h.e.interact('ida');await tick();h.answer(null);await tick();h.answer('leave');await again;
  const known=h.e.interact('ida');await tick();assert.equal(h.e.inspect().dialogue.node,'again');h.e.cancel();await known;
});

test('stack transfers keep provenance; failed capacity and unique constraints leave candidates intact',()=>{
  const inv={slots:{token:'item:token'},owners:{bag:{capacity:4},box:{capacity:1}},player:'bag'};
  const s=createState({flags:{},inventory:inv},{flags:{},items:[{slot:'token',count:2}]},new Map([['item:token',{limit:4}]]));
  const tx=s.begin();tx.item('core:give',{slot:'token',count:2});
  assert.throws(()=>tx.item('core:give',{slot:'token'}),code('ITEM.LIMIT'));
  assert.throws(()=>tx.item('core:transfer',{slot:'token',count:2,to:'box'}),code('ITEM.CAPACITY'));
  tx.item('core:transfer',{slot:'token',to:'box'});tx.commit();
  assert.deepEqual(s.inspect().earned.items,[{slot:'token',owner:'bag',earned:2,supplied:1},{slot:'token',owner:'box',earned:0,supplied:1}]);
});

test('touch forgiveness works in CSS pixels for polygon edges without stealing an exact lower-priority hit',()=>{
  const area={id:'a',x:10,y:10,anchor:[0,0],width:10,height:10,region:{polygon:[[0,0],[10,0],[10,10],[0,10]]},hitPriority:8};
  const cam={left:0,pad:0,scale:2};
  assert.equal(pick([area],['a'],cam,46,30),undefined);assert.equal(pick([area],['a'],cam,46,30,7),'a');
  const b={id:'b',x:22,y:10,width:5,height:10,anchor:[0,0]};
  assert.equal(pick([area,b],['a','b'],cam,46,30,7),'b');assert.equal(pick([area],[],cam,26,30,7),undefined);
});

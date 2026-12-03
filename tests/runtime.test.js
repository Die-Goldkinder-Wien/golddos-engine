import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, runtime, root, code } from './helpers.js';
import { edit } from '../tools/fixture-revisions.mjs';
import { createState } from '../web/engine/state.js';
import { camera, hit, pick } from '../web/engine/spatial.js';

test('golden trace: gated exit, one atomic arm event, A→B→A, completion exactly once', async () => {
  const e = runtime(); await e.enter(root);
  assert.deepEqual(e.inspect().enabled,['switch']); assert.equal(e.inspect().state.effectiveFlags.armed,false);
  await assert.rejects(e.interact('exit'),code('ACTION.UNAVAILABLE'));
  await e.interact('switch'); await e.interact('switch');
  const { state, events } = e.inspect();
  assert.deepEqual(state.earned, { flags: { armed:true }, once:['event:arm'], completed:false });
  assert.deepEqual(events.map(x => [x.type,x.stateSequence]), [
    ['scene.active',0], ['event.started',0], ['state.committed',1], ['event.completed',1]
  ]);
  await e.interact('exit'); assert.equal(e.status().context.scene,'scene:b'); assert.equal(e.inspect().state.earned.completed,false);
  assert.deepEqual(e.inspect().events.slice(-2).map(x=>[x.type,x.ref]),[['scene.exited','scene:a'],['scene.active','scene:b']]);
  await e.interact('return'); await e.interact('switch'); assert.deepEqual(e.inspect().state,state);
  await e.interact('exit'); await e.interact('finish'); await e.interact('finish');
  assert.equal(e.inspect().state.earned.completed,true);
  assert.equal(e.inspect().events.filter(x=>x.type==='chapter.completed').length,1);
});
test('profile prerequisites are effective but never earned; preview bypasses only player availability', async () => {
  const files = fixture(); edit(files,'chapter.json',c=>{c.playerAccessible=false;});
  await assert.rejects(runtime(files).enter(root),code('ENTRY.DENIED'));
  const e = runtime(files,{ mode:'development' });
  await e.enter(root,{ chapter:'chapter:one',scene:'scene:b',profile:'profile:at-b' });
  assert.deepEqual(e.inspect().state,{sequence:0,effectiveFlags:{armed:true},supplied:{armed:true},earned:{flags:{},once:[],completed:false}});
  await assert.rejects(e.enter(root,{ scene:'scene:a',profile:'profile:at-b' }),code('ENTRY.CONTEXT'));
  assert.equal(e.status().context.scene,'scene:b');
});
test('atomic operations leave previous valid state intact on invalid effect', () => {
  const s = createState({flags:{armed:false}},{flags:{}}), initial = s.inspect();
  assert.throws(()=>s.applyEvent('event:test',{once:true,effects:[
    {type:'core:set-flag',params:{key:'armed',value:true}},{type:'core:set-flag',params:{key:'other',value:true}}
  ]}),code('STATE.OPERATION'));
  assert.deepEqual(s.inspect(),initial);
});
test('failed destination leaves A playable; concurrently repeated transition and old-scene input are rejected', async () => {
  const files = fixture(), b = files.get('scenes/b.json'); files.delete('scenes/b.json');
  let dispatch;
  const presentation = { async prepare() { return { show(_state, fn){dispatch=fn;},update(){},dispose(){} }; } };
  const e = runtime(files,{presentation}); await e.enter(root); const fromA=dispatch;
  await e.interact('switch'); await assert.rejects(e.interact('exit'),code('LOAD.UNAVAILABLE'));
  assert.equal(e.status().context.scene,'scene:a'); assert.deepEqual(e.inspect().enabled,['switch','exit']);
  files.set('scenes/b.json',b); const first=e.interact('exit');
  await assert.rejects(e.interact('exit'),code('ENGINE.BUSY')); await first;
  await assert.rejects(fromA('switch'),code('ACTION.STALE'));
});
test('logical coordinates: switch at (400,270), anchored transform and eligible overlap priority', () => {
  const obj = { id:'switch',x:600,y:300,width:100,height:60 };
  const c = camera({width:1000,height:500},500,500,200);
  assert.equal(pick([obj],['switch'],c,400,270),'switch');
  assert.equal(pick([obj],['switch'],c,449,239),undefined);
  const other = { ...obj,id:'other',layer:-1,hitPriority:2 };
  assert.equal(pick([obj,other],['other','switch'],c,400,270),'other');
  assert.equal(pick([obj,other],['switch'],c,400,270),'switch');
  assert.equal(hit({...obj,rotation:90,scale:2,region:{polygon:[[0,0],[100,0],[50,60]]}},660,300),true);
  assert.equal(camera({width:1000,height:500},1200,500,400).pad,100);
});

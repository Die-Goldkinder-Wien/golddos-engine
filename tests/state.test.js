import test from 'node:test';
import assert from 'node:assert/strict';
import {sceneSuspension} from '../web/engine/suspension.js';
import {createState} from '../web/engine/state.js';
import {pick} from '../web/engine/spatial.js';
import {code} from './helpers.js';

test('supplied objectives and flags cannot complete a chapter until earned',()=>{
  const c={flags:{done:false},objectives:{a:{},b:{optional:true}},completion:{mode:'automatic',when:{type:'core:flag',params:{key:'done',value:true}}}};
  const s=createState(c,{flags:{done:true},suppliedObjectives:['a']});
  assert.ok(s.allows({type:'core:objective',params:{objective:'a',value:true}}));
  assert.throws(()=>s.complete(),code('CHAPTER.INCOMPLETE'));
  let t=s.begin();t.achieve('a');t.commit();assert.equal(s.completed,false);
  t=s.begin();t.set({key:'done',value:true});t.commit();assert.equal(s.completed,true);
  assert.deepEqual(s.inspect().objectives,{supplied:['a'],earned:['a']});
  assert.equal(s.begin().achieve('a'),false);
});
test('delays count scene time, wait for the last pause owner, and cancel timer work',async()=>{
  let now=0,timer;
  const gate=sceneSuspension(()=>{},{now:()=>now,set:(cb,ms)=>(timer={cb,ms}),clear:id=>{if(timer===id)timer=undefined;}});
  const signal=new AbortController(),delay=gate.delay(100,signal.signal);
  now=40;const a=gate.acquire(),b=gate.acquire();assert.equal(timer,undefined);
  now=500;a();assert.equal(timer,undefined);b();assert.equal(timer.ms,60);timer.cb();await delay;
  const waiting=gate.delay(50,signal.signal);signal.abort();await assert.rejects(waiting);assert.equal(timer,undefined);
});
test('stack transfers keep provenance; rejected operations leave the prior stack intact',()=>{
  const inventory={slots:{token:'item:token'},owners:{bag:{capacity:4},box:{capacity:1}},player:'bag'};
  const s=createState({flags:{},inventory},{flags:{},items:[{slot:'token',count:2}]},new Map([['item:token',{limit:4}]]));
  const tx=s.begin();tx.item('core:give',{slot:'token',count:2});
  assert.throws(()=>tx.item('core:give',{slot:'token'}),code('ITEM.LIMIT'));
  assert.throws(()=>tx.item('core:transfer',{slot:'token',count:2,to:'box'}),code('ITEM.CAPACITY'));
  tx.item('core:transfer',{slot:'token',to:'box'});tx.commit();
  assert.deepEqual(s.inspect().earned.items,[{slot:'token',owner:'bag',earned:2,supplied:1},{slot:'token',owner:'box',earned:0,supplied:1}]);
});
test('touch forgiveness works in CSS pixels without stealing an exact lower-priority hit',()=>{
  const a={id:'a',x:10,y:10,anchor:[0,0],width:10,height:10,region:{polygon:[[0,0],[10,0],[10,10],[0,10]]},hitPriority:8};
  const cam={left:0,pad:0,scale:2};
  assert.equal(pick([a],['a'],cam,46,30),undefined);assert.equal(pick([a],['a'],cam,46,30,7),'a');
  const b={id:'b',x:22,y:10,width:5,height:10,anchor:[0,0]};
  assert.equal(pick([a,b],['a','b'],cam,46,30,7),'b');assert.equal(pick([a],[],cam,26,30,7),undefined);
});

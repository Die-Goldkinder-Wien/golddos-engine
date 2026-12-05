import test from 'node:test';
import assert from 'node:assert/strict';
import {playAction} from '../web/engine/story.js';
import {createState} from '../web/engine/state.js';
import {sequenceControl} from '../web/engine/sequence-control.js';

const call=(name,params)=>({type:`core:${name}`,params});
function runEvent(steps,methods={}){
  const state=createState({flags:{done:false}},{flags:{}}),owner=new AbortController(),events=[];
  const action=call('run-event',{event:'event:test'});
  const library=new Map([['event:test',{once:true,steps}]]),control=sequenceControl({skip:true},owner.signal);
  const run=()=>playAction(action,{state,library,control,scene:{id:'a'},chapter:'chapter:one',signal:owner.signal,
    atomic:true,wait:()=>null,text:id=>id,changed(){},record:(type,id)=>events.push([type,id]),...methods});
  return {state,control,events,run};
}
test('parallel cues wait for every completion before subsequent feedback or a state commit',async()=>{
  const cues=new Map(),started=Promise.withResolvers(),messages=[];
  const h=runEvent([call('set-flag',{key:'done',value:true}),call('together',{actions:[
    call('animate',{target:'a',state:'on'}),call('effect',{target:'b',style:'spark',durationMs:10})
  ]}),call('feedback',{text:'after'})],{present(name){
    const cue=Promise.withResolvers();cues.set(name,cue);if(cues.size===2)started.resolve();return cue.promise;
  },feedback:m=>messages.push(m)});
  const job=h.run();await started.promise;cues.get('effect').resolve();await new Promise(setImmediate);
  assert.deepEqual(messages,[]);assert.equal(h.state.inspect().effectiveFlags.done,false);
  cues.get('animate').resolve();await job;assert.deepEqual(messages,['after']);assert.equal(h.state.inspect().effectiveFlags.done,true);
  await h.run();assert.deepEqual(messages,['after']);assert.deepEqual(h.state.inspect().earned.once,['event:test']);
});
test('a failed parallel cue aborts its sibling without committing staged state or the once marker',async()=>{
  let aborted=false;
  const h=runEvent([call('set-flag',{key:'done',value:true}),call('together',{actions:[
    call('animate',{target:'a',state:'on'}),call('sound',{asset:'asset:cue'})
  ]})],{present(name,_p,signal){
    if(name==='sound')throw Error('Cue failed');
    return new Promise((_,no)=>signal.addEventListener('abort',()=>{aborted=true;no(signal.reason);},{once:true}));
  }});
  await assert.rejects(h.run(),/Cue failed/);assert.equal(aborted,true);
  assert.deepEqual(h.state.inspect().earned,{flags:{},once:[],completed:false});
});
test('skipping presentation still executes required state steps exactly once',async()=>{
  const began=Promise.withResolvers();
  const h=runEvent([call('delay',{ms:60000}),call('set-flag',{key:'done',value:true})],{delay(_ms,s){
    began.resolve();return new Promise((_,no)=>s.addEventListener('abort',()=>no(s.reason),{once:true}));
  }});
  const job=h.run();await began.promise;h.control.skip();await job;
  assert.equal(h.state.inspect().effectiveFlags.done,true);assert.equal(h.control.canSkip,false);
  assert.deepEqual(h.events.filter(([type])=>type==='state.committed'),[['state.committed','event:test']]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compileContracts } from '../web/contracts/validate.js';
import { validatePackage, openPackage } from '../web/engine/content.js';
import { createEngine } from '../web/engine/runtime.js';
import { sceneSuspension } from '../web/engine/suspension.js';
import { edit, readFixture } from '../tools/fixture-revisions.mjs';
import { io, root, code } from './helpers.js';

const contracts=compileContracts(...await Promise.all(['schema','catalogue'].map(async name=>
  JSON.parse(await readFile(new URL(`../web/contracts/1.2.0/${name}.json`,import.meta.url))))));
const station=await readFixture(new URL('../web/content-test/adventure/',import.meta.url));
function fixture() {
  const files=new Map(station);
  edit(files,'manifest.json',m=>{m.schemaSet='1.2.0';m.requires.minMinor=2;});
  return files;
}
const opts=files=>({...io(files),contracts});
test('stable HUD layout is opt-in in 1.7 and works as a compact override',async()=>{
  async function pin(version){return compileContracts(...await Promise.all(['schema','catalogue'].map(async name=>
    JSON.parse(await readFile(new URL(`../web/contracts/${version}/${name}.json`,import.meta.url))))));}
  const current=await pin('1.7.0'),prior=await pin('1.6.0'),g=JSON.parse(station.get('game.json'));
  current.check('game',g);
  g.hud.layout={mode:'flow'};g.hud.compactLayout={mode:'overlay',controls:'menu'};
  current.check('game',g);assert.throws(()=>prior.check('game',g),code('SCHEMA.INVALID'));
  g.hud.compactLayout.mode='unsupported';assert.throws(()=>current.check('game',g),code('SCHEMA.INVALID'));
});
test('HUD config validates declared placements, localised titles and independent small-screen overrides',async()=>{
  const files=fixture();
  edit(files,'game.json',g=>{g.title='scene.entrance';g.hud.compactLayout={controls:'menu',title:'hidden'};});
  edit(files,'chapter.json',c=>{c.title='line.hello';});
  assert.equal((await validatePackage(root,opts(files))).status,'passed');
  edit(files,'chapter.json',c=>{c.title='chapter.missing';});
  let d=(await validatePackage(root,opts(files))).diagnostics[0];assert.equal(d.code,'LOCALE.MISSING');assert.equal(d.pointer,'/title');
  edit(files,'game.json',g=>{g.hud.compactLayout.controls='unsupported';});
  d=(await validatePackage(root,opts(files))).diagnostics[0];assert.equal(d.code,'SCHEMA.INVALID');
});
test('a scene stays suspended until its last owner releases it; abort wakes only its waiter',async()=>{
  const changes=[], gate=sceneSuspension(value=>changes.push(value)), ac=new AbortController();
  const a=gate.acquire(), b=gate.acquire();
  const stopped=gate.wait(ac.signal), other=gate.wait(new AbortController().signal);
  a();a();assert.equal(gate.paused,true);
  ac.abort(new Error('cancelled'));await assert.rejects(stopped,/cancelled/);
  b();await other;assert.equal(gate.paused,false);assert.deepEqual(changes,[true,false]);
});
test('pausing after a focus starts holds dependent actions and a live choice until resume',async()=>{
  const files=fixture(), focused=Promise.withResolvers(), finishFocus=Promise.withResolvers(), question=Promise.withResolvers();
  let respond;
  const e=createEngine({open:(url,options)=>openPackage(url,{...opts(files),...options}),presentation:{async prepare(){return {
    show(){},update(){},dispose(){},focus:()=>{focused.resolve();return finishFocus.promise;},
    dialogue:(line,reply)=>{if(line){respond=reply;question.resolve();}}
  };}}});
  await e.enter(root);const job=e.interact('desk');await focused.promise;
  const release=e.suspend(); finishFocus.resolve();await new Promise(setImmediate);
  assert.equal(e.inspect().dialogue,null);
  assert.equal(e.inspect().events.some(x=>x.type==='camera.focused'),false);
  await assert.rejects(e.interact('desk'),code('SCENE.SUSPENDED'));
  release();await question.promise;
  const hold=e.suspend();const before=e.inspect();
  assert.equal(respond(null),false);assert.deepEqual(e.inspect().dialogue,before.dialogue);hold();
  assert.equal(respond(null),true);e.cancel();assert.equal(await job,'cancelled');
  assert.equal(e.inspect().state.sequence,0);
});
test('production main menu prepares no scene before Start; a locked chapter cannot be selected',async()=>{
  const files=fixture();
  edit(files,'manifest.json',m=>{m.definitions['chapter:locked']='locked.json';m.definitions['profile:locked']='locked-profile.json';});
  edit(files,'game.json',g=>{g.chapters.push('chapter:locked');});
  files.set('locked.json',JSON.stringify({...JSON.parse(files.get('chapter.json')),id:'locked',playerAccessible:false,
    profiles:['profile:locked'], entryProfile:'profile:locked'}));
  files.set('locked-profile.json',JSON.stringify({...JSON.parse(files.get('arrival.json')),id:'locked',chapter:'chapter:locked'}));
  const requests=[];let choose,commands;
  const e=createEngine({open:(url,options)=>openPackage(url,{...io(files,requests),contracts,...options}),presentation:{
    mainMenu(_pkg,fn){choose=fn;},async prepare(){return {show(_s,_i,c){commands=c;},update(){},dispose(){}};}
  }});
  await e.enter(root,{mainMenu:true});
  assert.equal(e.status().context,null);assert.ok(!requests.includes('entrance.json'));await choose('chapter:passage');
  const old=commands, resume=e.suspend();
  assert.throws(()=>choose('chapter:passage'),code('ACTION.STALE'));
  await assert.rejects(old.select('chapter:locked'),code('ENTRY.DENIED'));assert.equal(e.status().suspended,true);
  await old.restart();assert.equal(e.status().suspended,false);assert.equal(e.status().context.scene,'scene:entrance');
  const newLease=e.suspend();resume();assert.equal(e.status().suspended,true);newLease();
  assert.throws(()=>old.suspend(),code('ACTION.STALE'));
});

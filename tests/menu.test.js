import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePackage, openPackage } from '../web/engine/content.js';
import { createEngine } from '../web/engine/runtime.js';
import { sceneSuspension } from '../web/engine/suspension.js';
import { io, root, code, pin, edit, fixture as makeFiles } from './helpers.js';

const contracts=await pin('1.2.0'),fixture=()=>makeFiles('1.2.0');
const opts=files=>({...io(files),contracts});
test('stable HUD layout is opt-in in 1.7 and works as a compact override',async()=>{
  const current=await pin('1.7.0'),prior=await pin('1.6.0'),g=JSON.parse(fixture().get('game.json'));
  current.check('game',g);
  g.hud={layout:{mode:'flow'},compactLayout:{mode:'overlay',controls:'menu'}};
  current.check('game',g);assert.throws(()=>prior.check('game',g),code('SCHEMA.INVALID'));
  g.hud.compactLayout.mode='unsupported';assert.throws(()=>current.check('game',g),code('SCHEMA.INVALID'));
});
test('HUD config validates declared placements, localised titles and independent small-screen overrides',async()=>{
  const files=fixture();
  edit(files,'game.json',g=>{g.title='scene.a';g.hud={compactLayout:{controls:'menu',title:'hidden'}};});
  edit(files,'chapter.json',c=>{c.title='scene.b';});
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
  edit(files,'manifest.json',m=>{
    Object.assign(m.definitions,{'speaker:test':'speaker.json','dialogue:test':'dialogue.json'});
    Object.assign(m.requires.capabilities,{'core:focus':1,'core:dialogue':1});
  });
  edit(files,'locales/en.json',t=>Object.assign(t,{'engine.next':'Next','engine.cancel':'Cancel'}));
  files.set('speaker.json',JSON.stringify({kind:'speaker',id:'test',name:'scene.a'}));
  files.set('dialogue.json',JSON.stringify({kind:'dialogue',id:'test',entry:'first',nodes:{first:{speaker:'speaker:test',text:'scene.b'}}}));
  edit(files,'arm.json',e=>{delete e.effects;e.steps=[{type:'core:focus',params:{target:'switch'}},{type:'core:dialogue',params:{dialogue:'dialogue:test'}}];});
  let respond;
  const e=createEngine({open:(url,options)=>openPackage(url,{...opts(files),...options}),presentation:{async prepare(){return {
    show(){},update(){},dispose(){},focus:()=>{focused.resolve();return finishFocus.promise;},
    dialogue:(line,reply)=>{if(line){respond=reply;question.resolve();}}
  };}}});
  await e.enter(root);const job=e.interact('switch');await focused.promise;
  const release=e.suspend(); finishFocus.resolve();await new Promise(setImmediate);
  assert.equal(e.inspect().dialogue,null);
  assert.equal(e.inspect().events.some(x=>x.type==='camera.focused'),false);
  await assert.rejects(e.interact('switch'),code('SCENE.SUSPENDED'));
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
  files.set('locked-profile.json',JSON.stringify({...JSON.parse(files.get('profiles/fresh.json')),id:'locked',chapter:'chapter:locked'}));
  const requests=[];let choose,commands;
  const e=createEngine({open:(url,options)=>openPackage(url,{...io(files,requests),contracts,...options}),presentation:{
    mainMenu(_pkg,fn){choose=fn;},async prepare(){return {show(_s,_i,c){commands=c;},update(){},dispose(){}};}
  }});
  await e.enter(root,{mainMenu:true});
  assert.equal(e.status().context,null);assert.ok(!requests.includes('scenes/a.json'));await choose('chapter:one');
  const old=commands, resume=e.suspend();
  assert.throws(()=>choose('chapter:one'),code('ACTION.STALE'));
  await assert.rejects(old.select('chapter:locked'),code('ENTRY.DENIED'));assert.equal(e.status().suspended,true);
  await old.restart();assert.equal(e.status().suspended,false);assert.equal(e.status().context.scene,'scene:a');
  const newLease=e.suspend();resume();assert.equal(e.status().suspended,true);newLease();
  assert.throws(()=>old.suspend(),code('ACTION.STALE'));
});

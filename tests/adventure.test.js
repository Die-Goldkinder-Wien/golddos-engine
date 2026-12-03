import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readFixture, edit } from '../tools/fixture-revisions.mjs';
import { compileContracts } from '../web/contracts/validate.js';
import { openPackage, validatePackage } from '../web/engine/content.js';
import { createEngine } from '../web/engine/runtime.js';
import { root, io, code } from './helpers.js';

const release = compileContracts(...await Promise.all(['schema','catalogue'].map(async name =>
  JSON.parse(await readFile(new URL(`../web/contracts/1.1.0/${name}.json`,import.meta.url))))));
const station = await readFixture(new URL('../web/content-test/adventure/',import.meta.url));
const options = files => ({...io(files),contracts:release});
function mailbox() {
  const queue=[], wait=[];
  return { send(value){ if(wait.length) wait.shift()(value); else queue.push(value); },
    next(){ return queue.length ? Promise.resolve(queue.shift()) : new Promise(ok=>wait.push(ok)); } };
}
async function play(files = station, {focus = async()=>{}, language} = {}) {
  const lines=mailbox(), messages=[];
  const presentation={ async prepare() { return { show(){},update(){},dispose(){},focus,
    dialogue(line,respond,cancel){if(line) lines.send({...line,respond,cancel});},feedback:m=>messages.push(m) }; } };
  const e=createEngine({mode:'development',language,presentation,open:(url,opts)=>openPackage(url,{...options(files),...opts})});
  await e.enter(root);
  return { e,lines,messages };
}

test('M1 preflight accepts the neutral chapter; M0 stays pinned and rejects it',async()=>{
  assert.equal((await validatePackage(root,options(station))).status,'passed');
  assert.equal((await validatePackage(root,io(station))).diagnostics[0].code,'COMPAT.SCHEMA');
});
for(const [name,file,change,expected,pointer] of [
  ['speaker','dialogue.json',d=>{d.nodes.hello.speaker='speaker:missing';},'REF.MISSING','/nodes/hello/speaker'],
  ['node','dialogue.json',d=>{d.nodes.hello.next='absent';},'REF.MISSING','/nodes/hello/next'],
  ['condition','dialogue.json',d=>{d.nodes.ask.choices[0].when.params.key='absent';},'STATE.UNKNOWN','/nodes/ask/choices/0/when/params/key'],
  ['duplicate choice','dialogue.json',d=>{d.nodes.ask.choices[1].id='request';},'ID.DUPLICATE','/nodes/ask/choices/1/id'],
  ['unfinishable loop','dialogue.json',d=>{d.nodes.hello.next='hello';},'DIALOGUE.NO_EXIT','/nodes/hello'],
  ['missing focus target','talk.json',d=>{d.steps[0].params.target='absent';},'FOCUS.TARGET','/steps/0/params/target'],
  ['sequence recursion','talk.json',d=>{d.steps=[{type:'core:run-event',params:{event:'event:talk'}}];},'SEQUENCE.CYCLE','/steps/0'],
  ['layer dependency','hall.json',d=>{d.layers[0].asset='asset:invalid';},'REF.MISSING','/layers/0/asset']
]) test(`M1 reports ${name} at its referring field`,async()=>{
  const files=new Map(station);edit(files,file,change);
  const report=await validatePackage(root,options(files));
  assert.equal(report.status,'failed'); assert.equal(report.diagnostics[0].code,expected); assert.equal(report.diagnostics[0].pointer,pointer);
});
test('focus signals, dialogue choices, transactional outcomes, completion and transition order',async()=>{
  let releaseFocus; const waiting=mailbox();
  const {e,lines,messages}=await play(station,{focus:async({target})=>{
    if(target==='desk') await new Promise(ok=>{releaseFocus=ok;waiting.send(target);});
  }});
  const talking=e.interact('desk');
  assert.equal(await waiting.next(),'desk');
  assert.equal(e.inspect().dialogue,null);
  await assert.rejects(e.interact('gate'),code('ENGINE.BUSY'));
  releaseFocus();
  const first=await lines.next(); assert.equal(first.speaker,'Auskunft'); first.respond(null);
  const ask=await lines.next(); assert.deepEqual(ask.choices.map(c=>c.id),['request','leave']);
  assert.equal(ask.respond('remind'),false); ask.respond('request');
  const end=await lines.next();
  assert.equal(e.inspect().state.effectiveFlags.admitted,false,'uncommitted flags stay private');
  end.respond(null); assert.equal(await talking,'completed');
  assert.deepEqual(e.inspect().state.earned,{flags:{admitted:true},once:['event:grant'],completed:false});
  assert.equal(e.inspect().state.sequence,1); assert.ok(messages.includes('Der Durchgang ist jetzt offen.'));
  assert.equal(await e.interact('gate'),'active'); assert.equal(e.status().context.scene,'scene:platform');
  const trace=e.inspect().events.map(x=>`${x.type}/${x.ref}`);
  assert.ok(trace.indexOf('camera.focused/desk')<trace.indexOf('dialogue.started/dialogue:passage'));
  assert.deepEqual(trace.slice(-4),['camera.focused/gate','event.completed/event:cross','scene.exited/scene:entrance','scene.active/scene:platform']);
  await e.interact('return'); const revisit=e.interact('desk'); await waiting.next(); releaseFocus();
  (await lines.next()).respond(null); const again=await lines.next(); assert.deepEqual(again.choices.map(c=>c.id),['remind','leave']);
  again.cancel(); assert.equal(await revisit,'cancelled'); assert.equal(e.inspect().state.sequence,1);
});
test('declining finishes without granting access or running conditional completion feedback',async()=>{
  const {e,lines,messages}=await play(); const talking=e.interact('desk');
  (await lines.next()).respond(null); (await lines.next()).respond('leave'); const end=await lines.next();
  assert.equal(end.node,'farewell'); end.respond(null); await talking;
  assert.deepEqual(messages,[]); assert.deepEqual(e.inspect().enabled,['desk']);
});
test('cancellation rolls back nested flags and once markers; replacing scene rejects stale responses',async()=>{
  const {e,lines}=await play(); const talking=e.interact('desk');
  (await lines.next()).respond(null); (await lines.next()).respond('request');
  const last=await lines.next(); last.cancel(); assert.equal(await talking,'cancelled');
  assert.deepEqual(e.inspect().state.earned,{flags:{},once:[],completed:false});
  assert.ok(e.inspect().events.some(x=>x.type==='event.cancelled'));
  const retry=e.interact('desk'), old=await lines.next();
  await e.enter(root,{profile:'profile:arrival',scene:'scene:entrance'});
  assert.equal(await retry,'cancelled'); assert.equal(old.respond(null),false);
  assert.equal(e.inspect().dialogue,null); assert.deepEqual(e.inspect().enabled,['desk']);
});
test('transition preflights its destination before commit and suppresses departed-scene actions',async()=>{
  const files=new Map(station);
  edit(files,'entrance.json',s=>{delete s.objects[1].when;});
  edit(files,'cross.json',s=>{s.once=true;s.steps=[
    {type:'core:set-flag',params:{key:'admitted',value:true}},
    {type:'core:transition',params:{scene:'scene:platform'}},
    {type:'core:feedback',params:{text:'notice.open'}}
  ];});
  const {e,messages}=await play(files), b=files.get('platform.json');files.delete('platform.json');
  await assert.rejects(e.interact('gate'),code('LOAD.UNAVAILABLE'));
  assert.deepEqual(e.inspect().state.earned,{flags:{},once:[],completed:false});
  files.set('platform.json',b); await e.interact('gate');
  assert.equal(e.status().context.scene,'scene:platform'); assert.deepEqual(messages,[]);
  assert.deepEqual(e.inspect().state.earned.once,['event:cross']);
  await e.interact('return');assert.equal(await e.interact('gate'),'skipped');
});
test('dialogue localises speakers, lines and choices with per-key fallback',async()=>{
  const files=new Map(station);
  edit(files,'manifest.json',m=>{m.locales.files.en='en.json';});
  files.set('en.json',JSON.stringify({'speaker.guide':'Guide','line.hello':'Welcome.','choice.leave':'Stay here'}));
  const {e,lines}=await play(files,{language:'en'}), job=e.interact('desk');
  const hello=await lines.next(); assert.equal(hello.speaker,'Guide');assert.equal(hello.text,'Welcome.');hello.respond(null);
  const ask=await lines.next();assert.equal(ask.text,'Möchten Sie zum Bahnsteig?');
  assert.deepEqual(ask.choices.map(c=>c.label),['Bitte den Durchgang öffnen.','Stay here']);ask.cancel();await job;
});
test('late camera acknowledgement cannot start dialogue after the scene has been replaced',async()=>{
  const started=mailbox(), finished=Promise.withResolvers();
  const {e}=await play(station,{focus:async(_params,signal)=>{started.send(signal);await finished.promise;}});
  const pending=e.interact('desk'), signal=await started.next();
  await e.enter(root); assert.equal(signal.aborted,true);
  finished.resolve();assert.equal(await pending,'cancelled');
  assert.equal(e.inspect().dialogue,null);
  assert.deepEqual(e.inspect().events.map(x=>x.type),['scene.active']);
});

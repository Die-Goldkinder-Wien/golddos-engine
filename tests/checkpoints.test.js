import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm,access,appendFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {nightshift} from '../tools/nightshift.mjs';
import {buildRelease} from '../tools/release.mjs';
import {verifyRelease} from '../tools/verify-release.mjs';
import {edit} from '../tools/fixture-revisions.mjs';
import {compileContracts} from '../web/contracts/validate.js';
import {openPackage,validatePackage} from '../web/engine/content.js';
import {createEngine} from '../web/engine/runtime.js';
import {EngineError} from '../web/engine/diagnostics.js';
import {formatText} from '../web/engine/text.js';
import {root,io,code} from './helpers.js';

const release=compileContracts(...await Promise.all(['schema','catalogue'].map(async name=>
  JSON.parse(await readFile(new URL(`../web/contracts/1.6.0/${name}.json`,import.meta.url))))));
const game=await nightshift('nightshift-1'),opts=files=>({...io(files),contracts:release}), tick=()=>new Promise(setImmediate);
function storage(){
  const rows=new Map();
  return {rows,read:async k=>structuredClone(rows.get(k)??{version:0,record:null}),async compare(k,expected,record){
    if((await this.read(k)).version!==expected)throw new EngineError('SAVE.CONFLICT','Concurrent write.');
    if(this.denied)throw new EngineError('SAVE.WRITE','Quota exceeded.');
    const r={version:expected+1,record:structuredClone(record)};rows.set(k,r);return r;
  }};
}
async function setup(store,files=game,chapter='chapter:sky-observatory',contracts=release){
  const h={};
  h.e=createEngine({storage:store,open:(url,o)=>openPackage(url,{...io(files),contracts,...o}),
    presentation:{async prepare(pkg,scene){return {
      show(_,dispatch,c){h.c=c;h.press=dispatch;h.scene=scene;h.pkg=pkg;},update(){},dispose(){},report:d=>{h.error=d;},
      dialogue:(line,cb)=>{h.response=cb;},feedback:m=>{h.msg=m;},approach:async()=>{},focus:async()=>{},
      cameraLeft:()=>144
    };}}});await h.e.enter(root,{chapter});await tick();return h;
}

test('overlay release loads a real 1.6 checkpoint without rewriting it or accepting unrelated revisions',async()=>{
  const contracts=compileContracts(...await Promise.all(['schema','catalogue'].map(async name=>
    JSON.parse(await readFile(new URL(`../web/contracts/1.7.0/${name}.json`,import.meta.url))))));
  const store=storage(),old=await setup(store);
  await old.e.interact('lab');await old.e.interact('film');await old.c.save('a',0);
  const key=[...store.rows.keys()].find(k=>k.endsWith('|a')),saved=structuredClone(store.rows.get(key));
  const h=await setup(store,await nightshift('nightshift-2'),undefined,contracts);
  await h.c.load('a',1);
  assert.equal(h.e.status().context.scene,'scene:sky-lab');assert.deepEqual(h.e.inspect().state,old.e.inspect().state);
  assert.deepEqual(store.rows.get(key),saved);
  for(const [changes,err] of [
    [{revision:'another-revision'},'SAVE.INCOMPATIBLE'],[{packageId:'another-package'},'SAVE.INCOMPATIBLE'],
    [{schemaSet:'1.5.0'},'SAVE.INCOMPATIBLE'],[{format:2},'SAVE.INCOMPATIBLE'],[{current:'chapter:absent'},'SAVE.INVALID']
  ]){
    store.rows.set(key,{...saved,record:{...saved.record,...changes}});
    await assert.rejects(h.c.load('a',1),code(err));assert.equal(h.e.status().context.scene,'scene:sky-lab');
  }
});

test('one assembled, bilingual five-chapter package passes full preflight in both languages; release contains only declared resources',async t=>{
  for(const language of ['en','de'])assert.equal((await validatePackage(root,{...opts(game),language})).status,'passed');
  const files=new Map(game);files.set('editor/notes.txt',Buffer.from('authoring only'));
  const dir=await mkdtemp(join(tmpdir(),'night-release-'));t.after(()=>rm(dir,{recursive:true,force:true}));const out=join(dir,'v1');
  await buildRelease(files,out);const r=JSON.parse(await readFile(join(out,'release.json')));
  assert.equal(r.revision,'nightshift-1');assert.ok(r.sha256['index.html']);assert.equal(Object.keys(r.languages).length,2);
  for(const f of ['dev','content-test','content/editor/notes.txt'])await assert.rejects(access(join(out,f)),{code:'ENOENT'});
  await assert.rejects(buildRelease(files,out),/new directory/);
  assert.equal((await verifyRelease(out)).revision,'nightshift-1');
  await appendFile(join(out,'index.html'),' ');await assert.rejects(verifyRelease(out),/Integrity mismatch/);
});
for(const [version,target] of [['1.8.0','nightshift-3'],['1.9.0','nightshift-4']])
test(`${target} restores earned progress from its shipped GUI predecessors without rewriting their slots`,async()=>{
  const pin=async v=>compileContracts(...await Promise.all(['schema','catalogue'].map(async n=>
    JSON.parse(await readFile(new URL(`../web/contracts/${v}/${n}.json`,import.meta.url))))));
  const current=await pin(version),files=await nightshift(target);
  const sources=[['1.6.0','nightshift-1'],['1.7.0','nightshift-2']];
  if(target==='nightshift-4')sources.push(['1.8.0','nightshift-3']);
  for(const [v,revision] of sources){
    const store=storage(),prior=await setup(store,await nightshift(revision),undefined,await pin(v));
    await prior.e.interact('lab');await prior.e.interact('film');await prior.c.save('a',0);
    const key=[...store.rows.keys()].find(k=>k.endsWith('|a')),saved=structuredClone(store.rows.get(key));
    const themed=await setup(store,files,undefined,current);await themed.c.load('a',1);
    assert.deepEqual(themed.e.inspect().state,prior.e.inspect().state);assert.deepEqual(themed.c.inventory(),prior.c.inventory());
    assert.equal(themed.e.status().context.scene,'scene:sky-lab');assert.deepEqual(store.rows.get(key),saved);
    store.rows.set(key,{...saved,record:{...saved.record,revision:'unlisted'}});
    await assert.rejects(themed.c.load('a',1),code('SAVE.INCOMPATIBLE'));
  }
});
test('budget and format errors identify content rather than activating an oversized or incompatible scene',async()=>{
  const files=new Map(game);edit(files,'manifest.json',m=>{m.budgets.assetBytes=2;});
  assert.equal((await validatePackage(root,opts(files))).diagnostics[0].code,'BUDGET.ASSET');
  const bad=new Map(game);const key=JSON.parse(game.get('assets.json'))['asset:sky-film'].variants[0].path;
  bad.set(key,Buffer.from('unfinished art'));const [d]=(await validatePackage(root,opts(bad))).diagnostics;
  assert.deepEqual([d.code,d.file,d.ref],['ASSET.FORMAT',key,'asset:sky-film']);
});
test('required translations, plural signatures and typed selectors are enforced',async()=>{
  const files=new Map(game);edit(files,'locales/en.json',t=>{delete t['shift.depart'];});
  assert.equal((await validatePackage(root,{...opts(files),language:'en'})).diagnostics[0].code,'LOCALE.REQUIRED');
  const bad=new Map(game);edit(bad,'locales/en.json',t=>{t['shift.log'].other='Unexpected {other}';});
  assert.equal((await validatePackage(root,{...opts(bad),language:'en'})).diagnostics[0].code,'LOCALE.PARAMS');
  const pkg=await openPackage(root,{...opts(game),language:'en-GB'});
  assert.equal(pkg.text('shift.log',undefined,{n:1}),'Your shift log now contains 1 entry.');
  assert.equal(pkg.text('shift.log',undefined,{n:2}),'Your shift log now contains 2 entries.');
  assert.equal(formatText('Aufnahme: {day}',{day:Date.UTC(2026,11,4)},'de',{}, {day:{format:'date'}}),'Aufnahme: 04.12.2026');
});
test('manual save and app restart restore inventory provenance, previous chapters, locals and camera; restore does not rerun hooks',async()=>{
  const store=storage(),h=await setup(store);
  await h.e.interact('lab');await h.e.interact('film');await h.c.select('chapter:post-collection');await tick();
  await h.e.interact('archive');await tick();await h.e.interact('lamp');
  const before=h.e.inspect();await h.c.save('a',0);
  const p=await setup(store);await p.c.load('a',1);
  const after=p.e.inspect();assert.deepEqual(after.state,before.state);assert.deepEqual(after.chapters,before.chapters);
  assert.equal(p.scene.cameraLeft,144);assert.equal(after.entry.reason,'load');assert.deepEqual(after.events.map(e=>e.type),['scene.active']);
  await p.c.select('chapter:sky-observatory');assert.equal(p.e.status().context.scene,'scene:sky-lab');
  assert.deepEqual(p.c.inventory().map(i=>[i.slot,i.earned,i.supplied]),[['frame',0,1],['film',1,0]]);
  await p.e.changeLanguage('en');assert.equal(p.pkg.language,'en');assert.equal(p.c.inventory().length,2);
});
test('corrupt, incomplete and incompatible slots are rejected with no writes, state changes or lost controls',async()=>{
  const store=storage(),h=await setup(store);await h.c.save('a',0);
  const key=[...store.rows.keys()].find(k=>k.endsWith('|a')),orig=structuredClone(store.rows.get(key)),before=h.e.inspect().state;
  for(const [mutate,err] of [
    [d=>{d.format=44;},'SAVE.INCOMPATIBLE'],[d=>{d.current='chapter:absent';},'SAVE.INVALID'],
    [d=>{d.attempts[d.current].state.earned.items[0].supplied=100;},'SAVE.INVALID'],
    [d=>{d.attempts[d.current].state.earned.completed=true;},'SAVE.INVALID'],
    [d=>{d.attempts[d.current].visits['scene:sky-dome'].walkPosition=[999,999];},'SAVE.INVALID']
  ]){
    const row=structuredClone(orig);mutate(row.record);store.rows.set(key,row);
    await assert.rejects(h.c.load('a',1),code(err));assert.deepEqual(h.e.inspect().state,before);assert.deepEqual(store.rows.get(key),row);
  }
  store.rows.set(key,orig);store.denied=true;await assert.rejects(h.c.save('a',1),code('SAVE.WRITE'));assert.deepEqual(store.rows.get(key),orig);
  await h.e.interact('lab');assert.equal(h.e.status().context.scene,'scene:sky-lab');
});
test('two sessions cannot overwrite an unseen autosave or a stale manual slot, deletion preserves conflict detection',async()=>{
  const store=storage(),a=await setup(store);await a.c.save('a',0);
  const b=await setup(store);await b.c.slots();
  assert.equal(b.error?.code,'SAVE.CONFLICT');
  const initial=(await b.c.slots()).find(x=>x.id==='a');
  await a.c.save('a',1);await assert.rejects(b.c.save('a',initial.version),code('SAVE.CONFLICT'));
  await b.c.erase('a',2);await assert.rejects(a.c.save('a',2),code('SAVE.CONFLICT'));
  assert.deepEqual((await b.c.slots()).find(x=>x.id==='a'),{label:'slot.a',id:'a',occupied:false,version:3});
});
test('scoped changes notify only after commit; a replay forks global values without replacing original progress',async()=>{
  const files=new Map(game);edit(files,'definitions/scene/station-entrance.json',s=>{s.objects[1].action={type:'core:run-event',params:{event:'event:sign-off'}};delete s.objects[1].when;});
  const h=await setup(storage(),files,'chapter:station-passage'),updates=[];
  const off=h.e.subscribe({type:'variable.changed',ref:'global/entries'},e=>updates.push([e.detail.value,h.e.inspect().state.global.entries]));
  await h.e.interact('gate');assert.deepEqual(updates,[[1,1]]);
  assert.equal(h.msg,'Im Schichtbuch steht jetzt 1 Eintrag.');
  await h.c.select('chapter:station-passage');await tick();await h.e.interact('gate');assert.deepEqual(updates,[[1,1],[2,2]]);
  off();await h.c.select('chapter:post-delivery');await tick();assert.equal(h.e.inspect().state.global.entries,1);
  assert.deepEqual(h.c.inventory().map(i=>[i.slot,i.count,i.earned]),[['badge',1,1]]);
  await h.c.save('a',0);await h.c.load('a',1);assert.equal(h.e.inspect().state.global.entries,1);
  assert.deepEqual(h.c.inventory().map(i=>[i.slot,i.count,i.earned]),[['badge',1,1]]);
  assert.deepEqual(h.e.inspect().chapters['chapter:station-passage'].rewards,['duty']);
});
test('a configured delay allows only named observations; skipping the wait keeps required state and rewards',async()=>{
  const files=new Map(game);
  edit(files,'definitions/event/sign-off.json',d=>{d.presentationControl={allow:['clock'],skip:true};
    d.steps.unshift({type:'core:delay',params:{ms:60000}});});
  edit(files,'manifest.json',m=>{m.requires.capabilities['core:delay']=1;});
  edit(files,'definitions/scene/station-platform.json',s=>s.objects.push({...s.objects[1],id:'clock',action:{type:'core:feedback',params:{text:'shift.badge'}}}));
  const h=await setup(storage(),files,'chapter:station-passage');
  const talk=h.e.interact('desk');await tick();h.response(null);await tick();h.response('request');await tick();h.response(null);await talk;
  await h.e.interact('gate');const job=h.e.interact('finish');await tick();
  assert.equal(await h.e.interact('clock'),'completed');await assert.rejects(h.e.interact('return'),code('ENGINE.BUSY'));
  h.c.skip();await job;assert.equal(h.e.inspect().state.global.entries,1);
  assert.deepEqual(h.e.inspect().chapters['chapter:station-passage'].rewards,['duty']);
});

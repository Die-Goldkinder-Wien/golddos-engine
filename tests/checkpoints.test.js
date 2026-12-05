import test from 'node:test';
import assert from 'node:assert/strict';
import {openPackage,validatePackage} from '../web/engine/content.js';
import {createEngine} from '../web/engine/runtime.js';
import {EngineError} from '../web/engine/diagnostics.js';
import {formatText} from '../web/engine/text.js';
import {root,io,code,edit,pin,fixture} from './helpers.js';

function storage(){
  const rows=new Map();
  return {rows,read:async k=>structuredClone(rows.get(k)??{version:0,record:null}),async compare(k,expected,record){
    if((await this.read(k)).version!==expected)throw new EngineError('SAVE.CONFLICT','Concurrent write.');
    if(this.denied)throw new EngineError('SAVE.WRITE','Quota exceeded.');
    const r={version:expected+1,record:structuredClone(record)};rows.set(k,r);return r;
  }};
}
async function setup(store,version='1.9.0',revision='r1',acceptFrom=[]){
  const files=fixture(version),h={},contracts=await pin(version);
  edit(files,'game.json',g=>{g.saves={manual:true,slots:{a:'scene.a'},...(acceptFrom.length&&{acceptFrom})};});
  edit(files,'manifest.json',m=>{m.revision=revision;});
  h.e=createEngine({storage:store,open:(url,o)=>openPackage(url,{...io(files),contracts,...o}),
    presentation:{async prepare(){return{show(_,dispatch,c){h.c=c;},update(){},dispose(){},cameraLeft:()=>120};}}});
  await h.e.enter(root);return h;
}
test('a named compatible revision restores the original scene and state without rewriting the slot',async()=>{
  const store=storage(),prior=await setup(store,'1.6.0');
  await prior.e.interact('switch');await prior.e.interact('exit');await prior.c.save('a',0);
  const key=[...store.rows.keys()][0],saved=structuredClone(store.rows.get(key));
  const h=await setup(store,'1.9.0','r2',[{schemaSet:'1.6.0',revision:'r1'}]);
  await h.c.load('a',1);
  assert.equal(h.e.status().context.scene,'scene:b');assert.deepEqual(h.e.inspect().state,prior.e.inspect().state);
  assert.equal(h.e.inspect().entry.reason,'load');assert.deepEqual(h.e.inspect().events.map(e=>e.type),['scene.active']);
  assert.deepEqual(store.rows.get(key),saved);
  for(const [changes,err] of [
    [{revision:'other'},'SAVE.INCOMPATIBLE'],[{packageId:'other'},'SAVE.INCOMPATIBLE'],
    [{format:2},'SAVE.INCOMPATIBLE'],[{current:'chapter:absent'},'SAVE.INVALID']
  ]){
    const bad={...saved,record:{...saved.record,...changes}};store.rows.set(key,bad);
    await assert.rejects(h.c.load('a',1),code(err));assert.equal(h.e.status().context.scene,'scene:b');
    assert.deepEqual(store.rows.get(key),bad);
  }
});
test('stale saves, quota rejection and deletion never overwrite another session',async()=>{
  const store=storage(),a=await setup(store),b=await setup(store);
  await a.c.save('a',0);const initial=(await b.c.slots())[0];await a.c.save('a',1);
  await assert.rejects(b.c.save('a',initial.version),code('SAVE.CONFLICT'));
  const before=structuredClone(store.rows);store.denied=true;
  await assert.rejects(a.c.save('a',2),code('SAVE.WRITE'));assert.deepEqual(store.rows,before);
  store.denied=false;await b.c.erase('a',2);await assert.rejects(a.c.save('a',2),code('SAVE.CONFLICT'));
  assert.deepEqual((await b.c.slots())[0],{label:'scene.a',id:'a',occupied:false,version:3});
});
test('localisation requires matching placeholders; counts and date parameters respect the requested locale',async()=>{
  const files=fixture('1.9.0'),contracts=await pin('1.9.0');
  edit(files,'locales/en.json',t=>{t.count={count:'n',one:'{n} item',other:'{n} items'};});
  files.set('locales/de.json',files.get('locales/en.json'));edit(files,'locales/de.json',t=>{t.count.other='{missing}';});
  edit(files,'manifest.json',m=>{m.locales.files.de='locales/de.json';m.locales.required=['en','de'];});
  const report=await validatePackage(root,{...io(files),contracts,language:'de'});assert.equal(report.diagnostics[0].code,'LOCALE.PARAMS');
  edit(files,'locales/de.json',t=>{delete t.count;});
  assert.equal((await validatePackage(root,{...io(files),contracts,language:'de'})).diagnostics[0].code,'LOCALE.REQUIRED');
  const pkg=await openPackage(root,{...io(files),contracts,language:'en-GB'});
  assert.equal(pkg.text('count',undefined,{n:1}),'1 item');assert.equal(pkg.text('count',undefined,{n:3}),'3 items');
  assert.equal(formatText('{day}',{day:Date.UTC(2026,11,4)},'de',{}, {day:{format:'date'}}),'04.12.2026');
});
